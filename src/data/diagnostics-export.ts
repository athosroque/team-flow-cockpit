import type {
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot
} from '../types'
import type { PanelLocale } from './i18n'
import {
  engineLabel,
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
