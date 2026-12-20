// Renderização browser-safe do Peek de Terminal ao Vivo: decide quando oferecer o peek
// e monta o HTML escapado contra XSS. Sem builtins Node e sem importar o módulo worker.
import type { TerminalPeekResult, WorkerExecution } from '../types'
import type { PanelLocale } from './i18n'
import { formatBrasiliaClock, isStaleOutput } from './view-helpers'

const DEFAULT_STALE_THRESHOLD_MS = 180_000
const STRUCTURED_WORKER_HANDLE_RE = /^structworker[_:-]/i

export function isStructuredWorkerHandle(value: string | null | undefined): boolean {
  return STRUCTURED_WORKER_HANDLE_RE.test((value ?? '').trim())
}

/** Detecta a recusa de capability do host (`plugin does not have the "terminal:read" capability`). */
export function isTerminalCapabilityError(error: unknown): boolean {
  if (!error) return false
  if (typeof error === 'object') {
    const record = error as { code?: unknown; message?: unknown }
    const code = typeof record.code === 'string' ? record.code.trim().toLowerCase() : ''
    const message = typeof record.message === 'string' ? record.message : ''
    if (code === 'capability_denied' && /terminal/i.test(message)) return true
    if (/\bterminal:read\b/i.test(message)) return true
    if (/does not have the ["']?terminal:read/i.test(message)) return true
    return false
  }
  const text = String(error)
  if (/\bterminal:read\b/i.test(text)) return true
  return /does not have the ["']?terminal:read/i.test(text)
}

export function shouldOfferTerminalPeek(
  worker: Pick<
    WorkerExecution,
    'workspaceId' | 'state' | 'permissionBlocked' | 'lastOutputAtMs' | 'kind' | 'handle' | 'terminal'
  > & {
    structuredHostOwned?: boolean
  },
  nowMs?: number,
  staleThresholdMs?: number
): boolean {
  if (!worker.workspaceId?.trim()) return false
  // Sessões estruturadas/chats de handoff e workers `structworker_*` não têm PTY legível:
  // nunca oferecer um botão que só levaria a erro de terminal.
  if (worker.kind === 'session') return false
  if (worker.structuredHostOwned === true) return false
  if (isStructuredWorkerHandle(worker.handle)) return false
  if (isStructuredWorkerHandle(worker.terminal)) return false
  if (
    worker.state === 'working' ||
    worker.state === 'waiting' ||
    worker.permissionBlocked === true
  ) {
    return true
  }
  return isStaleOutput(worker, nowMs ?? Date.now(), staleThresholdMs ?? DEFAULT_STALE_THRESHOLD_MS)
}

export interface TerminalPeekViewState {
  workspaceId: string
  hostId?: string | null
  loading?: boolean
  result?: TerminalPeekResult | null
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

interface PeekStrings {
  fallbackTitle: string
  focus: string
  refresh: string
  close: string
  loading: string
  empty: string
  truncated: string
  errorFallback: string
  capabilityUnavailable: string
}

function peekStrings(locale: PanelLocale): PeekStrings {
  if (locale === 'en') {
    return {
      fallbackTitle: 'Terminal',
      focus: 'Focus Terminal ↗',
      refresh: 'Refresh',
      close: 'Close',
      loading: 'Loading terminal output…',
      empty: 'No recent terminal output.',
      truncated: 'Output truncated — showing the latest lines.',
      errorFallback: 'Could not read the terminal.',
      capabilityUnavailable: 'Terminal preview is unavailable in this Orca (terminal:read permission not granted).'
    }
  }
  return {
    fallbackTitle: 'Terminal',
    focus: 'Focar Terminal ↗',
    refresh: 'Atualizar',
    close: 'Fechar',
    loading: 'Carregando saída do terminal…',
    empty: 'Sem saída recente do terminal.',
    truncated: 'Saída truncada — exibindo as últimas linhas.',
    errorFallback: 'Não foi possível ler o terminal.',
    capabilityUnavailable: 'Leitura do terminal indisponível neste Orca (permissão terminal:read não concedida).'
  }
}

export function renderTerminalPeekHtml(
  state: TerminalPeekViewState,
  locale: PanelLocale = 'pt-BR'
): string {
  const strings = peekStrings(locale)
  const workspaceId = typeof state.workspaceId === 'string' ? state.workspaceId : ''
  const hostId = typeof state.hostId === 'string' ? state.hostId : ''
  const result = state.result ?? null
  const rawTitle = typeof result?.terminalTitle === 'string' ? result.terminalTitle.trim() : ''
  const title = rawTitle || strings.fallbackTitle
  const terminalId = typeof result?.terminalId === 'string' ? result.terminalId.trim() : ''

  const parts: string[] = []
  parts.push(`<div class="terminal-peek" data-peek-workspace="${escapeHtml(workspaceId)}">`)
  parts.push('<div class="terminal-peek-head">')
  parts.push(`<span class="terminal-peek-title">${escapeHtml(title)}</span>`)
  if (result && typeof result.capturedAtMs === 'number' && Number.isFinite(result.capturedAtMs)) {
    parts.push(
      `<span class="terminal-peek-stamp">${escapeHtml(formatBrasiliaClock(result.capturedAtMs))}</span>`
    )
  }
  parts.push('<div class="terminal-peek-actions">')
  if (terminalId) {
    parts.push(
      `<button type="button" class="mini-btn" data-focus-terminal="${escapeHtml(terminalId)}">${escapeHtml(strings.focus)}</button>`
    )
  }
  parts.push(
    `<button type="button" class="mini-btn" data-peek-terminal="${escapeHtml(workspaceId)}" data-peek-host="${escapeHtml(hostId)}">${escapeHtml(strings.refresh)}</button>`
  )
  parts.push(
    `<button type="button" class="mini-btn" data-close-peek="${escapeHtml(workspaceId)}">${escapeHtml(strings.close)}</button>`
  )
  parts.push('</div></div>')

  if (state.loading) {
    parts.push(`<div class="terminal-peek-loading">${escapeHtml(strings.loading)}</div>`)
  } else if (result && !result.ok) {
    if (result.capabilityDenied) {
      parts.push(
        `<div class="terminal-peek-note terminal-peek-unavailable">${escapeHtml(strings.capabilityUnavailable)}</div>`
      )
    } else {
      const message =
        (typeof result.error === 'string' ? result.error.trim() : '') || strings.errorFallback
      parts.push(`<div class="terminal-peek-error">${escapeHtml(message)}</div>`)
    }
  } else if (result && result.ok) {
    const lines = Array.isArray(result.lines) ? result.lines : []
    const safeLines = lines
      .map((line) => escapeHtml(typeof line === 'string' ? line : String(line ?? '')))
      .join('\n')
    parts.push(`<pre class="terminal-peek-out">${safeLines}</pre>`)
    if (lines.length === 0) {
      parts.push(`<div class="terminal-peek-note">${escapeHtml(strings.empty)}</div>`)
    }
    if (result.truncated) {
      parts.push(`<div class="terminal-peek-note">${escapeHtml(strings.truncated)}</div>`)
    }
  }

  parts.push('</div>')
  return parts.join('')
}
