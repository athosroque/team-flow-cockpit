// Renderização browser-safe do relatório final do worker no Drawer: detalhes reais do
// orchestration.db/snapshot, corpo com scroll, fallback copiável e botão Worktree só
// quando a worktree existe em disco. Sem imports Node.
import type { WorkerReportDetails, WorkerReportInput } from '../types'
import { renderDescriptionHtml } from './drawer-text'
import { resolveDispatchLifecycleState } from './item-delegations'
import { splitReturnSubjectBody } from './pedido-text'
import { formatDurationPrecise } from './usage-format'
import {
  formatBrasiliaDateTime,
  prStateTone,
  workerStateLabel,
  workerStateTone
} from './view-helpers'

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function workerShowCommand(dispatchId: string): string {
  return `orca orchestration worker-show --dispatch ${dispatchId}`
}

function validTimestampMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function httpUrl(value: string | undefined): string | undefined {
  const trimmed = (value ?? '').trim()
  return /^https?:\/\//i.test(trimmed) ? trimmed : undefined
}

interface ReportStatus {
  label: string
  tone: string
  title: string
}

function reportStatus(
  details: WorkerReportDetails | null | undefined,
  input: WorkerReportInput
): ReportStatus {
  const dockState = (details?.dockState ?? '').trim()
  const workerState = (details?.workerState ?? '').trim()
  const dispatchStatus = (details?.dispatchStatus ?? '').trim()
  const fallback = (details?.statusRaw ?? input.status ?? '').trim()
  const lifecycle = resolveDispatchLifecycleState({
    ...(dockState ? { dockState } : {}),
    ...(workerState ? { workerState } : {}),
    ...(dispatchStatus ? { dispatchStatus } : {})
  })
  const state = lifecycle ?? fallback
  const label = state ? workerStateLabel(state) : '—'
  const tone = state ? workerStateTone(state) : 'idle'
  const rawParts = [
    dockState ? `dock: ${dockState}` : '',
    workerState ? `worker: ${workerState}` : '',
    dispatchStatus ? `dispatch: ${dispatchStatus}` : ''
  ].filter(Boolean)
  const title = rawParts.length > 0 ? `Estado real — ${rawParts.join(' · ')}` : 'Estado do worker'
  return { label, tone, title }
}

function reportModelText(
  details: WorkerReportDetails | null | undefined,
  input: WorkerReportInput
): string {
  const label = (details?.modelLabel ?? '').trim()
  const model = (details?.model ?? input.model ?? '').trim()
  const effort = (details?.effort ?? '').trim()
  const base = label || model || (input.modelLabel ?? '').trim()
  if (!base) return ''
  if (effort && !base.toLowerCase().includes(`#${effort.toLowerCase()}`) && !base.toLowerCase().includes(`(${effort.toLowerCase()})`)) {
    return `${base} · esforço ${effort}`
  }
  return base
}

const LIVE_REPORT_STATES = new Set(['working', 'waiting', 'active', 'running', 'ready'])

function reportLifecycleState(
  details: WorkerReportDetails | null | undefined
): string | undefined {
  const dockState = (details?.dockState ?? '').trim()
  const workerState = (details?.workerState ?? '').trim()
  const dispatchStatus = (details?.dispatchStatus ?? '').trim()
  return resolveDispatchLifecycleState({
    ...(dockState ? { dockState } : {}),
    ...(workerState ? { workerState } : {}),
    ...(dispatchStatus ? { dispatchStatus } : {})
  })
}

function isReportExecutionActive(
  details: WorkerReportDetails | null | undefined,
  input: WorkerReportInput
): boolean {
  if (typeof input.executionActive === 'boolean') return input.executionActive
  const lifecycle = (reportLifecycleState(details) ?? details?.statusRaw ?? '').trim().toLowerCase()
  return lifecycle ? LIVE_REPORT_STATES.has(lifecycle) : false
}

function worktreeButtonHtml(
  details: WorkerReportDetails | null | undefined,
  input: WorkerReportInput,
  executionActive: boolean
): string {
  if (!executionActive) return ''
  if (details?.worktreeExists !== true) return ''
  const workspaceId = (details.worktreeId ?? input.workspaceId ?? '').trim()
  if (!workspaceId) return ''
  const branch = details.branch ?? input.worktreeBranch ?? ''
  const identity = input.worktreeIdentityKey ?? ''
  const hostId = input.hostId ?? ''
  const label = details.workerLabel ?? input.workerLabel ?? 'Worker'
  const title = `Abrir worktree do ${label} no Orca${branch ? ` · branch: ${branch}` : ''}`
  return `<button type="button" class="mini-btn exec-open drawer-open-btn" data-open-workspace="${escapeHtml(workspaceId)}" data-workspace-branch="${escapeHtml(branch)}"${identity ? ` data-workspace-identity="${escapeHtml(identity)}"` : ''}${hostId ? ` data-workspace-host="${escapeHtml(hostId)}"` : ''} data-open-dispatch="${escapeHtml(details.dispatchId || input.dispatchId)}" data-open-exec-state="active" title="${escapeHtml(title)}">Worktree ↗</button>`
}

function reportBodyHtml(
  details: WorkerReportDetails | null | undefined,
  input: WorkerReportInput
): string {
  const dispatchId = (details?.dispatchId ?? input.dispatchId ?? '').trim()
  const split = splitReturnSubjectBody(details?.subject, details?.body)
  const subject = split.subject.trim()
  const body = split.body.trim()
  if (subject || body) {
    const subjectHtml = subject
      ? `<div class="worker-report-subject" title="${escapeHtml(subject)}">${escapeHtml(subject)}</div>`
      : ''
    const bodyHtml = body
      ? `<div class="worker-report-body" data-dom-key="worker-report-body:${escapeHtml(dispatchId)}">${renderDescriptionHtml(body)}</div>`
      : ''
    return `${subjectHtml}${bodyHtml}`
  }
  const command = workerShowCommand(dispatchId)
  const errorNote = details?.error
    ? `<span class="prop-note worker-report-error">${escapeHtml(details.error)}</span>`
    : ''
  return `<div class="worker-report-empty" data-dom-key="worker-report-empty:${escapeHtml(dispatchId)}">
    <strong>Relatório final não registrado</strong>
    <span>Nenhum relatório worker_done foi gravado para este dispatch no orchestration.db.</span>
    ${errorNote}
    <code title="${escapeHtml(command)}">${escapeHtml(command)}</code>
    <button type="button" class="mini-btn" data-copy-command="${escapeHtml(command)}" title="Copiar ${escapeHtml(command)}">⧉ Copiar comando</button>
  </div>`
}

export function renderWorkerReportHtml(
  details: WorkerReportDetails | null | undefined,
  input: WorkerReportInput,
  options: { loading?: boolean } = {}
): string {
  const dispatchId = (details?.dispatchId ?? input.dispatchId ?? '').trim()
  const workerLabel = details?.workerLabel ?? input.workerLabel ?? 'Worker #1'
  const executionActive = isReportExecutionActive(details, input)
  const status = reportStatus(details, input)
  const modelText = reportModelText(details, input)
  const startedAtMs =
    validTimestampMs(details?.startedAtMs) ? details.startedAtMs : validTimestampMs(input.startedAtMs) ? input.startedAtMs : undefined
  const completedAtMs =
    validTimestampMs(details?.completedAtMs)
      ? details.completedAtMs
      : validTimestampMs(input.completedAtMs)
        ? input.completedAtMs
        : undefined
  const durationMs =
    typeof details?.durationMs === 'number' &&
    Number.isFinite(details.durationMs) &&
    details.durationMs >= 0
      ? details.durationMs
      : startedAtMs !== undefined && completedAtMs !== undefined && completedAtMs >= startedAtMs
        ? completedAtMs - startedAtMs
        : undefined
  const startText = formatBrasiliaDateTime(startedAtMs)
  const endText = formatBrasiliaDateTime(completedAtMs)
  const durationText = durationMs !== undefined ? formatDurationPrecise(durationMs) : '—'
  const branch = (details?.branch ?? input.worktreeBranch ?? '').trim()
  const worktreeLabel = (
    input.workspaceLabel ??
    details?.worktreeId ??
    details?.worktreePath ??
    input.workspaceId ??
    ''
  ).trim()
  const prUrl = httpUrl(details?.prUrl) ?? httpUrl(input.prUrl)
  const prLabel = (details?.prLabel ?? input.prLabel ?? 'PR').trim() || 'PR'
  const itemNumber = details?.itemNumber ?? input.itemNumber
  const worktreeNote =
    details?.worktreeExists === false
      ? '<span class="worker-report-meta-item worker-report-wt-gone" title="A worktree não existe mais no disco local">worktree removida do disco</span>'
      : ''
  const worktreeMeta =
    worktreeLabel || branch
      ? `<span class="worker-report-meta-item" title="${escapeHtml([worktreeLabel, branch ? `branch: ${branch}` : ''].filter(Boolean).join(' · '))}">🌿 ${escapeHtml(worktreeLabel || branch)}${branch ? ` · branch ${escapeHtml(branch)}` : ''}</span>`
      : ''
  const prMeta = prUrl
    ? `<a class="pr-pill ${prStateTone(undefined)}" data-open-external="${escapeHtml(prUrl)}" title="${escapeHtml(prUrl)}">${escapeHtml(prLabel)} ↗</a>`
    : prLabel && (details?.prLabel || input.prLabel)
      ? `<span class="pr-pill neutral" title="${escapeHtml(prLabel)}">${escapeHtml(prLabel)}</span>`
      : ''
  const metaParts = [
    `<span class="pill exec-state st-${escapeHtml(status.tone)}" title="${escapeHtml(status.title)}">${escapeHtml(status.label)}</span>`,
    modelText
      ? `<span class="worker-report-meta-item" title="${escapeHtml(`Modelo real: ${modelText}`)}">${escapeHtml(modelText)}</span>`
      : '',
    `<span class="worker-report-meta-item" title="Início → fim em BRT (America/Sao_Paulo)">${escapeHtml(startText)} → ${escapeHtml(endText)}</span>`,
    `<span class="worker-report-meta-item" title="Duração real do worker">duração ${escapeHtml(durationText)}</span>`,
    worktreeMeta,
    worktreeNote,
    prMeta
  ].filter(Boolean)
  const itemMeta =
    itemNumber !== undefined && Number.isFinite(itemNumber)
      ? `<span class="worker-report-meta-item" title="${escapeHtml(details?.itemTitle ?? input.itemTitle ?? '')}">Item #${escapeHtml(itemNumber)}</span>`
      : ''
  const titleMeta = (details?.title ?? input.title ?? '').trim()
    ? `<div class="worker-report-title prop-note" title="${escapeHtml(details?.title ?? input.title ?? '')}">${escapeHtml(details?.title ?? input.title ?? '')}</div>`
    : ''
  const body =
    options.loading && !details
      ? '<div class="worker-report-loading">Carregando relatório do worker…</div>'
      : reportBodyHtml(details, input)
  const copyIdTitle = `Copiar ID técnico: ${dispatchId}`
  return `<div class="block worker-report-block" data-dom-key="worker-report:${escapeHtml(dispatchId)}" data-worker-report="${escapeHtml(dispatchId)}" role="region" aria-label="Relatório final do ${escapeHtml(workerLabel)}">
    <div class="worker-report-head">
      <span class="k">Relatório final · ${escapeHtml(workerLabel)}</span>
      <div class="worker-report-actions">
        ${worktreeButtonHtml(details, input, executionActive)}
        <button type="button" class="mini-btn" data-close-worker-report="1" title="Fechar relatório do worker">Fechar ✕</button>
      </div>
    </div>
    <div class="worker-report-ident">
      <code>${escapeHtml(dispatchId)}</code>
      <button type="button" class="exec-copy-id" data-copy-dispatch-id="${escapeHtml(dispatchId)}" title="${escapeHtml(copyIdTitle)}" aria-label="${escapeHtml(copyIdTitle)}">⧉</button>
      ${itemMeta}
    </div>
    ${titleMeta}
    <div class="worker-report-meta">${metaParts.join('')}</div>
    ${body}
  </div>`
}
