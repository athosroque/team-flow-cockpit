// Estado vivo de workers, hosts/worktrees, agentes, sessões ao vivo, atenção e riqueza.
// Depende apenas de `chat-model`; alimenta execuções, timeline e o snapshot.

import { agentEngine, agentIconFor, modelLabelFor, modelStatusFor } from '../bot-fs-reader'
import { classifyWorkerAttention, hostKindOf, isValidTimestampMs, roundSeriesLastTimestampMs, workerTerminalOutcome } from '../view-helpers'
import { extractOrcaSessionIds, normalizeOrcaSessionId } from '../orca-session'
import { chatRoundsFor, chatSessionLastTurnAtMs, chatTokensFor, findSessionTaskChecklist } from '../usage-enrich'
import type { BotNode, BuildInput, DelegatedSessionUsage, ExecutionKind, LocalUsageSnapshot, HostKind, RawBotChat, RawWorker, RawWorktree, RawWorktreeAgent, TaskFlowItem, WorkerChild, WorkerExecution, WorkerShowInfo, WorkerState } from '../../types'

import { chatRecordIsHome, clampText, cleanModelValue, effortFromChat, effortSourceFromChat, findModelContextLimit, latestTimestamp, lookupBotData, modelSourceFromChat, sessionEffortInfoFromMap, sessionIdsFromChat, sessionIdsFromFields, sessionModelSourceFromMap, short, validTimestamp } from './chat-model'
import type { LiveSessionEffort, LiveSessionModel } from './chat-model'

export function workerState(raw: RawWorker, show: { requiresAction?: boolean } | undefined): WorkerState {
  const showInfo = show as WorkerShowInfo | undefined
  const terminal = workerTerminalOutcome({
    ...(raw.state ? { state: raw.state, rawState: raw.state } : {}),
    ...(raw.liveness ? { liveness: raw.liveness } : {}),
    ...(raw.outcome ? { status: raw.outcome } : {}),
    ...(raw.terminalState ? { terminalState: raw.terminalState } : {}),
    ...(raw.status ? { status: raw.status } : {}),
    ...(raw.finishedAt !== undefined && raw.finishedAt !== null ? { finishedAt: raw.finishedAt } : {}),
    ...(showInfo &&
    (showInfo.dispatchStatus || showInfo.workerState || showInfo.finishedAtMs !== undefined)
      ? {
          usage: {
            ...(showInfo.dispatchStatus ? { dispatchStatus: showInfo.dispatchStatus } : {}),
            ...(showInfo.workerState ? { workerState: showInfo.workerState } : {}),
            ...(showInfo.finishedAtMs !== undefined
              ? { completedAtMs: showInfo.finishedAtMs, timingStatus: 'completed' }
              : {})
          }
        }
      : {})
  })
  if (terminal === 'succeeded') return 'succeeded'
  if (terminal === 'failed') return 'failed'
  if (terminal === 'stopped') return 'waiting'
  const state = (raw.state ?? '').toLowerCase()
  if (show?.requiresAction) return 'waiting'
  if (state === 'ready' || state === 'working' || state === 'running') return 'working'
  return 'waiting'
}

const ACTIVE_WORKER_STATES = new Set([
  'ready',
  'working',
  'running',
  'waiting',
  'permission',
  'active'
])

export function isActiveWorker(raw: RawWorker): boolean {
  const liveness = (raw.liveness ?? '').trim().toLowerCase()
  if (liveness === 'live') return true
  const state = (raw.state ?? '').trim().toLowerCase()
  return ACTIVE_WORKER_STATES.has(state)
}

/** Host já resolvido para exibição: rótulo genérico, tipo e nome real do ambiente. */
export interface HostDisplay {
  host: 'Local' | 'SSH'
  hostKind: HostKind
  hostDetail?: string
}

/**
 * Resolve o rótulo genérico `Local` / `SSH` a partir dos campos crus do CLI.
 * `Local` = runtime onde o Orca Desktop roda; `SSH` = host remoto pareado.
 * O nome real do ambiente (ex.: `paired-workstation`) fica em `hostDetail`.
 */
export function resolveHostDisplay(raw: {
  host?: string | null
  hostId?: string | null
  hostLabel?: string | null
  hostDetail?: string | null
}): HostDisplay {
  const explicitLabel = (raw.hostLabel ?? '').trim()
  const host = (raw.host ?? '').trim()
  const hostId = (raw.hostId ?? '').trim()
  const idValue = hostId.toLowerCase()
  // `hostId` canônico é a fonte mais forte; sem ele, qualquer sinal remoto em rótulo/host
  // vence o default local (elimina contradições entre label legado e host bruto).
  const kind: HostKind = hostId
    ? hostKindOf(undefined, hostId)
    : hostKindOf(undefined, explicitLabel) === 'ssh' || hostKindOf(undefined, host) === 'ssh'
      ? 'ssh'
      : 'local'
  const candidates = [
    (raw.hostDetail ?? '').trim(),
    idValue.startsWith('runtime:') ? hostId.slice('runtime:'.length).trim() : '',
    idValue.startsWith('ssh:') ? hostId.slice('ssh:'.length).trim() : '',
    explicitLabel,
    host
  ]
  const detail = candidates.find((value) => {
    const lowered = value.toLowerCase()
    return lowered && lowered !== 'local' && lowered !== 'ssh'
  })
  return {
    host: kind === 'ssh' ? 'SSH' : 'Local',
    hostKind: kind,
    ...(kind === 'ssh' && detail ? { hostDetail: detail } : {})
  }
}

export function workspaceLabelFor(
  raw: RawWorker,
  worktree: RawWorktree | undefined
): string {
  if (worktree) {
    const name =
      worktree.displayName?.trim() ||
      worktree.branch?.trim() ||
      workspaceParts(worktree.worktreeId).label
    if (name) return name
    if (worktree.botHome) return 'Home'
  }
  const workspace = raw.workspace ?? ''
  if (!workspace) return '—'
  const parts = workspaceParts(workspace)
  return parts.label ?? short(workspace, 40)
}

/** `id::/caminho/nome` vira `{ id, label }` (label é o basename do caminho). */
export function workspaceParts(workspace: string | null | undefined): { id?: string; label?: string } {
  const value = (workspace ?? '').trim()
  if (!value) return {}
  if (value.startsWith('folder:')) return { id: value, label: 'Pasta' }
  const [rawId, rawPath] = value.split('::')
  const id = (rawId ?? '').trim()
  const path = (rawPath ?? '').trim()
  const tail = path.split('/').filter(Boolean).pop()
  return {
    ...(id ? { id } : {}),
    ...(tail ? { label: tail } : id && !path && !value.includes('::') ? { label: id } : {})
  }
}

export function findWorktree(worktrees: readonly RawWorktree[], workspace: string | null | undefined) {
  if (!workspace) return undefined
  const value = workspace.trim()
  const base = value.split('::')[0]
  return worktrees.find(
    (tree) =>
      tree.worktreeId === value ||
      tree.worktreeId === base ||
      value.startsWith(`${tree.worktreeId}::`)
  )
}

const ACTIVE_WORKTREE_AGENT_STATES = new Set([
  'working',
  'permission',
  'waiting',
  'active',
  'running',
  'busy'
])

function isActiveWorktreeAgentState(state: string | null | undefined): boolean {
  return ACTIVE_WORKTREE_AGENT_STATES.has((state ?? '').trim().toLowerCase())
}

function isWorktreeLive(tree: RawWorktree): boolean {
  const status = (tree.status ?? '').trim().toLowerCase()
  const agents = tree.agents ?? []
  if (agents.length > 0) {
    // Com agentes listados, `working`/`permission`/ativos mantêm a sessão viva; um agente
    // `done`/ocioso não pode reaparecer como `● Sessão · Executando` (salvo status permission).
    return (
      agents.some((agent) => isActiveWorktreeAgentState(agent.state)) || status === 'permission'
    )
  }
  return status === 'working' || status === 'permission'
}

function agentActivityAt(agent: RawWorktreeAgent): number {
  return agent.updatedAt ?? agent.stateStartedAt ?? agent.startedAt ?? 0
}

/**
 * Agente do worktree que representa a execução atual: o que está `working`/`permission`
 * ou, sem ele, o mais recente por atividade (nunca priorizando um `interrupted` antigo).
 */
function pickWorktreeAgent(
  agents: RawWorktreeAgent[] | undefined
): RawWorktreeAgent | undefined {
  const list = agents ?? []
  const working =
    list.find((agent) => (agent.state ?? '').toLowerCase() === 'working') ??
    list.find((agent) => (agent.state ?? '').toLowerCase() === 'permission')
  if (working) return working
  return list.reduce<RawWorktreeAgent | undefined>(
    (latest, agent) => (latest == null || agentActivityAt(agent) >= agentActivityAt(latest) ? agent : latest),
    undefined
  )
}

const IDENTITY_UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

const IDENTITY_FIELD_KEY_RE = /(?:session|terminal|handle|address)/i

function addIdentityToken(target: Set<string>, value: unknown): void {
  if (typeof value !== 'string') return
  const raw = value.trim()
  if (!raw) return
  target.add(raw.toLowerCase())
  target.add(raw.replace(/^--(?:terminal|handle|session)\s+/i, '').trim().toLowerCase())
  for (const match of raw.matchAll(IDENTITY_UUID_RE)) target.add(match[0].toLowerCase())
  for (const sessionId of extractOrcaSessionIds(raw)) target.add(sessionId)
  const normalized = normalizeOrcaSessionId(raw)
  if (normalized) target.add(normalized)
}

function identityTokensFromRecord(
  record: Record<string, unknown>,
  includeDispatch: boolean
): Set<string> {
  const tokens = new Set<string>()
  for (const [key, value] of Object.entries(record)) {
    if (typeof value !== 'string' || !value.trim()) continue
    if (IDENTITY_FIELD_KEY_RE.test(key) || (includeDispatch && key === 'dispatchId')) {
      addIdentityToken(tokens, value)
    }
  }
  return tokens
}

function worktreeAgentIdentityTokens(agent: RawWorktreeAgent): Set<string> {
  return identityTokensFromRecord(agent as unknown as Record<string, unknown>, false)
}

function workerIdentityTokens(raw: RawWorker): Set<string> {
  return identityTokensFromRecord(raw as unknown as Record<string, unknown>, true)
}

/**
 * Agente do worktree pertencente a ESTE worker, casado só por identidade única
 * (`sessionId`/`orcaSessionId`/`address` x `terminal`/`handle`). Nunca escolhe um
 * agente qualquer do mesmo `worktreePath`/`workspaceId`.
 */
export function pickWorktreeAgentForWorker(
  agents: RawWorktreeAgent[] | undefined,
  raw: RawWorker | undefined
): RawWorktreeAgent | undefined {
  if (!raw) return undefined
  const tokens = workerIdentityTokens(raw)
  if (tokens.size === 0) return undefined
  const matched = (agents ?? []).filter((agent) => {
    const agentTokens = worktreeAgentIdentityTokens(agent)
    for (const token of agentTokens) {
      if (tokens.has(token)) return true
    }
    return false
  })
  return matched.length > 0 ? pickWorktreeAgent(matched) : undefined
}

function isTerminalWorktreeAgent(agent: RawWorktreeAgent): boolean {
  const state = (agent.state ?? '').trim().toLowerCase()
  return state === 'done' || state === 'idle' || state === 'inactive' || state === 'exited' || state === 'succeeded'
}

export function resolveWorktreeAgentForWorker(
  agents: RawWorktreeAgent[] | undefined,
  raw: RawWorker | undefined,
  concluded: boolean,
  allowFallback = true
): RawWorktreeAgent | undefined {
  const matched = pickWorktreeAgentForWorker(agents, raw)
  if (matched) return concluded && !isTerminalWorktreeAgent(matched) ? undefined : matched
  if (!allowFallback) return undefined
  if (concluded) {
    const list = agents ?? []
    return list.length === 1 && isTerminalWorktreeAgent(list[0]) ? list[0] : undefined
  }
  return pickWorktreeAgent(agents)
}

export function workspaceWorkerCount(
  input: { workers: readonly RawWorker[]; worktrees: readonly RawWorktree[] },
  raw: RawWorker | undefined
): number {
  if (!raw) return 0
  const tree = raw.workspace ? findWorktree(input.worktrees, raw.workspace) : undefined
  const key = tree?.worktreeId ?? (raw.workspace ?? '').trim()
  if (!key) return 0
  let count = 0
  for (const candidate of input.workers) {
    if (!isActiveWorker(candidate)) continue
    const candidateTree = candidate.workspace
      ? findWorktree(input.worktrees, candidate.workspace)
      : undefined
    const candidateKey = candidateTree?.worktreeId ?? (candidate.workspace ?? '').trim()
    if (candidateKey === key) count += 1
  }
  return count
}

export function terminalOutcomeOfRawWorker(raw: RawWorker): boolean {
  return Boolean(
    workerTerminalOutcome({
      state: raw.state,
      rawState: raw.state,
      liveness: raw.liveness,
      status: raw.status,
      outcome: raw.outcome,
      terminalState: raw.terminalState,
      finishedAt: raw.finishedAt
    })
  )
}

function worktreeMatchesBot(tree: RawWorktree, bot: BotNode): boolean {
  const treeBot = (tree.bot ?? '').trim().toLowerCase()
  if (!treeBot) return false
  return (
    treeBot === bot.id.trim().toLowerCase() ||
    treeBot === bot.name.trim().toLowerCase() ||
    treeBot === bot.folder.trim().toLowerCase()
  )
}

function isHomeWorktree(tree: RawWorktree): boolean {
  if (tree.botHome === true) return true
  const id = (tree.worktreeId ?? '').trim()
  const pathPart = id.includes('::') ? id.slice(id.indexOf('::') + 2) : id
  return /[\\/]\.orca[\\/]bots[\\/]/i.test(pathPart)
}

function liveWorktreeFor(bot: BotNode, worktrees: RawWorktree[]): RawWorktree | undefined {
  const live = worktrees.filter((tree) => isWorktreeLive(tree) && worktreeMatchesBot(tree, bot))
  if (live.length === 0) return undefined
  return live.reduce((latest, tree) =>
    (tree.lastActivityAt ?? 0) >= (latest.lastActivityAt ?? 0) ? tree : latest
  )
}

/** Worktree vivo para a sessão Home: prefere o worktree Home quando houver. */
function liveSessionWorktreeFor(
  bot: BotNode,
  worktrees: RawWorktree[]
): RawWorktree | undefined {
  const live = worktrees.filter((tree) => isWorktreeLive(tree) && worktreeMatchesBot(tree, bot))
  if (live.length === 0) return undefined
  const home = live.filter(isHomeWorktree)
  const pool = home.length > 0 ? home : live
  return pool.reduce((latest, tree) =>
    (tree.lastActivityAt ?? 0) >= (latest.lastActivityAt ?? 0) ? tree : latest
  )
}

function latestOpenChat(chats: RawBotChat[]): RawBotChat | undefined {
  const open = chats.filter((chat) => !chat.closed)
  if (open.length === 0) return undefined
  return open.reduce((latest, chat) =>
    (chat.lastActivityAt ?? 0) >= (latest.lastActivityAt ?? 0) ? chat : latest
  )
}

/**
 * Chat da sessão em execução: prioriza o chat aberto cujo id de sessão corresponde ao
 * `orcaSessionId` do agente do worktree; sem correspondência, cai no chat aberto mais recente.
 */
function chatForWorktreeAgent(
  chats: RawBotChat[],
  workingAgent: RawWorktreeAgent | undefined
): RawBotChat | undefined {
  const latest = latestOpenChat(chats)
  if (!workingAgent) return latest
  const agentSessionIds = new Set(
    sessionIdsFromFields(workingAgent as unknown as Record<string, unknown>)
  )
  if (agentSessionIds.size === 0) return latest
  const matching = chats.filter(
    (chat) =>
      !chat.closed &&
      sessionIdsFromChat(chat).some((sessionId) => agentSessionIds.has(sessionId))
  )
  if (matching.length === 0) return latest
  return matching.reduce((latestMatch, chat) =>
    (chat.lastActivityAt ?? 0) >= (latestMatch.lastActivityAt ?? 0) ? chat : latestMatch
  )
}

/** Fonte de modelo opcional em metadados de sessão/transcript do agente do worktree. */
export function worktreeAgentModelSource(agent: RawWorktreeAgent | undefined): string | null {
  if (!agent) return null
  const candidates: string[] = []
  const push = (value: string | null | undefined) => {
    const trimmed = typeof value === 'string' ? value.trim() : ''
    if (trimmed) candidates.push(trimmed)
  }
  push(agent.agent)
  if (agent.provider && agent.model) push(`${agent.provider}/${agent.model}`)
  push(agent.model)
  push(agent.agentType)
  return candidates.find((value) => value.includes('/')) ?? candidates[0] ?? null
}

function workspaceMatchesWorktree(workspace: string | null | undefined, worktreeId: string): boolean {
  const value = (workspace ?? '').trim()
  const tree = worktreeId.trim()
  if (!value || !tree) return false
  if (value === tree || value.startsWith(`${tree}::`) || tree.startsWith(`${value}::`)) return true
  return value.split('::')[0] === tree.split('::')[0]
}

/**
 * Modelo real da sessão viva: `model` do chat correspondente (`bot chats`),
 * `model` da sessão em `agent list`, metadado do agente do worktree, worker ativo do
 * `worker-list`/`worker-show` no mesmo workspace ou, por último, o motor do bot.
 * Nunca usa `launch.model` nem o modelo global do OpenCode como fallback.
 */
function sessionAgentSource(
  input: BuildInput,
  tree: RawWorktree,
  workingAgent: RawWorktreeAgent | undefined,
  chat: RawBotChat | undefined,
  botAgent: string,
  agentModels: ReadonlyMap<string, LiveSessionModel>
): string | null {
  const chatSource = modelSourceFromChat(chat, botAgent, cleanModelValue(chat?.provider))
  if (chatSource) return chatSource
  const sessionIds = [
    ...(workingAgent
      ? sessionIdsFromFields(workingAgent as unknown as Record<string, unknown>)
      : []),
    ...(chat ? sessionIdsFromChat(chat) : [])
  ]
  const liveSource = sessionModelSourceFromMap(
    agentModels,
    sessionIds,
    workingAgent?.agent ?? workingAgent?.agentType ?? botAgent
  )
  if (liveSource) return liveSource
  const candidates: string[] = []
  const push = (value: string | null | undefined) => {
    const trimmed = typeof value === 'string' ? value.trim() : ''
    if (trimmed) candidates.push(trimmed)
  }
  push(worktreeAgentModelSource(workingAgent))
  for (const raw of input.workers) {
    if (!isActiveWorker(raw)) continue
    if (!workspaceMatchesWorktree(raw.workspace, tree.worktreeId)) continue
    push(raw.agent)
    push(input.workerShows[raw.dispatchId]?.providerModel)
  }
  push(botAgent)
  return candidates.find((value) => value.includes('/')) ?? candidates[0] ?? null
}

function sessionEffortInfo(
  agentModels: ReadonlyMap<string, LiveSessionModel>,
  workingAgent: RawWorktreeAgent | undefined,
  chat: RawBotChat | undefined
): LiveSessionEffort {
  const chatEffort = effortFromChat(chat)
  if (chatEffort) {
    return { effort: chatEffort, effortSource: effortSourceFromChat(chat) }
  }
  const sessionIds = [
    ...(workingAgent
      ? sessionIdsFromFields(workingAgent as unknown as Record<string, unknown>)
      : []),
    ...(chat ? sessionIdsFromChat(chat) : [])
  ]
  return sessionEffortInfoFromMap(agentModels, sessionIds)
}

/** Mapa `chat do handoff -> sessão remetente` a partir das mensagens reais de delegação. */
export function buildHandoffOriginMap(
  items: readonly TaskFlowItem[],
  localUsage: LocalUsageSnapshot | undefined
): Map<string, string> {
  const map = new Map<string, string>()
  const add = (sessionId: unknown, sourceSessionId: unknown): void => {
    const target = normalizeOrcaSessionId(sessionId)
    const source = normalizeOrcaSessionId(sourceSessionId)
    if (!target || !source || target === source || map.has(target)) return
    map.set(target, source)
  }
  const addRecord = (record: { delegatedSessions?: readonly DelegatedSessionUsage[] } | undefined): void => {
    for (const session of record?.delegatedSessions ?? []) {
      add(session?.sessionId ?? session?.chatId, session?.sourceSessionId ?? session?.parentSessionId)
    }
  }
  for (const record of Object.values(localUsage?.itemsByUid ?? {})) addRecord(record)
  for (const record of Object.values(localUsage?.itemsByKey ?? {})) addRecord(record)
  for (const item of items) addRecord(item.usage)
  return map
}

export function handoffOriginFor(
  map: ReadonlyMap<string, string>,
  sessionId: string | null | undefined
): string | undefined {
  const key = normalizeOrcaSessionId(sessionId)
  return key ? map.get(key) : undefined
}

/** Sessão viva (chat aberto sem Item/dispatch) que deve aparecer como execução no card. */
export function buildLiveSessions(
  input: BuildInput,
  botNodes: BotNode[],
  workersByParent: Map<string, WorkerExecution[]>,
  items: TaskFlowItem[],
  agentModels: ReadonlyMap<string, LiveSessionModel>,
  handoffOrigins: ReadonlyMap<string, string>
): Map<string, WorkerExecution[]> {
  const byBot = new Map<string, WorkerExecution[]>()
  for (const bot of botNodes) {
    const tree = liveSessionWorktreeFor(bot, input.worktrees)
    if (!tree) continue
    const homeTree = isHomeWorktree(tree)
    const activeWorkersForBot = workersByParent.get(bot.id) ?? []
    const treeSharedWithWorker = activeWorkersForBot.some(
      (worker) =>
        worker.kind !== 'session' &&
        worker.workspaceId &&
        workspaceMatchesWorktree(worker.workspaceId, tree.worktreeId)
    )
    const distinctHome = homeTree && !treeSharedWithWorker
    if (activeWorkersForBot.length > 0 && !distinctHome) continue
    const alreadyInFlow = items.some(
      (item) =>
        item.ownerBotId === bot.id &&
        (item.status === 'in-progress' || item.status === 'reviewing')
    )
    if (alreadyInFlow && !distinctHome) continue

    const chats = lookupBotData(input.botChats, bot) ?? []
    const workingAgent = pickWorktreeAgent(tree.agents)
    const chat = chatForWorktreeAgent(chats, workingAgent)
    const modelSource = sessionAgentSource(
      input,
      tree,
      workingAgent,
      chat,
      bot.agent,
      agentModels
    )
    const effortInfo = sessionEffortInfo(agentModels, workingAgent, chat)
    const agent = agentEngine(modelSource ?? undefined)
    const botFallbackLabel =
      bot.hostKind === 'ssh' ? 'SSH' : bot.hostKind === 'local' ? 'Local' : undefined
    const hostDisplay = resolveHostDisplay({
      hostId: tree.hostId ?? bot.hostId,
      hostLabel: tree.hostLabel ?? botFallbackLabel,
      hostDetail: tree.hostDetail ?? bot.hostDetail
    })
    const title = chat?.title?.trim() || `${bot.name} · Home`
    const sessionIsHome = chat ? chatRecordIsHome(chat) : isHomeWorktree(tree)
    const promptRaw = clampText(
      (workingAgent?.prompt?.trim() || chat?.lastAsked?.trim() || '').trim()
    )
    const attention = attentionFor(tree, workingAgent, undefined)
    const localTelemetryAllowed = hostDisplay.hostKind !== 'ssh'
    const sessionChatTokens = localTelemetryAllowed
      ? chatTokensFor(input.localUsage, chat?.id)
      : undefined
    const sessionChatRounds = localTelemetryAllowed
      ? chatRoundsFor(input.localUsage, chat?.id)
      : undefined
    const sessionModelLabel = modelLabelFor(modelSource ?? bot.agent)
    const sessionContextLimit = findModelContextLimit(
      input.modelContextLimits,
      modelSource,
      sessionModelLabel
    )
    const resolvedHostId =
      tree.hostId?.trim() ||
      (bot.hostKind === hostDisplay.hostKind ? bot.hostId?.trim() : undefined)
    const attentionSignal = classifyWorkerAttention({
      state: attention.permissionBlocked ? 'permission' : 'working',
      attentionCategories: attention.attentionCategories,
      permissionBlocked: attention.permissionBlocked,
      interrupted: attention.interrupted,
      lastMessage: workingAgent?.lastAssistantMessage
    })
    const sessionLastRoundAtMs = roundSeriesLastTimestampMs(sessionChatRounds)
    const sessionUpdatedAtMs = chatSessionLastTurnAtMs(input.localUsage, chat?.id)
    const originSessionId = handoffOriginFor(handoffOrigins, chat?.id)
    const agentSessionId =
      normalizeOrcaSessionId(workingAgent?.orcaSessionId) ??
      normalizeOrcaSessionId(workingAgent?.address) ??
      (workingAgent
        ? sessionIdsFromFields(workingAgent as unknown as Record<string, unknown>)[0]
        : undefined)
    const session: WorkerExecution = {
      dispatchId: `session:${bot.id}:${chat?.id ?? 'home'}`,
      taskId: '',
      parentBotId: bot.id,
      parentBotName: bot.name,
      ...(originSessionId ? { originSessionId } : {}),
      ...(agentSessionId ? { agentSessionId } : {}),
      agent,
      agentIconSrc: agentIconFor(modelSource ?? bot.agent),
      modelLabel: sessionModelLabel,
      modelStatus: modelStatusFor(modelSource ?? undefined),
      ...(effortInfo.effort ? { effort: effortInfo.effort } : {}),
      ...(effortInfo.effort && effortInfo.effortSource
        ? { effortSource: effortInfo.effortSource }
        : {}),
      host: hostDisplay.host,
      ...(resolvedHostId ? { hostId: resolvedHostId } : {}),
      hostKind: hostDisplay.hostKind,
      ...(hostDisplay.hostDetail ? { hostDetail: hostDisplay.hostDetail } : {}),
      workspaceLabel:
        tree.displayName?.trim() || tree.branch?.trim() || chat?.title?.trim() || 'Home',
      state: attention.permissionBlocked ? 'waiting' : 'working',
      startedAtMs:
        validTimestamp(workingAgent?.stateStartedAt) ??
        validTimestamp(workingAgent?.startedAt) ??
        validTimestamp(chat?.lastActivityAt) ??
        validTimestamp(tree.lastActivityAt) ??
        0,
      kind: 'session',
      ...(sessionIsHome ? { homeChat: true } : {}),
      ...executionRichness(workingAgent, tree, 'session', chat?.lastActivityAt),
      ...attention,
      ...(attentionSignal.kind !== 'ok' ? { attentionKind: attentionSignal.kind } : {}),
      ...(attentionSignal.summary ? { failureSummary: attentionSignal.summary } : {}),
      ...(chat?.id ? { chatId: chat.id } : {}),
      ...(sessionChatTokens ? { tokens: sessionChatTokens } : {}),
      ...(sessionChatRounds ? { rounds: sessionChatRounds } : {}),
      ...(sessionLastRoundAtMs !== undefined ? { lastRoundAtMs: sessionLastRoundAtMs } : {}),
      ...(sessionUpdatedAtMs !== undefined ? { sessionUpdatedAtMs } : {}),
      ...(sessionContextLimit !== undefined ? { modelContextLimit: sessionContextLimit } : {}),
      ...(sessionChatRounds ? { cacheMisses: sessionChatRounds.missCount ?? 0 } : {}),
      title: short(title, 200),
      fullTitle: clampText(title),
      ...(promptRaw ? { prompt: short(promptRaw, 200), fullPrompt: promptRaw } : {}),
      workspaceId: tree.worktreeId,
      ...(tree.branch?.trim() ? { worktreeBranch: tree.branch.trim() } : {}),
      ...(tree.identity?.key?.trim() ? { worktreeIdentityKey: tree.identity.key.trim() } : {})
    }
    const sessionTasks = findSessionTaskChecklist(input.localUsage, [
      chat?.id,
      ...(workingAgent
        ? sessionIdsFromFields(workingAgent as unknown as Record<string, unknown>)
        : [])
    ])
    if (sessionTasks) session.tasks = sessionTasks
    byBot.set(bot.id, [session])
  }
  return byBot
}

interface WorkerBot {
  bot: BotNode
  ownerBotId: string
}

const MAX_CHILDREN = 6

function childrenFor(agent: RawWorktreeAgent | undefined): WorkerChild[] | undefined {
  const raw = agent?.children ?? []
  if (raw.length === 0) return undefined
  return raw.slice(0, MAX_CHILDREN).map((child, index) => {
    const rawName = (child.taskTitle ?? child.conversationName ?? child.agentType ?? `Subagente ${index + 1}`).trim()
    const fullTool = fullToolTextOf(child.toolName, child.toolInput)
    return {
      id: `${child.agentType ?? 'child'}-${child.startedAt ?? index}-${index}`,
      name: short(rawName, 80),
      fullName: clampText(rawName),
      agent: child.agentType ?? 'other',
      state: child.state ?? 'working',
      ...(child.toolName ? { toolName: child.toolName } : {}),
      ...(child.toolInput ? { toolInput: short(child.toolInput, 120) } : {}),
      ...(fullTool ? { fullToolText: clampText(fullTool) } : {}),
      ...(child.startedAt != null && isValidTimestampMs(child.startedAt)
        ? { startedAtMs: child.startedAt }
        : {})
    }
  })
}

/** Categorias de atenção + permissão vindas do worktree e do `worker-show`. */
export function attentionFor(
  worktree: RawWorktree | undefined,
  agent: RawWorktreeAgent | undefined,
  show: WorkerShowInfo | undefined,
  includeWorktreeStatus = true
): Pick<WorkerExecution, 'permissionBlocked' | 'interrupted' | 'attentionCategories'> {
  const categories = (show?.attentionCategories ?? [])
    .map((category) => category.trim().toLowerCase())
    .filter(Boolean)
  const permissionBlocked =
    (includeWorktreeStatus && (worktree?.status ?? '').toLowerCase() === 'permission') ||
    categories.includes('permission')
  const interrupted = Boolean(agent?.interrupted)
  const result: Pick<WorkerExecution, 'permissionBlocked' | 'interrupted' | 'attentionCategories'> = {}
  if (permissionBlocked) result.permissionBlocked = true
  if (interrupted) result.interrupted = true
  if (categories.length > 0) result.attentionCategories = categories
  return result
}

export function executionRichness(
  agent: RawWorktreeAgent | undefined,
  worktree: RawWorktree | undefined,
  kind: ExecutionKind = 'worker',
  chatActivityAt?: number | null,
  options: { allowWorktreeOutput?: boolean; minTimestampMs?: number } = {}
): Pick<
  WorkerExecution,
  'toolName' | 'toolInput' | 'fullToolText' | 'lastMessage' | 'fullLastMessage' | 'stateStartedAtMs' | 'lastOutputAtMs' | 'structuredHostOwned' | 'children'
> {
  const result: Pick<
    WorkerExecution,
    'toolName' | 'toolInput' | 'fullToolText' | 'lastMessage' | 'fullLastMessage' | 'stateStartedAtMs' | 'lastOutputAtMs' | 'structuredHostOwned' | 'children'
  > = {}
  if (agent?.toolName) result.toolName = agent.toolName.trim()
  if (agent?.toolInput) result.toolInput = short(agent.toolInput, 120)
  const fullTool = fullToolTextOf(agent?.toolName, agent?.toolInput)
  if (fullTool) result.fullToolText = clampText(fullTool)
  if (agent?.lastAssistantMessage) {
    result.lastMessage = short(agent.lastAssistantMessage, 160)
    result.fullLastMessage = clampText(agent.lastAssistantMessage)
  }
  const stateStarted =
    validTimestamp(agent?.stateStartedAt) ?? validTimestamp(agent?.startedAt)
  if (stateStarted != null) result.stateStartedAtMs = stateStarted
  const structured = kind === 'session' || agent?.structuredHostOwned === true
  if (structured) result.structuredHostOwned = true
  const agentActivity = latestTimestamp(agent?.updatedAt, stateStarted)
  const worktreeOutput = options.allowWorktreeOutput === false ? undefined : worktree?.lastOutputAt
  let lastOutputAtMs = structured
    ? latestTimestamp(agentActivity, kind === 'session' ? chatActivityAt : undefined)
    : latestTimestamp(worktreeOutput, agentActivity)
  const minTimestampMs =
    typeof options.minTimestampMs === 'number' &&
    Number.isFinite(options.minTimestampMs) &&
    options.minTimestampMs > 0
      ? options.minTimestampMs
      : undefined
  if (minTimestampMs !== undefined && (lastOutputAtMs == null || lastOutputAtMs < minTimestampMs)) {
    lastOutputAtMs = minTimestampMs
  }
  if (lastOutputAtMs != null) result.lastOutputAtMs = lastOutputAtMs
  const children = childrenFor(agent)
  if (children) result.children = children
  return result
}

function fullToolTextOf(toolName?: string | null, toolInput?: string | null): string | undefined {
  const name = (toolName ?? '').trim()
  const input = (toolInput ?? '').trim()
  if (!name && !input) return undefined
  return input ? `${name || 'tool'}: ${input}` : name
}

export function isRunningExecutionState(worker: WorkerExecution): boolean {
  if (worker.state === 'working') return true
  const raw = (worker.rawState ?? '').trim().toLowerCase()
  return (
    raw === 'working' ||
    raw === 'running' ||
    raw === 'in_progress' ||
    raw === 'in-progress' ||
    raw === 'active' ||
    raw === 'busy'
  )
}

export function botForWorktree(tree: RawWorktree, botNodes: BotNode[]): BotNode | undefined {
  const key = (tree.bot ?? '').trim().toLowerCase()
  if (!key) return undefined
  return botNodes.find(
    (bot) =>
      bot.name.trim().toLowerCase() === key ||
      bot.folder.trim().toLowerCase() === key ||
      bot.id.trim().toLowerCase() === key
  )
}

export function botForChatsKey(key: string, botNodes: BotNode[]): BotNode | undefined {
  const lowered = key.trim().toLowerCase()
  if (!lowered) return undefined
  const tail = lowered.includes(':') ? lowered.slice(lowered.lastIndexOf(':') + 1) : lowered
  return botNodes.find((bot) => {
    const id = bot.id.trim().toLowerCase()
    const name = bot.name.trim().toLowerCase()
    const folder = bot.folder.trim().toLowerCase()
    return id === lowered || name === lowered || folder === lowered || name === tail || folder === tail
  })
}
