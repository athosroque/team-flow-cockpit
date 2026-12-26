import { sanitizeHostFilter } from '../data/bot-view'
import { buildSanitizedDiagnosticsJson } from '../data/diagnostics-export'
import { openErrorFeedback, openFailureFeedback, workspaceEndedExecutionNotice } from '../data/open-feedback'
import { isTerminalCapabilityError } from '../data/terminal-peek-view'
import { formatBrasiliaClock } from '../data/view-helpers'
import { type MemoryDiagnosticsResult, type MemoryDiagnosticsSide, type TelemetrySnapshot } from '../types'
import { render } from './render'
import { esc, isSnapshotPayload, panelStrings } from './shared'
import { panelState } from './state'

export async function activatePairedServer(selector: string, name: string): Promise<void> {
  if (!selector || panelState.activatingPairedServer) return
  const str = panelStrings(panelState.snapshot)
  panelState.activatingPairedServer = selector
  render()
  try {
    const result = await orca.plugin.request('settings:activate-paired-server', { selector })
    if (!result.ok) {
      showToast(str.emptyPairedFailed(result.error ?? 'error'))
      return
    }
    showToast(str.emptyPairedActivated(name || selector))
    await manualRefresh()
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    showToast(str.emptyPairedFailed(msg))
  } finally {
    panelState.activatingPairedServer = null
    render()
  }
}

export function hideToast(): void {
  if (panelState.toastTimer) clearTimeout(panelState.toastTimer)
  panelState.toastTimer = null
  if (panelState.toastEl) {
    panelState.toastEl.remove()
    panelState.toastEl = null
  }
}

export function showToast(message: string, fallbackCommand?: string): void {
  hideToast()
  const el = document.createElement('div')
  el.className = 'action-toast'
  const copy = fallbackCommand
    ? `<button class="mini-btn" data-copy-command="${esc(fallbackCommand)}">Copiar comando</button>`
    : ''
  const code = fallbackCommand ? `<code>${esc(fallbackCommand)}</code>` : ''
  el.innerHTML = `<div>${esc(message)}</div>${code}<div class="toast-actions">${copy}<button class="mini-btn" data-dismiss-toast="1">Fechar</button></div>`
  el.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>(
      '[data-copy-command],[data-dismiss-toast]'
    )
    if (!button) return
    if (button.dataset.copyCommand) void copyCommand(button.dataset.copyCommand)
    else hideToast()
  })
  document.body.appendChild(el)
  panelState.toastEl = el
  panelState.toastTimer = setTimeout(hideToast, 12000)
}

/** Feedback transitório no próprio botão, sem popover sobreposto. */
export function setControlOpening(control: HTMLElement, opening: boolean): void {
  if (opening) {
    if (control.dataset.opening === '1') return
    control.dataset.opening = '1'
    control.dataset.idleLabel = control.textContent ?? ''
    if (control.firstElementChild) control.dataset.idleHtml = control.innerHTML
    control.setAttribute('aria-busy', 'true')
    control.classList.add('is-opening')
    if ('disabled' in control) (control as HTMLButtonElement).disabled = true
    control.textContent = 'Abrindo…'
    return
  }
  if (control.dataset.opening !== '1') return
  control.dataset.opening = ''
  control.removeAttribute('aria-busy')
  control.classList.remove('is-opening')
  if ('disabled' in control) (control as HTMLButtonElement).disabled = false
  if (control.dataset.idleHtml !== undefined) {
    control.innerHTML = control.dataset.idleHtml
    delete control.dataset.idleHtml
    return
  }
  if (control.dataset.idleLabel !== undefined) control.textContent = control.dataset.idleLabel
}

export async function runOpenBot(target: HTMLElement): Promise<void> {
  const botId = target.dataset.openBot ?? ''
  if (!botId || target.dataset.opening === '1') return
  setControlOpening(target, true)
  try {
    const result = await orca.plugin.request('action:open-bot', {
      botId,
      botName: target.dataset.botName ?? '',
      folder: target.dataset.botFolder ?? null,
      chatId: target.dataset.chatId ?? null,
      hostId: target.dataset.hostId ?? null
    })
    if (!result.ok) {
      const feedback = openFailureFeedback('bot', result)
      showToast(feedback.message, feedback.command)
    }
  } catch (error) {
    showToast(openErrorFeedback('bot', error).message)
  } finally {
    setControlOpening(target, false)
  }
}

export async function runOpenWorkspace(target: HTMLElement): Promise<void> {
  const workspaceId = target.dataset.openWorkspace ?? target.dataset.openWorkerWorkspace ?? ''
  if (!workspaceId) {
    showToast('Este item não tem workspace vinculado para abrir.')
    return
  }
  if (target.dataset.opening === '1') return
  setControlOpening(target, true)
  try {
    const result = await orca.plugin.request('action:open-workspace', {
      workspaceId,
      identityKey: target.dataset.workspaceIdentity || null,
      branch: target.dataset.workspaceBranch || null,
      hostId: target.dataset.workspaceHost || null,
      sessionId: target.dataset.agentSessionId || null
    })
    if (!result.ok) {
      const feedback = openFailureFeedback('workspace', result)
      showToast(feedback.message, feedback.command)
    } else {
      const dispatchId = target.dataset.openDispatch ?? ''
      if (target.dataset.openExecState === 'ended' && dispatchId) {
        showToast(workspaceEndedExecutionNotice(dispatchId))
      }
    }
  } catch (error) {
    showToast(openErrorFeedback('workspace', error).message)
  } finally {
    setControlOpening(target, false)
  }
}

export async function loadTerminalPeek(
  workspaceIdRaw: string,
  hostIdRaw?: string | null
): Promise<void> {
  const workspaceId = (workspaceIdRaw ?? '').trim()
  if (!workspaceId) return
  const reqSeq = (panelState.terminalPeekReqSeq.get(workspaceId) ?? 0) + 1
  panelState.terminalPeekReqSeq.set(workspaceId, reqSeq)
  const existing = panelState.openTerminalPeeks.get(workspaceId)
  const hostId = (hostIdRaw ?? existing?.hostId ?? '').trim()
  panelState.openTerminalPeeks.set(workspaceId, {
    workspaceId,
    hostId: hostId || null,
    loading: true,
    result: existing?.result ?? null
  })
  render()
  try {
    const result = await orca.plugin.request('action:terminal-peek', { workspaceId, hostId: hostId || null })
    if (panelState.terminalPeekReqSeq.get(workspaceId) !== reqSeq || !panelState.openTerminalPeeks.has(workspaceId)) return
    panelState.openTerminalPeeks.set(workspaceId, {
      workspaceId,
      hostId: hostId || null,
      loading: false,
      result
    })
  } catch (error) {
    if (panelState.terminalPeekReqSeq.get(workspaceId) !== reqSeq || !panelState.openTerminalPeeks.has(workspaceId)) return
    const message = error instanceof Error ? error.message : String(error)
    const capabilityDenied = isTerminalCapabilityError(error)
    panelState.openTerminalPeeks.set(workspaceId, {
      workspaceId,
      hostId: hostId || null,
      loading: false,
      result: {
        ok: false,
        lines: [],
        capturedAtMs: Date.now(),
        ...(capabilityDenied
          ? { capabilityDenied: true, error: 'Leitura de terminal indisponível neste Orca.' }
          : { error: message })
      }
    })
  }
  render()
}

export async function focusTerminal(
  terminalId: string,
  workspaceId: string,
  hostId: string | null
): Promise<void> {
  if (!terminalId) return
  const str = panelStrings(panelState.snapshot)
  try {
    const res = await orca.plugin.request('action:terminal-focus', { terminalId, workspaceId, hostId })
    if (!res.ok) {
      showToast(str.terminalFocusFailed(res.error ?? 'erro'))
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    showToast(str.terminalFocusFailed(message))
  }
}

export async function loadDoneHistory(force = false): Promise<void> {
  if (!panelState.snapshot) return
  const requestedWindow = panelState.doneHistoryWindow
  if (!force && panelState.doneHistoryLoadedWindow === requestedWindow && !panelState.doneHistoryError) {
    render()
    return
  }
  panelState.doneHistorySeq += 1
  const seq = panelState.doneHistorySeq
  panelState.doneHistoryLoading = true
  panelState.doneHistoryError = null
  if (panelState.doneHistoryLoadedWindow !== requestedWindow) {
    panelState.doneHistoryItems = []
    panelState.doneHistoryTruncated = false
  }
  render()
  try {
    const result = await orca.plugin.request('action:items-history', {
      window: requestedWindow,
      force
    })
    if (seq !== panelState.doneHistorySeq) return
    panelState.doneHistoryLoading = false
    if (!result || result.ok === false) {
      panelState.doneHistoryError = result?.error ?? 'erro ao carregar finalizados'
      render()
      return
    }
    panelState.doneHistoryItems = Array.isArray(result.items) ? result.items : []
    panelState.doneHistoryTruncated = result.truncated === true
    panelState.doneHistoryLoadedWindow = requestedWindow
    render()
  } catch (error) {
    if (seq !== panelState.doneHistorySeq) return
    panelState.doneHistoryLoading = false
    panelState.doneHistoryError = error instanceof Error ? error.message : String(error)
    render()
  }
}

export async function snoozeAlerts(minutes: number): Promise<void> {
  try {
    const result = await orca.plugin.request('action:alerts-snooze', { minutes })
    if (panelState.snapshot?.alertsState) {
      panelState.snapshot.alertsState.snoozedUntilMs = result?.snoozedUntilMs ?? null
    }
    render()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    showToast(`Falha ao atualizar alertas: ${message}`)
  }
}

export function closeTerminalPeek(workspaceId: string): void {
  const id = (workspaceId ?? '').trim()
  if (!id) return
  panelState.terminalPeekReqSeq.set(id, (panelState.terminalPeekReqSeq.get(id) ?? 0) + 1)
  panelState.openTerminalPeeks.delete(id)
  render()
}

export async function saveExportFile(
  filename: string,
  mimeType: string,
  data: string
): Promise<'saved' | 'cancelled' | 'unavailable' | 'failed'> {
  try {
    if (typeof orca === 'undefined' || typeof orca.files?.saveAs !== 'function') {
      return 'unavailable'
    }
    const result = await orca.files?.saveAs({
      suggestedName: filename,
      mimeType,
      data
    })
    if (!result) return 'unavailable'
    return result.status === 'saved' ? 'saved' : 'cancelled'
  } catch {
    return 'failed'
  }
}

export async function exportDiagnosticsJson(): Promise<void> {
  const snap = panelState.snapshot
  if (!snap) return
  const str = panelStrings(snap)
  const data = buildSanitizedDiagnosticsJson(snap, panelState.sysMeasureResult)
  const outcome = await saveExportFile(
    'team-flow-diagnostics.json',
    'application/json',
    data
  )
  if (outcome === 'saved') showToast(str.diagExported)
  else if (outcome === 'cancelled') showToast(str.exportCancelled)
  else if (outcome === 'unavailable') showToast(str.exportUnavailable)
  else showToast(str.exportFailed)
}

export async function resetBridgeCache(): Promise<void> {
  const str = panelStrings(panelState.snapshot)
  try {
    const next = await orca.plugin.request('bridge:reset-cache')
    if (isSnapshotPayload(next)) {
      applyIncomingSnapshot(next)
    }
    panelState.diagPopoverOpen = false
    render()
    showToast(str.bridgeCacheReset)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    showToast(str.bridgeCacheResetFailed(message))
  }
}

/** Fallback síncrono de cópia: `<textarea>` fora da tela + `execCommand('copy')`. */
export function legacyCopy(command: string): boolean {
  try {
    const textarea = document.createElement('textarea')
    textarea.value = command
    textarea.setAttribute('readonly', 'readonly')
    textarea.style.position = 'fixed'
    textarea.style.top = '0'
    textarea.style.left = '-9999px'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    const selection = document.getSelection()
    const previous = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
    textarea.select()
    textarea.setSelectionRange(0, command.length)
    const ok = document.execCommand('copy')
    textarea.remove()
    if (previous && selection) {
      selection.removeAllRanges()
      selection.addRange(previous)
    }
    return ok
  } catch {
    return false
  }
}

/** Copia com `navigator.clipboard` e cai no fallback do iframe (sandbox bloqueia a API). */
export async function copyCommand(command: string): Promise<void> {
  if (!command) return
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(command)
      showToast('Comando copiado.')
      return
    }
  } catch {
    // Sandbox do iframe pode rejeitar a Clipboard API; tenta o fallback abaixo.
  }
  if (legacyCopy(command)) {
    showToast('Comando copiado.')
    return
  }
  showToast('Não foi possível copiar; selecione o comando abaixo.', command)
}

/** Só abre links externos http(s); outros esquemas são bloqueados com aviso. */
export async function copyTechnicalIdText(value: string): Promise<boolean> {
  if (!value) return false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // Sandbox do iframe pode rejeitar a Clipboard API; tenta o fallback abaixo.
  }
  return legacyCopy(value)
}

/** Copia o ID tecnico (`ctx_...`) real sem trocar chaves internas; feedback breve no proprio botao. */
export async function copyTechnicalId(control: HTMLElement, dispatchId: string): Promise<void> {
  if (!dispatchId) return
  const copied = await copyTechnicalIdText(dispatchId)
  if (!copied) {
    showToast('Não foi possível copiar o ID técnico.', dispatchId)
    return
  }
  if (control.dataset.copyBusy === '1') return
  control.dataset.copyBusy = '1'
  const idleLabel = control.textContent ?? '⧉'
  control.textContent = '✓'
  control.classList.add('is-copied')
  setTimeout(() => {
    if (control.textContent === '✓') control.textContent = idleLabel
    control.classList.remove('is-copied')
    control.dataset.copyBusy = ''
  }, 1100)
}

export function openExternalUrl(url: string | null | undefined): void {
  const target = (url ?? '').trim()
  if (!/^https?:\/\//i.test(target)) {
    showToast('Link externo bloqueado: apenas endereços http(s) são permitidos.')
    return
  }
  void orca.host.call('shell.openExternal', { url: target }).catch(() => undefined)
}

export function handleImageError(event: Event): void {
  const img = event.target
  if (img instanceof HTMLImageElement) {
    const parent = img.parentElement
    if (parent && parent.dataset.fallback) {
      parent.textContent = parent.dataset.fallback
    } else {
      img.remove()
    }
  }
}

export function emptyMemorySide(ok: boolean, error?: string): MemoryDiagnosticsSide {
  return {
    ok,
    ...(error ? { error } : {}),
    appMemoryBytes: null,
    appPrivateMemoryBytes: null,
    appCpu: null,
    totalMemoryBytes: null,
    totalPrivateMemoryBytes: null,
    totalCpu: null,
    host: null,
    worktreesCount: null,
    collectedAtMs: null,
    collectedAtBrt: null
  }
}

export function fallbackMeasureResult(error: unknown): MemoryDiagnosticsResult {
  const atMs = Date.now()
  const message = error instanceof Error ? error.message : String(error)
  const reason = `Falha ao medir: ${message.replace(/\s+/g, ' ').trim().slice(0, 70)}`
  return {
    measuredAtMs: atMs,
    measuredAtBrt: formatBrasiliaClock(atMs),
    local: emptyMemorySide(false, reason),
    remote: emptyMemorySide(false, 'Ambiente remoto indisponível'),
    remoteEnvironment: ''
  }
}

export async function measureMemory(): Promise<void> {
  if (panelState.sysMeasuring) return
  panelState.sysMeasuring = true
  render()
  try {
    panelState.sysMeasureResult = await orca.plugin.request('action:diagnostics-memory')
  } catch (error) {
    panelState.sysMeasureResult = fallbackMeasureResult(error)
  } finally {
    panelState.sysMeasuring = false
    render()
  }
}

export function applyIncomingSnapshot(next: TelemetrySnapshot): boolean {
  if (panelState.snapshot && next.revision < panelState.snapshot.revision) return false
  panelState.snapshot = next
  panelState.hostFilter = sanitizeHostFilter(panelState.hostFilter, next.bots)
  return true
}

export async function manualRefresh(): Promise<void> {
  if (panelState.refreshing) return
  panelState.refreshing = true
  render()
  try {
    const next = await orca.plugin.request('snapshot:refresh', { force: true })
    if (!isSnapshotPayload(next)) throw new Error('resposta inválida do worker')
    if (panelState.draggingBotId !== null) {
      if (!panelState.pendingSnapshot || next.revision >= panelState.pendingSnapshot.revision) panelState.pendingSnapshot = next
    } else {
      applyIncomingSnapshot(next)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    showToast(`Falha ao atualizar o snapshot: ${message}`)
  } finally {
    panelState.refreshing = false
    if (panelState.draggingBotId === null) render()
  }
}
