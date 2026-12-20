// Peek de Terminal ao Vivo (worker / Node-side): lê as últimas linhas do terminal
// mais relevante de um workspace pela Host API, com sanitização ANSI/XSS e fallbacks
// amigáveis. Nunca lança exceção para o chamador: erros viram `{ ok: false, error }`.
import type {
  TerminalFocusInput,
  TerminalFocusResult,
  TerminalPeekInput,
  TerminalPeekResult
} from '../types'
import type { OpenHost, WorkspaceRow } from './open-actions'
import { isTerminalCapabilityError } from './terminal-peek-view'

const DEFAULT_MAX_LINES = 35
const MIN_MAX_LINES = 5
const MAX_MAX_LINES = 100
const MAX_LINE_LENGTH = 400
const LOCAL_HOST_ID = 'local'

const ANSI_OSC_PATTERN = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g
const ANSI_CSI_PATTERN = /\x1b\[[0-9;?]*[ -/]*[@-~]/g
const ANSI_SHORT_ESCAPE_PATTERN = /\x1b[@-Z\\-_]/g
const CONTROL_CHARS_PATTERN = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g

const AGENT_TERMINAL_PATTERN =
  /\b(opencode|claude|codex|antigravity|agent|worker|copilot|cursor)\b/i

interface TerminalRow {
  id: string
  title?: string
  kind?: string
  role?: string
  isActive?: boolean
  active?: boolean
}

/** Remove sequências ANSI/OSC/escapes curtos e caracteres de controle C0/C1 perigosos. */
export function stripAnsi(text: string): string {
  return String(text ?? '')
    .replace(ANSI_OSC_PATTERN, '')
    .replace(ANSI_CSI_PATTERN, '')
    .replace(ANSI_SHORT_ESCAPE_PATTERN, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(CONTROL_CHARS_PATTERN, '')
}

function truncateLine(line: string, maxLineLength: number): string {
  if (line.length <= maxLineLength) return line
  if (maxLineLength <= 1) return '…'
  return `${line.slice(0, maxLineLength - 1)}…`
}

/** Sanitiza cada linha (ANSI/controles) e limita o tamanho por linha (padrão 400 chars). */
export function sanitizeTerminalLines(
  lines: readonly string[],
  maxLineLength: number = MAX_LINE_LENGTH
): string[] {
  const limit = Number.isFinite(maxLineLength)
    ? Math.max(1, Math.floor(maxLineLength))
    : MAX_LINE_LENGTH
  return lines.map((line) => {
    const raw = typeof line === 'string' ? line : String(line ?? '')
    const cleaned = stripAnsi(raw).replace(/\r?\n/g, ' ')
    return truncateLine(cleaned, limit)
  })
}

function errorMessage(error: unknown): string {
  if (!error) return ''
  if (typeof error === 'string') return error.trim()
  if (error instanceof Error) return error.message.trim()
  if (typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string') return message.trim()
  }
  return ''
}

function stripIdentityPrefix(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/^identity:/i, '')
}

function stripWorkspaceSelectorPrefix(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/^(?:id:|identity:)/i, '')
}

function normalizeHostId(value: string | null | undefined): string {
  return (value ?? '').trim()
}

function isRemoteHostId(value: string | null | undefined): boolean {
  const trimmed = normalizeHostId(value)
  return trimmed !== '' && trimmed.toLowerCase() !== LOCAL_HOST_ID
}

function rowMatchesHost(row: WorkspaceRow, requestedHostId: string): boolean {
  const rowHost = normalizeHostId(row.hostId)
  const requested = requestedHostId.toLowerCase()
  if (!rowHost) return requested === LOCAL_HOST_ID
  return rowHost.toLowerCase() === requested
}

function rowMatchesWorkspace(row: WorkspaceRow, workspaceId: string): boolean {
  const input = workspaceId.trim()
  if (!input) return false
  const rowId = (row.id ?? '').trim()
  if (rowId && rowId === input) return true
  const inputClean = stripWorkspaceSelectorPrefix(input)
  const rowIdClean = stripWorkspaceSelectorPrefix(rowId)
  if (inputClean && rowIdClean && inputClean === rowIdClean) return true
  const rowIdentity = stripIdentityPrefix(row.identityKey ?? row.identity?.key)
  if (!rowIdentity) return false
  const inputIdentity = stripIdentityPrefix(input)
  if (inputIdentity && rowIdentity === inputIdentity) return true
  return Boolean(inputClean && inputClean === rowIdentity)
}

async function listWorkspacesSafe(host: OpenHost): Promise<WorkspaceRow[]> {
  try {
    const raw = await host.call('workspace.list', { includeStatus: false })
    if (Array.isArray(raw)) return raw as WorkspaceRow[]
    if (raw && typeof raw === 'object') {
      const rows = (raw as { workspaces?: unknown }).workspaces
      if (Array.isArray(rows)) return rows as WorkspaceRow[]
    }
    return []
  } catch {
    return []
  }
}

function normalizeTerminalRows(raw: unknown): TerminalRow[] {
  const values = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { terminals?: unknown }).terminals)
      ? ((raw as { terminals: unknown[] }).terminals)
      : []
  const rows: TerminalRow[] = []
  for (const value of values) {
    if (!value || typeof value !== 'object') continue
    const row = value as Record<string, unknown>
    const id =
      typeof row.id === 'string'
        ? row.id.trim()
        : typeof row.terminalId === 'string'
          ? row.terminalId.trim()
          : ''
    if (!id) continue
    rows.push({
      id,
      ...(typeof row.title === 'string' ? { title: row.title } : {}),
      ...(typeof row.kind === 'string' ? { kind: row.kind } : {}),
      ...(typeof row.role === 'string' ? { role: row.role } : {}),
      ...(row.isActive === true ? { isActive: true } : {}),
      ...(row.active === true ? { active: true } : {})
    })
  }
  return rows
}

function terminalRelevanceScore(row: TerminalRow): number {
  const descriptor = [row.title, row.kind, row.role].filter(Boolean).join(' ')
  const agentMatch = AGENT_TERMINAL_PATTERN.test(descriptor)
  const active = row.isActive === true || row.active === true
  return (agentMatch ? 2 : 0) + (active ? 1 : 0)
}

function pickTerminal(rows: TerminalRow[]): TerminalRow {
  let best = rows[0]
  let bestScore = -1
  for (const row of rows) {
    const score = terminalRelevanceScore(row)
    if (score >= bestScore) {
      best = row
      bestScore = score
    }
  }
  return best
}

function clampMaxLines(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_MAX_LINES
  return Math.min(MAX_MAX_LINES, Math.max(MIN_MAX_LINES, Math.trunc(value)))
}

function clampLines(
  values: unknown[],
  maxLines: number,
  truncated: boolean
): { lines: string[]; truncated: boolean } {
  const lines = values.map((line) => (typeof line === 'string' ? line : String(line ?? '')))
  if (lines.length > maxLines) {
    return { lines: lines.slice(-maxLines), truncated: true }
  }
  return { lines, truncated }
}

function splitTextLines(
  text: string,
  maxLines: number,
  truncated: boolean
): { lines: string[]; truncated: boolean } {
  if (text === '') return { lines: [], truncated }
  const allLines = text.split(/\r\n|\r|\n/)
  if (allLines.length > maxLines) {
    return { lines: allLines.slice(-maxLines), truncated: true }
  }
  return { lines: allLines, truncated }
}

function extractReadLines(
  raw: unknown,
  maxLines: number
): { lines: string[]; truncated: boolean } {
  if (typeof raw === 'string') return splitTextLines(raw, maxLines, false)
  if (Array.isArray(raw)) return clampLines(raw, maxLines, false)
  if (!raw || typeof raw !== 'object') return { lines: [], truncated: false }
  const obj = raw as {
    lines?: unknown
    text?: unknown
    content?: unknown
    output?: unknown
    truncated?: unknown
  }
  const initialTruncated = obj.truncated === true
  if (Array.isArray(obj.lines)) return clampLines(obj.lines, maxLines, initialTruncated)
  const textCandidate =
    typeof obj.text === 'string'
      ? obj.text
      : typeof obj.content === 'string'
        ? obj.content
        : typeof obj.output === 'string'
          ? obj.output
          : null
  if (textCandidate !== null) {
    return splitTextLines(textCandidate, maxLines, initialTruncated)
  }
  return { lines: [], truncated: initialTruncated }
}

/**
 * Lê as últimas linhas do terminal mais relevante do workspace informado.
 * Respeita `hostId` e recusa silenciosamente ler um workspace de outro host.
 */
export async function peekWorkerTerminal(
  host: OpenHost,
  input: TerminalPeekInput,
  nowMs?: () => number
): Promise<TerminalPeekResult> {
  const capturedAtMs = (nowMs ?? Date.now)()
  const rawWorkspaceId = (input.workspaceId ?? '').trim()
  if (!rawWorkspaceId) {
    return { ok: false, lines: [], capturedAtMs, error: 'Workspace não informado.' }
  }
  if (!host.has('terminal.list') || !host.has('terminal.read')) {
    return {
      ok: false,
      lines: [],
      capturedAtMs,
      capabilityDenied: true,
      error: 'Leitura de terminal indisponível neste Orca.'
    }
  }

  try {
    const requestedHostId = normalizeHostId(input.hostId)
    const remoteHost = isRemoteHostId(requestedHostId)
    let resolvedWorkspaceId = rawWorkspaceId

    if (host.has('workspace.list')) {
      const workspaceRows = await listWorkspacesSafe(host)
      const candidates = workspaceRows.filter((row) => rowMatchesWorkspace(row, rawWorkspaceId))
      if (candidates.length > 0) {
        const hostFiltered = requestedHostId
          ? candidates.filter((row) => rowMatchesHost(row, requestedHostId))
          : candidates
        if (hostFiltered.length === 0) {
          return {
            ok: false,
            lines: [],
            capturedAtMs,
            error: 'Workspace não encontrado no host informado.'
          }
        }
        const rowId = (hostFiltered[0].id ?? '').trim()
        if (rowId) resolvedWorkspaceId = rowId
      } else if (remoteHost) {
        return {
          ok: false,
          lines: [],
          capturedAtMs,
          error: 'Workspace não encontrado no host informado.'
        }
      }
    } else if (remoteHost) {
      return {
        ok: false,
        lines: [],
        capturedAtMs,
        error: 'Não foi possível confirmar o host do workspace informado.'
      }
    }

    const rawTerminals = await host.call('terminal.list', { workspaceId: resolvedWorkspaceId })
    const terminals = normalizeTerminalRows(rawTerminals)
    if (terminals.length === 0) {
      return {
        ok: false,
        lines: [],
        capturedAtMs,
        error: 'Nenhum terminal aberto neste workspace.'
      }
    }

    const terminal = pickTerminal(terminals)
    const maxLines = clampMaxLines(input.maxLines)
    const rawRead = await host.call('terminal.read', { terminalId: terminal.id, maxLines })
    const parsed = extractReadLines(rawRead, maxLines)
    const lines = sanitizeTerminalLines(parsed.lines, MAX_LINE_LENGTH)
    const title = (terminal.title ?? '').trim()

    return {
      ok: true,
      terminalId: terminal.id,
      ...(title ? { terminalTitle: title } : {}),
      lines,
      truncated: Boolean(parsed.truncated),
      capturedAtMs
    }
  } catch (error) {
    if (isTerminalCapabilityError(error)) {
      return {
        ok: false,
        lines: [],
        capturedAtMs,
        capabilityDenied: true,
        error: 'Leitura de terminal indisponível neste Orca.'
      }
    }
    return {
      ok: false,
      lines: [],
      capturedAtMs,
      error: errorMessage(error) || 'Não foi possível ler o terminal.'
    }
  }
}

/** Foca um terminal no Orca pela Host API, com fallback amigável quando indisponível. */
export async function focusWorkerTerminal(
  host: OpenHost,
  input: TerminalFocusInput
): Promise<TerminalFocusResult> {
  const terminalId = (input.terminalId ?? '').trim()
  if (!terminalId) {
    return { ok: false, focused: false, error: 'Terminal não informado.' }
  }
  if (!host.has('terminal.focus')) {
    return { ok: false, focused: false, error: 'Foco de terminal indisponível neste Orca.' }
  }
  try {
    const response = (await host.call('terminal.focus', { terminalId })) as {
      focused?: unknown
    } | null
    const focused = Boolean(response?.focused)
    return focused
      ? { ok: true, focused: true }
      : { ok: false, focused: false, error: 'Não foi possível focar o terminal.' }
  } catch (error) {
    return {
      ok: false,
      focused: false,
      error: errorMessage(error) || 'Não foi possível focar o terminal.'
    }
  }
}
