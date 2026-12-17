import type {
  BotNode,
  DegradationSourceInfo,
  MemoryDiagnosticsResult,
  TaskFlowItem,
  TelemetrySnapshot
} from '../types'
import type { PanelLocale } from './i18n'
import {
  engineLabel,
  formatBrasiliaClock,
  formatBrasiliaDateTime,
  prLabelForItem,
  stageLongLabel,
  taskStatusLabel,
  translatePrChecks
} from './view-helpers'

const SECRET_PATTERNS: readonly RegExp[] = [
  /ghp_[A-Za-z0-9_]+/g,
  /github_pat_[A-Za-z0-9_]+/g,
  /xox[baprs]-[A-Za-z0-9-]+/g,
  /(?<![A-Za-z0-9_])sk-[A-Za-z0-9_-]{16,}/g,
  /Bearer\s+[A-Za-z0-9._-]+/g
]

function redactSecrets(input: string): string {
  let output = input
  for (const pattern of SECRET_PATTERNS) output = output.replace(pattern, '[redacted]')
  return output
}

function cleanText(value: unknown): string {
  return redactSecrets(String(value ?? '')).trim()
}

function cleanSummary(value: unknown, max = 160): string {
  const text = redactSecrets(String(value ?? ''))
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return ''
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`
}

function escapeBackticks(value: string): string {
  return value.replace(/`/g, "'")
}

type TimelineNode = NonNullable<TaskFlowItem['timelineNodes']>[number]

function isFailureNode(node: TimelineNode): boolean {
  if (node.kind === 'failure-branch' || node.tone === 'failure') return true
  const badge = String(node.badge ?? '').toLowerCase()
  return /falh|failed|error|erro|bloque|blocked/.test(badge)
}

function renderExecutionNode(node: TimelineNode, en: boolean, fallbackDispatchId?: string): string {
  const dispatchId = cleanText(node.dispatchId || fallbackDispatchId || '')
  const badge = cleanText(node.badge)
  const title = cleanSummary(node.title, 140)
  const stampText = formatBrasiliaDateTime(node.timestampMs)
  const stamp = stampText && stampText !== '—' ? stampText : ''
  const headerParts = [
    dispatchId ? `\`${escapeBackticks(dispatchId)}\`` : '',
    badge,
    title,
    stamp ? `(${stamp})` : ''
  ].filter(Boolean)
  if (isFailureNode(node)) {
    const summary =
      cleanSummary(node.reasonSummary) ||
      cleanSummary(node.subtitle) ||
      cleanSummary(node.title) ||
      cleanSummary(node.reasonRaw) ||
      (en ? 'Failure without details' : 'Falha sem detalhes')
    const label = en ? 'Failure' : 'Falha'
    const detailLabel = en ? 'Summary' : 'Resumo'
    return `- **${label}:** ${headerParts.join(' · ') || label}\n  - **${detailLabel}:** ${summary}`
  }
  return `- ${headerParts.join(' · ') || (en ? 'Execution' : 'Execução')}`
}

export function buildItemDossierMarkdown(
  item: TaskFlowItem,
  ownerBot: BotNode | undefined,
  snapshot: TelemetrySnapshot,
  locale: PanelLocale = 'pt-BR'
): string {
  const en = locale === 'en'
  const t = (pt: string, english: string): string => (en ? english : pt)
  const lines: string[] = []
  const number = Number.isFinite(item.number) ? String(item.number) : '—'
  const title = cleanText(item.title) || t('Sem título', 'Untitled')
  lines.push(`# #${number} — ${title}`)

  lines.push('')
  lines.push(`## ${t('Metadados', 'Metadata')}`)
  const ownerName = cleanText(ownerBot?.name || item.ownerBotName) || '—'
  const engineText = ownerBot ? cleanText(engineLabel(ownerBot.rawAgent || ownerBot.agent)) : ''
  const modelText = cleanText(ownerBot?.modelLabel)
  const progress = Number.isFinite(item.progressPct) ? `${item.progressPct}%` : '—'
  lines.push(`- **${t('Status', 'Status')}:** ${cleanText(taskStatusLabel(item.status)) || '—'}`)
  lines.push(
    `- **${t('Estágio', 'Stage')}:** ${cleanText(stageLongLabel(item.currentStage, snapshot.stageLabels)) || '—'}`
  )
  lines.push(`- **${t('Progresso', 'Progress')}:** ${progress}`)
  lines.push(`- **${t('Dono', 'Owner')}:** ${ownerName}`)
  lines.push(`- **${t('Motor', 'Engine')}:** ${engineText || '—'}`)
  if (modelText) lines.push(`- **${t('Modelo', 'Model')}:** ${modelText}`)
  const repo = cleanText(item.repoName)
  if (repo) lines.push(`- **${t('Repositório', 'Repository')}:** ${repo}`)

  const prLabel = cleanText(prLabelForItem(item))
  const prUrl = cleanText(item.linkedPrUrl)
  const prChecks = cleanText(translatePrChecks(item.linkedPrChecks))
  if (prLabel || prUrl || prChecks) {
    lines.push('')
    lines.push('## Pull Request')
    if (prLabel) lines.push(`- **PR:** ${prLabel}`)
    if (prUrl) lines.push(`- **${t('URL do PR', 'PR URL')}:** ${prUrl}`)
    if (prChecks) lines.push(`- **Checks:** ${prChecks}`)
  }

  const wsLabel = cleanText(item.linkedWorkspaceLabel)
  const wsBranch = cleanText(item.linkedWorkspaceBranch)
  const wsId = cleanText(item.linkedWorkspaceId)
  if (wsLabel || wsBranch || wsId) {
    lines.push('')
    lines.push('## Workspace / Branch')
    if (wsLabel) lines.push(`- **Workspace:** ${wsLabel}`)
    if (wsBranch) lines.push(`- **Branch:** ${wsBranch}`)
    if (wsId) lines.push(`- **${t('ID do workspace', 'Workspace ID')}:** ${wsId}`)
  }

  const nextStep = cleanText(item.fullNextStepLabel || item.nextStepLabel)
  if (nextStep) {
    lines.push('')
    lines.push(`## ${t('Próximo passo', 'Next step')}`)
    lines.push(nextStep)
  }

  const question = cleanText(item.question)
  const wait = cleanText(item.fullWaitText || item.waitText || item.waitingReason)
  if (question || wait) {
    lines.push('')
    lines.push(`## ${t('Pergunta / Espera', 'Question / Wait')}`)
    if (question) lines.push(`- **${t('Pergunta', 'Question')}:** ${question}`)
    if (wait) lines.push(`- **${t('Espera', 'Wait')}:** ${wait}`)
  }

  const doneMeans = cleanText(item.fullDoneMeans || item.doneMeans)
  if (doneMeans) {
    lines.push('')
    lines.push(`## ${t('Critério de pronto', 'Done means')}`)
    lines.push(`- **${t('Pronto quando', 'Done when')}:** ${doneMeans}`)
  }

  const description = cleanText(item.fullDescription || item.description)
  if (description) {
    lines.push('')
    lines.push(`## ${t('Descrição', 'Description')}`)
    lines.push(description)
  }

  lines.push('')
  lines.push(`## ${t('Execuções e falhas', 'Executions and failures')}`)
  const dispatchIds: string[] = []
  for (const rawId of Array.isArray(item.linkedDispatches) ? item.linkedDispatches : []) {
    const id = typeof rawId === 'string' ? rawId.trim() : ''
    if (id && !dispatchIds.includes(id)) dispatchIds.push(id)
  }
  const timelineNodes = Array.isArray(item.timelineNodes) ? item.timelineNodes : []
  const relevantNodes = timelineNodes.filter(
    (node) =>
      node.kind === 'worker' ||
      node.kind === 'failure-branch' ||
      node.tone === 'failure' ||
      Boolean(node.dispatchId)
  )
  const renderedNodes = new Set<TimelineNode>()
  const executionLines: string[] = []
  for (const dispatchId of dispatchIds) {
    const matches = relevantNodes.filter((node) => node.dispatchId === dispatchId)
    const chosen = matches.find((node) => isFailureNode(node)) ?? matches[0]
    if (chosen) {
      executionLines.push(
        renderExecutionNode(chosen, en, dispatchId) ||
          `- \`${escapeBackticks(cleanText(dispatchId))}\``
      )
      for (const match of matches) renderedNodes.add(match)
    } else {
      executionLines.push(`- \`${escapeBackticks(cleanText(dispatchId))}\``)
    }
  }
  for (const node of relevantNodes) {
    if (renderedNodes.has(node)) continue
    if (node.dispatchId && dispatchIds.includes(node.dispatchId)) continue
    executionLines.push(renderExecutionNode(node, en))
  }
  if (executionLines.length === 0) {
    executionLines.push(`- ${t('Nenhuma execução registrada.', 'No recorded executions.')}`)
  }
  lines.push(...executionLines)

  lines.push('')
  lines.push(`## ${t('Carimbos de data/hora', 'Timestamps')}`)
  lines.push(
    `- **${t('Criado em', 'Created at')}:** ${cleanText(formatBrasiliaDateTime(item.createdAtMs))}`
  )
  lines.push(
    `- **${t('Atualizado em', 'Updated at')}:** ${cleanText(formatBrasiliaDateTime(item.updatedAtMs))}`
  )
  lines.push(
    `- **${t('Snapshot gerado em', 'Snapshot generated at')}:** ${cleanText(formatBrasiliaDateTime(snapshot.generatedAtMs))}`
  )

  return redactSecrets(lines.join('\n'))
}

const FORBIDDEN_DIAGNOSTIC_KEYS = new Set([
  'fullprompt',
  'prompt',
  'fulllastmessage',
  'fulldescription'
])

function omitDataImageStrings(value: string): string {
  if (value.startsWith('data:image/')) return '[omitted]'
  if (!value.includes('data:image/')) return value
  return value.replace(/data:image\/[^\s"'<>]*/g, '[omitted]')
}

function sanitizeDiagnosticValue(
  value: unknown,
  seen: WeakSet<object> = new WeakSet()
): unknown {
  if (typeof value === 'string') return redactSecrets(omitDataImageStrings(value))
  if (value === null || typeof value !== 'object') return value
  if (seen.has(value)) return null
  seen.add(value)
  try {
    if (Array.isArray(value)) {
      return value.map((entry) => sanitizeDiagnosticValue(entry, seen))
    }
    const output: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_DIAGNOSTIC_KEYS.has(key.toLowerCase())) continue
      if (entry === undefined) continue
      output[key] = sanitizeDiagnosticValue(entry, seen)
    }
    return output
  } finally {
    seen.delete(value)
  }
}

export function buildSanitizedDiagnosticsJson(
  snapshot: TelemetrySnapshot,
  memoryResult?: MemoryDiagnosticsResult | null
): string {
  const bots = Array.isArray(snapshot.bots) ? snapshot.bots : []
  const items = Array.isArray(snapshot.items) ? snapshot.items : []
  const edges = Array.isArray(snapshot.edges) ? snapshot.edges : []
  const activeWorkers = bots.reduce(
    (total, bot) => total + (Array.isArray(bot.activeWorkers) ? bot.activeWorkers.length : 0),
    0
  )
  const payload = {
    revision: snapshot.revision,
    generatedAtMs: snapshot.generatedAtMs,
    generatedAtBrt: formatBrasiliaDateTime(snapshot.generatedAtMs),
    summary: snapshot.summary,
    warnings: Array.isArray(snapshot.warnings) ? snapshot.warnings : [],
    diagnostics: snapshot.diagnostics ?? null,
    degradation: snapshot.degradation ?? { degraded: false, sources: [] },
    thresholds: snapshot.thresholds ?? null,
    counts: {
      bots: bots.length,
      items: items.length,
      activeWorkers,
      edges: edges.length
    },
    bots: bots.map((bot) => ({
      id: bot.id,
      name: bot.name,
      agent: bot.agent,
      modelLabel: bot.modelLabel,
      liveState: bot.liveState,
      hostKind: bot.hostKind ?? null,
      openItemsCount: bot.openItemsCount,
      needsYouCount: bot.needsYouCount,
      activeWorkersCount: Array.isArray(bot.activeWorkers) ? bot.activeWorkers.length : 0,
      avatar: {
        kind: bot.avatar?.kind ?? 'fallback',
        src:
          bot.avatar?.src && bot.avatar.src.startsWith('data:image/')
            ? '[omitted]'
            : bot.avatar?.src ?? null
      }
    })),
    systemMetrics: snapshot.systemMetrics ?? null,
    memoryResult: memoryResult ?? null
  }
  return JSON.stringify(sanitizeDiagnosticValue(payload), null, 2)
}

const SAFE_CLI_ARG = /^[A-Za-z0-9._:/@=-]+$/

function quotePowerShell(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

function quotePosix(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

export function formatCliCommandForPlatform(
  args: readonly string[],
  platform: string = 'linux'
): string {
  const isWindows = platform === 'win32'
  const bin = isWindows ? 'orca.exe' : 'orca'
  const quote = isWindows ? quotePowerShell : quotePosix
  const formatted = args.map((arg) => {
    const value = String(arg)
    return SAFE_CLI_ARG.test(value) && value.length > 0 ? value : quote(value)
  })
  return [bin, ...formatted].join(' ')
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

interface DiagnosticsPopoverStrings {
  title: string
  states: Record<'healthy' | 'degraded' | 'expired', string>
  sourceColumn: string
  stateColumn: string
  ageColumn: string
  sourceStates: Record<'degraded' | 'expired', string>
  healthyMessage: string
  warningsTitle: string
  diagnosticsTitle: string
  resetCache: string
  exportJson: string
  closeLabel: string
}

const PT_POPOVER: DiagnosticsPopoverStrings = {
  title: 'Saúde da ponte',
  states: { healthy: 'Saudável', degraded: 'Degradado', expired: 'Expirado' },
  sourceColumn: 'Fonte',
  stateColumn: 'Estado',
  ageColumn: 'Idade',
  sourceStates: { degraded: 'degradado', expired: 'expirado' },
  healthyMessage: 'Ponte saudável — nenhuma fonte degradada ou expirada.',
  warningsTitle: 'Avisos',
  diagnosticsTitle: 'Diagnóstico',
  resetCache: 'Limpar cache e atualizar',
  exportJson: 'Exportar diagnóstico JSON',
  closeLabel: 'Fechar'
}

const EN_POPOVER: DiagnosticsPopoverStrings = {
  title: 'Bridge health',
  states: { healthy: 'Healthy', degraded: 'Degraded', expired: 'Expired' },
  sourceColumn: 'Source',
  stateColumn: 'State',
  ageColumn: 'Age',
  sourceStates: { degraded: 'degraded', expired: 'expired' },
  healthyMessage: 'Bridge healthy — no degraded or expired sources.',
  warningsTitle: 'Warnings',
  diagnosticsTitle: 'Diagnostics',
  resetCache: 'Clear cache & refresh',
  exportJson: 'Export diagnostics JSON',
  closeLabel: 'Close'
}

type BridgeHealthState = 'healthy' | 'degraded' | 'expired'

function bridgeHealthState(snapshot: TelemetrySnapshot): BridgeHealthState {
  const sources = Array.isArray(snapshot.degradation?.sources) ? snapshot.degradation.sources : []
  if (sources.some((source) => source.state === 'expired')) return 'expired'
  if (snapshot.degradation?.degraded || sources.length > 0) return 'degraded'
  return 'healthy'
}

function formatAgeSeconds(ms: number | undefined | null): string {
  if (ms == null || !Number.isFinite(ms)) return '—'
  return `${Math.max(0, Math.round(ms / 1000))}s`
}

function renderSourceRow(source: DegradationSourceInfo, strings: DiagnosticsPopoverStrings): string {
  const state = String(source.state ?? '')
  const stateLabel = state === 'expired' ? strings.sourceStates.expired : strings.sourceStates.degraded
  const age = `${formatAgeSeconds(source.ageMs)} / ${formatAgeSeconds(source.maxAgeMs)}`
  return `<tr class="diag-source-row">
      <td class="diag-source-key"><code>${escapeHtml(source.key)}</code></td>
      <td class="diag-source-state"><span class="diag-badge diag-badge--${escapeHtml(state)}" data-state="${escapeHtml(state)}">${escapeHtml(stateLabel)}</span></td>
      <td class="diag-source-age">${escapeHtml(age)}</td>
    </tr>`
}

export function renderDiagnosticsPopoverHtml(
  snapshot: TelemetrySnapshot,
  locale: PanelLocale = 'pt-BR'
): string {
  const strings = locale === 'en' ? EN_POPOVER : PT_POPOVER
  const health = bridgeHealthState(snapshot)
  const stateLabel = strings.states[health]
  const sources = Array.isArray(snapshot.degradation?.sources) ? snapshot.degradation.sources : []
  const revision = `#${snapshot.revision}`
  const clock = formatBrasiliaClock(snapshot.generatedAtMs)

  const sourcesHtml =
    sources.length > 0
      ? `<table class="diag-sources">
        <thead>
          <tr><th>${escapeHtml(strings.sourceColumn)}</th><th>${escapeHtml(strings.stateColumn)}</th><th>${escapeHtml(strings.ageColumn)}</th></tr>
        </thead>
        <tbody>
          ${sources.map((source) => renderSourceRow(source, strings)).join('\n          ')}
        </tbody>
      </table>`
      : `<p class="diag-healthy">${escapeHtml(strings.healthyMessage)}</p>`

  const warnings = Array.isArray(snapshot.warnings) ? snapshot.warnings : []
  const warningsHtml =
    warnings.length > 0
      ? `<div class="diag-section diag-warnings-block">
        <div class="diag-section-title">${escapeHtml(strings.warningsTitle)}</div>
        <ul class="diag-warnings">
          ${warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join('\n          ')}
        </ul>
      </div>`
      : ''

  const diagnosticsText =
    snapshot.diagnostics == null ? '' : String(snapshot.diagnostics)
  const diagnosticsHtml = diagnosticsText.trim()
    ? `<div class="diag-section diag-diagnostics-block">
        <div class="diag-section-title">${escapeHtml(strings.diagnosticsTitle)}</div>
        <pre class="diag-diagnostics">${escapeHtml(diagnosticsText)}</pre>
      </div>`
    : ''

  return `<div class="diag-popover" role="dialog" aria-label="${escapeHtml(strings.title)}" data-bridge-state="${escapeHtml(health)}">
  <div class="diag-header">
    <div class="diag-header-main">
      <span class="diag-title">${escapeHtml(strings.title)}</span>
      <span class="diag-state diag-state--${escapeHtml(health)}">${escapeHtml(stateLabel)}</span>
    </div>
    <div class="diag-header-meta">
      <span class="diag-revision">${escapeHtml(revision)}</span>
      <span class="diag-clock">${escapeHtml(clock)}</span>
      <button type="button" class="diag-close" data-close-diag="1" aria-label="${escapeHtml(strings.closeLabel)}">✕</button>
    </div>
  </div>
  <div class="diag-section diag-sources-block">
    ${sourcesHtml}
  </div>
  ${warningsHtml}
  ${diagnosticsHtml}
  <div class="diag-popover-actions">
    <button type="button" class="diag-action" data-reset-bridge-cache="1">${escapeHtml(strings.resetCache)}</button>
    <button type="button" class="diag-action" data-export-diag="1">${escapeHtml(strings.exportJson)}</button>
  </div>
</div>`
}
