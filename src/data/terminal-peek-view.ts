// Renderização browser-safe do Peek de Terminal ao Vivo: decide quando oferecer o peek
// e monta o HTML escapado contra XSS. Sem builtins Node e sem importar o módulo worker.
import type { TerminalPeekResult, WorkerExecution } from '../types'
import type { PanelLocale } from './i18n'
import { formatBrasiliaClock, isStaleOutput } from './view-helpers'

const DEFAULT_STALE_THRESHOLD_MS = 180_000

export function shouldOfferTerminalPeek(
  worker: Pick<WorkerExecution, 'workspaceId' | 'state' | 'permissionBlocked' | 'lastOutputAtMs'> & {
    structuredHostOwned?: boolean
  },
  nowMs?: number,
  staleThresholdMs?: number
): boolean {
  if (!worker.workspaceId?.trim()) return false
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
      errorFallback: 'Could not read the terminal.'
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
    errorFallback: 'Não foi possível ler o terminal.'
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
    const message =
      (typeof result.error === 'string' ? result.error.trim() : '') || strings.errorFallback
    parts.push(`<div class="terminal-peek-error">${escapeHtml(message)}</div>`)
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
