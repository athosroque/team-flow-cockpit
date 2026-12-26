// Ações de navegação dos painéis (Fase 2): abrir Home/chat de bot e ir para um workspace.
// Recebem um subconjunto da Host API para poderem ser testadas com mocks, sem Orca real.
// Alinhadas à Host API 1.11: `bot.open({ botId, hostId? })` e `workspace.open({ workspaceId, hostId? })`.
import type { OpenActionResult, OpenBotInput, OpenWorkspaceInput } from '../types'
import { normalizeOrcaSessionId } from './orca-session'

/** Parte da Host API usada aqui (worker: `orca.host`). */
export interface OpenHost {
  has(method: string): boolean
  call(method: string, params?: unknown): Promise<unknown>
}

export interface WorkspaceRow {
  id?: string
  name?: string
  path?: string
  kind?: string | null
  branch?: string | null
  hostId?: string | null
  identityKey?: string | null
  identity?: { key?: string | null } | null
}

function normalizeBranch(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/^refs\/heads\//i, '')
}

function stripIdentityPrefix(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/^identity:/i, '')
}

/** `hostId` que o Orca usa para o próprio computador. */
const LOCAL_HOST_ID = 'local'

function quotePosix(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

function quotePowerShell(value: string): string {
  return `'${value.replace(/'/g, `''`)}'`
}

function commandFor(platform: string): { bin: string; quote: (value: string) => string } {
  if (platform === 'win32') return { bin: 'orca.exe', quote: quotePowerShell }
  return { bin: 'orca', quote: quotePosix }
}

export function botFallback(
  input: OpenBotInput,
  platform: string = process.platform
): string {
  const { bin, quote } = commandFor(platform)
  const bot = quote(input.botName)
  return input.chatId
    ? `${bin} bot chats open ${quote(input.chatId)} --bot ${bot}`
    : `${bin} bot chats --bot ${bot}`
}

export function workspaceFallback(
  input: OpenWorkspaceInput,
  platform: string = process.platform
): string {
  const { bin, quote } = commandFor(platform)
  const selector = input.identityKey
    ? `identity:${input.identityKey}`
    : /^(id:|folder:|identity:)/i.test(input.workspaceId)
      ? input.workspaceId
      : `id:${input.workspaceId}`
  return `${bin} worktree activate --worktree ${quote(selector)}`
}

/** Monta `{ hostId }` só quando há um id real, para não enviar `hostId: undefined` ao Host. */
function hostIdParam(hostId: string | null | undefined): { hostId?: string } {
  const trimmed = (hostId ?? '').trim()
  return trimmed ? { hostId: trimmed } : {}
}

/** Lê o `code` de um erro da Host API (`Error` com `.code`, objeto ou string). */
function errorCode(error: unknown): string | null {
  if (!error) return null
  if (typeof error === 'string') return error
  if (typeof error === 'object') {
    const value = error as { code?: unknown; reason?: unknown }
    if (typeof value.code === 'string') return value.code
    if (typeof value.reason === 'string') return value.reason
  }
  return null
}

/**
 * Erros do Host da Host API 1.11: `host_not_found`, `action_unavailable` e ausência de
 * workspace mapeiam para `unavailable`; o resto (`workspace_not_found`, `bot_not_found`,
 * `ambiguous_bot`, `action_failed`, desconhecido) mapeia para `action_failed`.
 * Sem código reconhecível, mantém o `fallback` histórico do plugin.
 */
function failureReason(error: unknown, fallback: string): string {
  const code = errorCode(error)
  if (!code) return fallback
  if (code === 'unavailable' || code === 'host_not_found' || code === 'action_unavailable') {
    return 'unavailable'
  }
  return 'action_failed'
}

export type OpenLogFn = (line: string) => void

function errorMessage(error: unknown): string {
  if (!error) return ''
  if (typeof error === 'string') return error
  if (error instanceof Error) return error.message
  if (typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string') return message
  }
  return ''
}

/** Registra uma falha da Host API com método, identificadores, código e mensagem. */
function logFailure(
  log: OpenLogFn | undefined,
  method: string,
  ids: Record<string, string | null | undefined>,
  error: unknown
): void {
  if (!log) return
  const pairs = Object.entries(ids)
    .filter(([, value]) => value != null && value !== '')
    .map(([key, value]) => `${key}=${value}`)
  const code = errorCode(error) ?? 'sem-codigo'
  const message = errorMessage(error)
  const detail = [
    `Host API ${method} falhou`,
    pairs.length > 0 ? pairs.join(' ') : null,
    `code=${code}`,
    message ? `msg=${message}` : null
  ]
    .filter(Boolean)
    .join(' · ')
  log(detail)
}

async function listWorkspaces(host: OpenHost): Promise<WorkspaceRow[]> {
  if (!host.has('workspace.list')) return []
  try {
    const result = (await host.call('workspace.list', { includeStatus: false })) as {
      workspaces?: WorkspaceRow[]
    } | null
    return result?.workspaces ?? []
  } catch {
    return []
  }
}

export function matchesBotWorkspace(row: WorkspaceRow, input: OpenBotInput): boolean {
  if (input.hostId && row.hostId && row.hostId !== input.hostId) return false
  const name = (input.botName ?? '').trim().toLowerCase()
  const folder = (input.folder ?? '').trim().toLowerCase()
  const rowName = (row.name ?? '').trim().toLowerCase()
  const path = (row.path ?? '').trim().toLowerCase().replace(/\\/g, '/')
  // Pasta/home de bot: `/bots/<folder>` no fim do caminho ou dentro de `/.orca/bots/`.
  // Um repositório git comum com o mesmo nome do bot nunca pode casar só pelo nome.
  if (folder && path.endsWith(`/bots/${folder}`)) return true
  if (!name || rowName !== name) return false
  if (path.includes('/.orca/bots/')) return true
  return (row.kind ?? '').trim().toLowerCase() === 'folder'
}

function matchesWorkspace(row: WorkspaceRow, input: OpenWorkspaceInput): boolean {
  if (input.hostId && row.hostId && row.hostId !== input.hostId) return false
  const id = (row.id ?? '').trim()
  const workspaceId = (input.workspaceId ?? '').trim()
  const identityKey = (input.identityKey ?? '').trim()
  if (workspaceId && id === workspaceId) return true
  const rowIdentity = stripIdentityPrefix(row.identityKey ?? row.identity?.key)
  const idClean = stripIdentityPrefix(id)
  if (identityKey) {
    const keyClean = stripIdentityPrefix(identityKey)
    if (keyClean && (idClean === keyClean || stripIdentityPrefix(rowIdentity) === keyClean)) return true
    if (keyClean && idClean && (idClean.endsWith(keyClean) || keyClean.endsWith(idClean))) return true
  }
  if (workspaceId && idClean && stripIdentityPrefix(workspaceId) === idClean) return true
  const rowBranch = normalizeBranch(row.branch)
  const inputBranch = normalizeBranch(input.branch)
  if (inputBranch && rowBranch === inputBranch) {
    if (!input.host || !row.hostId || row.hostId === input.host) return true
  }
  return false
}

/**
 * Na Host API 1.10 (`!host.has('bot.open')`), `workspace.open` usa `z.strictObject({ workspaceId })`
 * e rejeita `hostId` (inclusive `hostId: 'local'`). Só envia `hostId` quando ele é de um host
 * pareado/remoto real e o Host suporta a Host API 1.11+ (`host.has('bot.open')`).
 */
function workspaceOpenParams(
  host: OpenHost,
  workspaceId: string,
  hostId?: string | null
): { workspaceId: string; hostId?: string } {
  const trimmed = (hostId ?? '').trim()
  if (trimmed && trimmed.toLowerCase() !== LOCAL_HOST_ID && host.has('bot.open')) {
    return { workspaceId, hostId: trimmed }
  }
  return { workspaceId }
}

async function openWorkspaceRow(
  host: OpenHost,
  workspaceId: string,
  hostId?: string | null
): Promise<OpenActionResult> {
  await host.call('workspace.open', workspaceOpenParams(host, workspaceId, hostId))
  return { ok: true, opened: 'workspace', workspaceId }
}

/** Abre o Home/chat do bot; cai num fallback claro quando ele só existe no servidor pareado. */
export async function openBot(
  host: OpenHost,
  input: OpenBotInput,
  log?: OpenLogFn,
  platform: string = process.platform
): Promise<OpenActionResult> {
  const hostId = input.hostId ?? null
  const rows = await listWorkspaces(host)
  const row = rows.find((candidate) => matchesBotWorkspace(candidate, input))
  if (row?.id && host.has('workspace.open')) {
    try {
      return await openWorkspaceRow(host, row.id, row.hostId ?? hostId)
    } catch (error) {
      logFailure(log, 'workspace.open', { botId: input.botId, workspaceId: row.id, hostId: row.hostId ?? hostId }, error)
      // segue para `bot.open` (Host API 1.11) e, se preciso, para o fallback do CLI
    }
  }

  if (host.has('bot.open')) {
    try {
      await host.call('bot.open', { botId: input.botId, ...hostIdParam(hostId) })
      return { ok: true, opened: 'bot' }
    } catch (error) {
      logFailure(log, 'bot.open', { botId: input.botId, hostId }, error)
      return {
        ok: false,
        reason: failureReason(error, 'paired_bot_not_openable_yet'),
        fallbackCommand: botFallback(input, platform),
        message: `O bot ${input.botName} não abriu pelo painel; use o comando abaixo.`
      }
    }
  }

  return {
    ok: false,
    reason: 'paired_bot_not_openable_yet',
    fallbackCommand: botFallback(input, platform),
    message: `O bot ${input.botName} ainda não abre pelo painel; use o comando abaixo.`
  }
}

/**
 * Volta à Home/Bots pelo histórico do Orca (`worktree.history.back` via `commands.run`).
 * Quando a ação não está disponível ou falha, cai no `openBot` do bot de fallback.
 */
export async function goHomeBack(
  host: OpenHost,
  fallback: OpenBotInput | undefined,
  log?: OpenLogFn
): Promise<OpenActionResult> {
  if (host.has('commands.run')) {
    try {
      const result = (await host.call('commands.run', {
        action: 'worktree.history.back'
      })) as { ran?: boolean } | null
      if (result?.ran === true) return { ok: true }
    } catch (error) {
      logFailure(log, 'commands.run', { action: 'worktree.history.back' }, error)
    }
  }
  if (!fallback?.botId) {
    return {
      ok: false,
      reason: 'history_back_unavailable',
      message: 'Não foi possível voltar para a Home/Bots agora.'
    }
  }
  return openBot(host, fallback, log)
}

export interface OpenWorkspaceTiming {
  sleep?: (ms: number) => Promise<void>
  pollMs?: number
  maxWaitMs?: number
  settleMs?: number
}

export const COLD_OPEN_REFRESH_POLL_MS = 50
export const COLD_OPEN_REFRESH_MAX_WAIT_MS = 800
export const COLD_OPEN_REFRESH_SETTLE_MS = 120

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function normalizeWorkspaceRef(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.trim().toLowerCase().replace(/^id:/, '')
}

function workspaceRefSet(values: (string | null | undefined)[]): Set<string> {
  const refs = new Set<string>()
  for (const value of values) {
    const ref = normalizeWorkspaceRef(value)
    if (ref) refs.add(ref)
  }
  return refs
}

function agentPaneSessionId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const match = /^structured-agent-session-([0-9a-f-]{36}):/i.exec(value.trim())
  return match ? normalizeOrcaSessionId(match[1]) : undefined
}

function agentMatchesWorkerSession(
  agent: {
    sessionId?: unknown
    orcaSessionId?: unknown
    address?: unknown
    paneKey?: unknown
  },
  sessionId: string
): boolean {
  return [
    normalizeOrcaSessionId(agent.sessionId),
    normalizeOrcaSessionId(agent.orcaSessionId),
    normalizeOrcaSessionId(agent.address),
    agentPaneSessionId(agent.paneKey)
  ].some((candidate) => candidate === sessionId)
}

/**
 * Foca direto a aba da sessão do worker (Host API 1.7+: `agents.list` + `terminal.focus`),
 * sem passar pelo `cmd` default do `workspace.open`. Sem sessão/agent/terminal compatível
 * devolve `{ focused: false }` para o fallback `workspace.open`.
 *
 * Host API 1.10 expõe em `agents.list` o `sessionId` do provider (ex.: OpenCode `ses_...`),
 * não o `orcaSessionId` do worktree; hosts mais novos podem trazer `orcaSessionId`/`address`.
 * A correspondência aceita ambos por feature detection e só chama `terminal.focus` quando há
 * `terminalId` real (abas nativas de chat não têm terminal).
 */
export async function focusWorkerSessionTerminal(
  host: OpenHost,
  workspaceSelector: string,
  sessionRaw: string | null | undefined,
  log?: OpenLogFn
): Promise<{ focused: boolean; terminalId?: string }> {
  const sessionId = normalizeOrcaSessionId(sessionRaw)
  if (!sessionId || !workspaceSelector.trim()) return { focused: false }
  if (!host.has('agents.list') || !host.has('terminal.focus')) return { focused: false }
  let terminalId = ''
  try {
    const result = (await host.call('agents.list', { workspaceId: workspaceSelector })) as {
      agents?: {
        terminalId?: unknown
        sessionId?: unknown
        orcaSessionId?: unknown
        address?: unknown
        paneKey?: unknown
      }[]
    } | null
    const agents = Array.isArray(result?.agents) ? result.agents : []
    const match = agents.find((agent) => agentMatchesWorkerSession(agent, sessionId))
    terminalId = typeof match?.terminalId === 'string' ? match.terminalId.trim() : ''
  } catch (error) {
    logFailure(log, 'agents.list', { workspaceId: workspaceSelector, sessionId }, error)
    return { focused: false }
  }
  if (!terminalId) return { focused: false }
  try {
    const response = (await host.call('terminal.focus', { terminalId })) as {
      focused?: unknown
    } | null
    return response?.focused === true
      ? { focused: true, terminalId }
      : { focused: false, terminalId }
  } catch (error) {
    logFailure(log, 'terminal.focus', { terminalId, sessionId }, error)
    return { focused: false, terminalId }
  }
}

async function readFocusedWorkspaceRef(host: OpenHost): Promise<string | null> {
  if (!host.has('workspace.readContext')) return null
  try {
    const context = (await host.call('workspace.readContext')) as {
      workspaceId?: unknown
    } | null
    const ref = normalizeWorkspaceRef(context?.workspaceId)
    return ref || null
  } catch {
    return null
  }
}

/**
 * Primeiro `workspace.open` numa worktree fria acontece antes das abas/status estruturados
 * chegarem ao renderer. Depois que o foco confirma o workspace alvo, reabrir uma vez dispara o
 * caminho nativo que prefere o chat estruturado vivo; se o usuário já mudou de workspace, aborta.
 */
async function refreshStructuredWorkerFocus(
  host: OpenHost,
  targetRefs: ReadonlySet<string>,
  openParams: { workspaceId: string; hostId?: string },
  log: OpenLogFn | undefined,
  timing: OpenWorkspaceTiming
): Promise<boolean> {
  if (!host.has('workspace.readContext') || targetRefs.size === 0) return false
  const sleep = timing.sleep ?? defaultSleep
  const pollMs = Math.max(1, Math.trunc(timing.pollMs ?? COLD_OPEN_REFRESH_POLL_MS))
  const maxWaitMs = Math.max(0, Math.trunc(timing.maxWaitMs ?? COLD_OPEN_REFRESH_MAX_WAIT_MS))
  const settleMs = Math.max(0, Math.trunc(timing.settleMs ?? COLD_OPEN_REFRESH_SETTLE_MS))
  const attempts = Math.max(1, Math.ceil(maxWaitMs / pollMs))
  let active = false
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const focused = await readFocusedWorkspaceRef(host)
    if (focused && targetRefs.has(focused)) {
      active = true
      break
    }
    await sleep(pollMs)
  }
  if (!active) return false
  if (settleMs > 0) await sleep(settleMs)
  const stillFocused = await readFocusedWorkspaceRef(host)
  if (!stillFocused || !targetRefs.has(stillFocused)) return false
  try {
    await host.call('workspace.open', openParams)
    return true
  } catch (error) {
    logFailure(log, 'workspace.open', { workspaceId: openParams.workspaceId, refocus: '1' }, error)
    return false
  }
}

async function finishOpenedWorkspace(
  host: OpenHost,
  input: OpenWorkspaceInput,
  row: WorkspaceRow | undefined,
  resultWorkspaceId: string,
  openParams: { workspaceId: string; hostId?: string },
  log: OpenLogFn | undefined,
  timing: OpenWorkspaceTiming,
  retryTerminalFocus: boolean
): Promise<OpenActionResult> {
  const sessionId = normalizeOrcaSessionId(input.sessionId)
  if (!sessionId) {
    return { ok: true, opened: 'workspace', workspaceId: resultWorkspaceId }
  }
  const focusSelector = row?.id ?? input.workspaceId
  if (retryTerminalFocus) {
    const focus = await focusWorkerSessionTerminal(host, focusSelector, sessionId, log)
    if (focus.focused) {
      return {
        ok: true,
        opened: 'workspace',
        workspaceId: resultWorkspaceId,
        focusedSession: true
      }
    }
  }
  const identityKey = stripIdentityPrefix(input.identityKey)
  const targetRefs = workspaceRefSet([
    row?.id,
    input.workspaceId,
    resultWorkspaceId,
    openParams.workspaceId,
    identityKey ? `identity:${identityKey}` : ''
  ])
  if (!retryTerminalFocus) {
    await refreshStructuredWorkerFocus(host, targetRefs, openParams, log, timing)
  }
  return { ok: true, opened: 'workspace', workspaceId: resultWorkspaceId }
}

/** Abre o workspace no Orca; devolve fallback amigável quando ele só existe no host pareado. */
export async function openWorkspace(
  host: OpenHost,
  input: OpenWorkspaceInput,
  log?: OpenLogFn,
  platform: string = process.platform,
  timing: OpenWorkspaceTiming = {}
): Promise<OpenActionResult> {
  const hostId = input.hostId ?? null
  const rows = await listWorkspaces(host)
  const row = rows.find((candidate) => matchesWorkspace(candidate, input))
  const sessionId = normalizeOrcaSessionId(input.sessionId)
  let retryTerminalFocus = false
  if (sessionId) {
    const focus = await focusWorkerSessionTerminal(
      host,
      row?.id ?? input.workspaceId,
      sessionId,
      log
    )
    if (focus.focused) {
      return {
        ok: true,
        opened: 'workspace',
        workspaceId: row?.id ?? input.workspaceId,
        focusedSession: true
      }
    }
    retryTerminalFocus = Boolean(focus.terminalId)
  }
  if (!host.has('workspace.open')) {
    return {
      ok: false,
      reason: 'paired_workspace_not_openable_yet',
      fallbackCommand: workspaceFallback(input, platform),
      message: 'Este Orca não expõe abrir workspace pelo painel; use o comando abaixo.'
    }
  }

  if (row?.id) {
    const openParams = workspaceOpenParams(host, row.id, row.hostId ?? hostId)
    try {
      await host.call('workspace.open', openParams)
      return await finishOpenedWorkspace(
        host,
        input,
        row,
        row.id,
        openParams,
        log,
        timing,
        retryTerminalFocus
      )
    } catch (error) {
      logFailure(log, 'workspace.open', { workspaceId: row.id, hostId: row.hostId ?? hostId }, error)
      return {
        ok: false,
        reason: failureReason(error, 'workspace_open_failed'),
        fallbackCommand: workspaceFallback(input, platform),
        message: 'Não foi possível abrir o workspace agora; use o comando abaixo.'
      }
    }
  }

  // Workspace remoto/pareado ausente de `workspace.list`: tenta abrir pelo `hostId`
  // (Host API 1.11) antes de cair no fallback do CLI.
  const trimmedHostId = (hostId ?? '').trim()
  const isPairedRemote = Boolean(trimmedHostId) && trimmedHostId.toLowerCase() !== LOCAL_HOST_ID
  if (isPairedRemote) {
    const openParams = workspaceOpenParams(host, input.workspaceId, trimmedHostId)
    try {
      await host.call('workspace.open', openParams)
      return await finishOpenedWorkspace(
        host,
        input,
        row,
        input.workspaceId,
        openParams,
        log,
        timing,
        retryTerminalFocus
      )
    } catch (error) {
      logFailure(log, 'workspace.open', { workspaceId: input.workspaceId, hostId: trimmedHostId }, error)
      return {
        ok: false,
        reason: failureReason(error, 'paired_workspace_not_openable_yet'),
        fallbackCommand: workspaceFallback(input, platform),
        message: 'O workspace está no host pareado e não abriu aqui; use o comando abaixo.'
      }
    }
  }

  // Workspace local (hostId `local`/ausente) ausente de `workspace.list`: tenta abrir
  // diretamente pelo identityKey (quando existe) ou pelo workspaceId informado.
  const legacyHost = (input.host ?? '').trim().toLowerCase()
  const legacyRemote = !trimmedHostId && legacyHost !== '' && legacyHost !== LOCAL_HOST_ID
  if (!legacyRemote) {
    const identityKey = stripIdentityPrefix(input.identityKey)
    const selector = identityKey ? `identity:${identityKey}` : input.workspaceId
    const openParams = workspaceOpenParams(host, selector, trimmedHostId || null)
    try {
      await host.call('workspace.open', openParams)
      return await finishOpenedWorkspace(
        host,
        input,
        row,
        selector,
        openParams,
        log,
        timing,
        retryTerminalFocus
      )
    } catch (error) {
      logFailure(log, 'workspace.open', { workspaceId: selector, hostId: trimmedHostId }, error)
      return {
        ok: false,
        reason: failureReason(error, 'paired_workspace_not_openable_yet'),
        fallbackCommand: workspaceFallback(input, platform),
        message: 'Não foi possível localizar/abrir este workspace localmente neste host; use o comando abaixo.'
      }
    }
  }

  return {
    ok: false,
    reason: 'paired_workspace_not_openable_yet',
    fallbackCommand: workspaceFallback(input, platform),
    message: 'Não foi possível localizar/abrir este workspace localmente neste host; use o comando abaixo.'
  }
}
