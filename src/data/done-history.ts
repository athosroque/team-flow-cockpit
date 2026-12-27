import type {
  AgentEngine,
  BotNode,
  DoneHistoryItem,
  DoneHistoryOutcome,
  DoneHistoryWindow,
  FlowStage,
  HostKind,
  ItemTimelineNode,
  RawItem,
  RawItemLink,
  RawItemPrLink,
  TaskFlowItem
} from '../types'
import { agentIconFor } from './agent-icons'
import { normalizeSearchQuery } from './cockpit-search'
import { splitReturnSubjectBody, truncateWordBoundaryText } from './pedido-text'
import { resolvePrInfo, type ResolvedPrSource } from './resolved-pr'
import { formatDurationCoarse } from './usage-format'
import {
  engineLabel,
  extractRawQuestionText,
  inferPrNumber,
  isValidTimestampMs,
  normalizeStatusKey,
  PR_REF_PATTERN,
  workerStateLabel
} from './view-helpers'

const CLOSE_NOTE_MAX_CHARS = 400
const DESCRIPTION_SHORT_CHARS = 300
const HOUR_MS = 3_600_000

export const DONE_HISTORY_WINDOW_MS: Readonly<Record<DoneHistoryWindow, number>> = {
  '12h': 12 * HOUR_MS,
  '24h': 24 * HOUR_MS,
  '7d': 7 * 24 * HOUR_MS
}

export const DEFAULT_DONE_HISTORY_WINDOW: DoneHistoryWindow = '12h'

/** Janela válida (`12h`, `24h`, `7d`); legado/desconhecido (`30d`, `all`, vazio) cai em `12h`. */
export function normalizeDoneHistoryWindow(value: unknown): DoneHistoryWindow {
  const key = String(value ?? '')
    .trim()
    .toLowerCase()
  if (key === '12h' || key === '24h' || key === '7d') return key
  return DEFAULT_DONE_HISTORY_WINDOW
}

/** Duração total real do item finalizado (`closedAt/updatedAt - createdAt`) em ms. */
export function doneHistoryDurationMs(
  item: Pick<DoneHistoryItem, 'createdAtMs' | 'updatedAtMs' | 'closedAtMs' | 'usage'>
): number | undefined {
  const usage = item.usage
  if (
    usage?.timeStatus === 'closed' &&
    typeof usage.createdAtMs === 'number' &&
    isValidTimestampMs(usage.createdAtMs) &&
    typeof usage.closedAtMs === 'number' &&
    isValidTimestampMs(usage.closedAtMs) &&
    usage.closedAtMs >= usage.createdAtMs
  ) {
    return usage.closedAtMs - usage.createdAtMs
  }
  if (typeof item.createdAtMs !== 'number' || !isValidTimestampMs(item.createdAtMs)) return undefined
  const end =
    typeof item.closedAtMs === 'number' && isValidTimestampMs(item.closedAtMs)
      ? item.closedAtMs
      : typeof item.updatedAtMs === 'number' && isValidTimestampMs(item.updatedAtMs)
        ? item.updatedAtMs
        : undefined
  if (end === undefined || end < item.createdAtMs) return undefined
  return end - item.createdAtMs
}

/** Duração total enxuta do item finalizado (`1h20m`, `42s`; vazio sem timestamps reais). */
export function formatDoneHistoryDuration(
  item: Pick<DoneHistoryItem, 'createdAtMs' | 'updatedAtMs' | 'closedAtMs' | 'usage'>
): string {
  const ms = doneHistoryDurationMs(item)
  return ms === undefined ? '' : formatDurationCoarse(ms)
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
  'utf-8',
  'offline-first',
  'pos-deploy',
  'pós-deploy'
])

const REPO_FILE_EXTENSION =
  /\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|mdx|css|scss|html|py|go|rs|rb|java|kt|swift|php|sh|ps1|bat|cmd|yml|yaml|toml|lock|txt|log)$/i

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  return text || undefined
}

function clampText(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, Math.max(0, max - 1))}…`
}

function clampCloseNote(value: unknown): string | undefined {
  const clean = nonEmptyString(value)
  if (!clean) return undefined
  return clampText(clean, CLOSE_NOTE_MAX_CHARS)
}

function httpUrl(value: unknown): string | undefined {
  const clean = nonEmptyString(value)
  return clean && /^https?:\/\//i.test(clean) ? clean : undefined
}

function validTimestamp(value: unknown): number | undefined {
  return typeof value === 'number' && isValidTimestampMs(value) ? value : undefined
}

function firstValidTimestamp(...values: readonly unknown[]): number | undefined {
  for (const value of values) {
    const parsed = validTimestamp(value)
    if (parsed != null) return parsed
  }
  return undefined
}

function botDataKeys(bot: BotNode): string[] {
  const keys: string[] = []
  if (bot.id) keys.push(bot.id)
  const scope = bot.hostKind === 'local' ? 'local' : bot.hostKind === 'ssh' ? 'remote' : undefined
  if (scope && bot.name) keys.push(`${scope}:${bot.name}`)
  if (bot.name) keys.push(bot.name)
  return keys
}

function resolveBotForBucketKey(
  bucketKey: string,
  bots: readonly BotNode[]
): BotNode | undefined {
  const key = bucketKey.trim()
  if (!key) return undefined
  const exact = bots.find((bot) => botDataKeys(bot).includes(key))
  if (exact) return exact
  const lowered = key.toLowerCase()
  const byKey = bots.find((bot) =>
    botDataKeys(bot).some((candidate) => candidate.toLowerCase() === lowered)
  )
  if (byKey) return byKey
  const scoped = /^(?:local|remote):(.+)$/i.exec(key)
  if (scoped) {
    const name = scoped[1].trim().toLowerCase()
    const match = bots.find((bot) => (bot.name ?? '').trim().toLowerCase() === name)
    if (match) return match
  }
  return undefined
}

interface DonePrInfo {
  url?: string
  number?: number
  state?: string
  checks?: string
  ref?: string
}

interface DoneWorkspaceInfo {
  id?: string
  label?: string
  branch?: string
  identityKey?: string
  hostId?: string
  path?: string
}

function extractQuestionText(question: RawItem['question']): string | undefined {
  return extractRawQuestionText(question)
}

function extractIssueLink(raw: RawItem): string | undefined {
  for (const link of raw.links ?? []) {
    if (link.kind === 'issue' && (link.url || link.ref)) {
      const url = httpUrl(link.url) ?? httpUrl(link.ref)
      if (url) return url
    }
  }
  for (const link of raw.links ?? []) {
    if (link.kind !== 'pr' && link.kind !== 'dispatch') {
      const url = httpUrl(link.url)
      if (url) return url
    }
  }
  return undefined
}

function workspaceParts(workspace: string | null | undefined): { id?: string; label?: string; path?: string } {
  const value = (workspace ?? '').trim()
  if (!value) return {}
  if (value.startsWith('folder:')) return { id: value, label: 'Pasta' }
  const [rawId, rawPath] = value.split('::')
  const id = (rawId ?? '').trim()
  const path = (rawPath ?? '').trim()
  const tail = path.split('/').filter(Boolean).pop()
  return {
    ...(id ? { id } : {}),
    ...(path ? { path } : {}),
    ...(tail ? { label: tail } : id && !path && !value.includes('::') ? { label: id } : {})
  }
}

function extractDoneWorkspace(
  raw: RawItem,
  record: Record<string, unknown>
): DoneWorkspaceInfo | undefined {
  let ref =
    nonEmptyString(record.workspace) ??
    nonEmptyString(record.workspaceId) ??
    nonEmptyString(record.linkedWorkspaceId) ??
    nonEmptyString(record.worktreeId)
  let label =
    nonEmptyString(record.workspaceLabel) ?? nonEmptyString(record.linkedWorkspaceLabel)
  let branch =
    nonEmptyString(record.branch) ??
    nonEmptyString(record.worktreeBranch) ??
    nonEmptyString(record.linkedWorkspaceBranch)
  let identityKey =
    nonEmptyString(record.identityKey) ??
    nonEmptyString(record.worktreeIdentityKey) ??
    nonEmptyString(record.linkedWorkspaceIdentityKey)
  let hostId = nonEmptyString(record.hostId) ?? nonEmptyString(record.linkedWorkspaceHostId)

  for (const link of raw.links ?? []) {
    if (!link || typeof link !== 'object') continue
    const source = link as unknown as Record<string, unknown>
    const consider = (candidate: unknown, meta: Record<string, unknown> = source): void => {
      const text = nonEmptyString(candidate)
      if (!text) return
      if (!ref) {
        ref = text
        label = label ?? nonEmptyString(meta.workspaceLabel) ?? nonEmptyString(meta.label)
        branch =
          branch ?? nonEmptyString(meta.branch) ?? nonEmptyString(meta.worktreeBranch)
        identityKey =
          identityKey ??
          nonEmptyString(meta.identityKey) ??
          nonEmptyString(meta.worktreeIdentityKey)
        hostId = hostId ?? nonEmptyString(meta.hostId)
      }
    }
    if (link.kind === 'dispatch') {
      consider(source.workspace)
      consider(source.workspaceId)
      consider(source.worktreeId)
    }
    if (link.pr && typeof link.pr === 'object') {
      const pr = link.pr as unknown as Record<string, unknown>
      consider(pr.worktreeId, { ...source, ...pr })
    }
    if (link.kind === 'worktree' || link.kind === 'workspace') {
      consider(link.ref)
      consider(link.url)
    }
  }

  if (!ref && !label && !branch && !identityKey && !hostId) return undefined
  const parts = workspaceParts(ref)
  return {
    ...(parts.id ? { id: parts.id } : {}),
    ...(label ?? parts.label ? { label: label ?? parts.label } : {}),
    ...(branch ? { branch } : {}),
    ...(identityKey ? { identityKey } : {}),
    ...(hostId ? { hostId } : {}),
    ...(parts.path ? { path: parts.path } : {})
  }
}

function dispatchLinksChronological(raw: RawItem): RawItemLink[] {
  return (raw.links ?? [])
    .filter((link) => link && link.kind === 'dispatch' && Boolean(nonEmptyString(link.ref)))
    .slice()
    .sort(
      (a, b) =>
        (validTimestamp(a.startedAt) ?? validTimestamp(a.settledAt) ?? 0) -
        (validTimestamp(b.startedAt) ?? validTimestamp(b.settledAt) ?? 0)
    )
}

function latestDispatchLink(raw: RawItem): RawItemLink | undefined {
  const links = (raw.links ?? []).filter(
    (link) => link && link.kind === 'dispatch' && Boolean(nonEmptyString(link.ref))
  )
  if (links.length === 0) return undefined
  return links.reduce((latest, link) =>
    (validTimestamp(link.settledAt) ?? validTimestamp(link.startedAt) ?? 0) >=
    (validTimestamp(latest.settledAt) ?? validTimestamp(latest.startedAt) ?? 0)
      ? link
      : latest
  )
}

function normalizeAgent(rawAgent: string | undefined): AgentEngine | undefined {
  if (!rawAgent) return undefined
  const value = rawAgent.trim().toLowerCase()
  if (!value) return undefined
  if (value === 'antigravity' || value.startsWith('antigravity')) return 'antigravity'
  if (value === 'opencode' || value.startsWith('opencode')) return 'opencode'
  return 'other'
}

function isFailureState(state: string): boolean {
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

function isSuccessOrActiveState(state: string): boolean {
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

function buildDoneTimelineNodes(
  links: readonly RawItemLink[],
  workspace: DoneWorkspaceInfo | undefined
): ItemTimelineNode[] {
  const nodes: ItemTimelineNode[] = []
  links.forEach((link, index) => {
    const dispatchId = nonEmptyString(link.ref)
    if (!dispatchId) return
    const rawAgent = nonEmptyString(link.agent)
    const agent = normalizeAgent(rawAgent)
    const reportValue = link.report as unknown
    const report =
      reportValue && typeof reportValue === 'object'
        ? (reportValue as { subject?: unknown; body?: unknown })
        : undefined
    const splitReport = splitReturnSubjectBody(report?.subject, report?.body)
    const reportSubject = nonEmptyString(splitReport.subject)
    const reportBody =
      nonEmptyString(splitReport.body) ??
      (typeof reportValue === 'string' ? nonEmptyString(reportValue) : undefined)
    const reportSummary = reportBody
      ? truncateWordBoundaryText(reportBody.replace(/\s+/g, ' ').trim(), 200)
      : undefined
    const title = nonEmptyString(link.title) ?? reportSubject
    const state = nonEmptyString(link.state)
    const stateLabel = state ? workerStateLabel(state) : '—'
    const reason = nonEmptyString(link.reason)
    const failed = state ? isFailureState(state) || (Boolean(reason) && !isSuccessOrActiveState(state)) : false
    const startedAt = validTimestamp(link.startedAt)
    const settledAt = validTimestamp(link.settledAt)
    const timestampMs = startedAt ?? settledAt
    const subtitleParts = [
      title,
      reportSubject && reportSubject !== title ? reportSubject : '',
      reportSummary,
      stateLabel !== '—' ? stateLabel : ''
    ].filter(Boolean)
    nodes.push({
      id: `worker:${dispatchId}`,
      kind: 'worker',
      order: index,
      title: `${rawAgent ? engineLabel(rawAgent) : 'Worker'} — ${dispatchId}${title ? ` · ${title}` : ''}`,
      subtitle: subtitleParts.join(' · ') || '—',
      badge: stateLabel,
      tone: failed ? 'failure' : 'worker',
      ...(agent ? { agent } : {}),
      agentIconSrc: agentIconFor(rawAgent),
      ...(title ? { taskTitle: title } : {}),
      dispatchId,
      ...(timestampMs != null ? { timestampMs } : {}),
      ...(workspace?.id ? { workspaceId: workspace.id } : {}),
      ...(workspace?.label ? { workspaceLabel: workspace.label } : {}),
      ...(workspace?.branch ? { worktreeBranch: workspace.branch } : {}),
      ...(workspace?.identityKey ? { worktreeIdentityKey: workspace.identityKey } : {}),
      ...(workspace?.hostId ? { hostId: workspace.hostId } : {}),
      ...(failed && (reason ?? reportSummary)
        ? { reasonSummary: clampText(reason ?? reportSummary ?? '', 400) }
        : {})
    })
  })
  return nodes
}

function deriveDoneStage(item: {
  title: string
  doneMeans?: string
  hasPr: boolean
}): FlowStage {
  const title = (item.title ?? '').toLowerCase()
  const doneMeans = (item.doneMeans ?? '').toLowerCase()
  const hasPr = item.hasPr
  const releasePattern = /\b(release|deploy|publica[cç][aã]o|publicar|rebuild|smoke|lideran[cç]a|leadership)\b/
  const integrationPattern = /\b(merge|integr(?:a[cç][aã]o|ar|ate)|rebase|sync)\b/
  if (releasePattern.test(title) && hasPr) return 'release'
  if (integrationPattern.test(title)) return 'integration'
  if (hasPr && releasePattern.test(doneMeans)) return 'release'
  if (hasPr && integrationPattern.test(doneMeans)) return 'integration'
  if (hasPr) return 'auditor'
  if (/\b(revis[aã]o|review|auditoria|auditar|audit\w*|veredito)\b/.test(title)) return 'auditor'
  if (/\b(spec|plano|design|proposta)\b/.test(title)) return 'spec'
  return 'autor'
}

function prUrlFromRef(ref: string | undefined): string | undefined {
  if (!ref) return undefined
  if (/^https?:\/\//i.test(ref)) return ref
  const match = PR_REF_PATTERN.exec(ref)
  if (!match) return undefined
  return `https://github.com/${match[1]}/${match[2]}/pull/${match[3]}`
}

function extractDonePrInfo(raw: RawItem): DonePrInfo | undefined {
  const links = Array.isArray(raw.links) ? raw.links : []
  for (const link of links) {
    if (!link || typeof link !== 'object') continue
    const rawPr = link.pr
    if (typeof rawPr === 'string') {
      const url = httpUrl(rawPr)
      if (!url) continue
      const ref = nonEmptyString(link.ref)
      const state = nonEmptyString(link.state)
      const number = inferPrNumber(url, ref)
      return {
        url,
        ...(number != null ? { number } : {}),
        ...(state ? { state } : {}),
        ...(ref ? { ref } : {})
      }
    }
    if (rawPr && typeof rawPr === 'object') {
      const pr = rawPr as unknown as Record<string, unknown> & RawItemPrLink
      const ref = nonEmptyString(pr.ref)
      const url = httpUrl(pr.url) ?? httpUrl(link.url) ?? httpUrl(prUrlFromRef(ref))
      const rawNumber = pr.number
      const number = inferPrNumber(
        typeof rawNumber === 'number' || typeof rawNumber === 'string' ? rawNumber : undefined,
        url,
        ref
      )
      const state = nonEmptyString(pr.state) ?? nonEmptyString(link.state)
      const checks = nonEmptyString(pr.checks)
      if (!url && number == null && !ref) continue
      return {
        ...(url ? { url } : {}),
        ...(number != null ? { number } : {}),
        ...(state ? { state } : {}),
        ...(checks ? { checks } : {}),
        ...(ref ? { ref } : {})
      }
    }
    if (link.kind === 'pr' && (link.ref || link.url)) {
      const ref = nonEmptyString(link.ref)
      const url = httpUrl(link.url) ?? httpUrl(prUrlFromRef(ref))
      const number = inferPrNumber(url, ref)
      const state = nonEmptyString(link.state)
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

function stripGitSuffix(value: string): string {
  return value.replace(/\.git$/i, '')
}

function repoNameFromPrRef(ref: string | undefined): string | undefined {
  if (!ref) return undefined
  const match = PR_REF_PATTERN.exec(ref.trim())
  return match ? stripGitSuffix(match[2]) : undefined
}

function repoNameFromPrUrl(url: string | undefined): string | undefined {
  if (!url) return undefined
  const match = /^https?:\/\/[^/\s]+\/([^/\s?#]+)\/([^/\s?#]+)\/(?:pull|issues)\/\d+/i.exec(
    url.trim()
  )
  return match ? stripGitSuffix(match[2]) : undefined
}

function repoNameFromUrlText(text: string): string | undefined {
  const prMatch = /https?:\/\/[^/\s]+\/([^/\s?#]+)\/([^/\s?#]+)\/(?:pull|issues)\/\d+/i.exec(text)
  if (prMatch) return stripGitSuffix(prMatch[2])
  const repoMatch = /https?:\/\/[^/\s]+\/([^/\s?#]+)\/([^/\s?#]+)(?=$|[\s/?#])/i.exec(text)
  return repoMatch ? stripGitSuffix(repoMatch[2]) : undefined
}

function repoFromText(text: string): string | undefined {
  const source = text.trim()
  if (!source) return undefined
  const explicit = /\b(?:reposit[oó]rio|repo)\s*[:=]\s*([A-Za-z0-9][A-Za-z0-9._/-]{1,60})/i.exec(source)
  if (explicit) {
    const candidate = explicit[1].replace(/[.,;:]+$/g, '')
    const nextChar = source[explicit.index + explicit[0].length] ?? ''
    const tail = candidate.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? ''
    if (nextChar !== ':' && tail && !REPO_FILE_EXTENSION.test(candidate)) {
      return stripGitSuffix(tail)
    }
  }
  const slugPattern =
    /(?:^|[\s(`"'])([A-Za-z0-9][A-Za-z0-9._-]*)\/([A-Za-z0-9][A-Za-z0-9._-]*)(?=$|[\s)`"',.;:!?#])/g
  for (const slug of source.matchAll(slugPattern)) {
    const owner = slug[1]
    const repo = slug[2]
    const lower = `${owner}/${repo}`.toLowerCase()
    if (REPO_STOP_TOKENS.has(lower) || REPO_STOP_TOKENS.has(repo.toLowerCase())) continue
    if (REPO_BRANCH_PREFIXES.has(owner.toLowerCase())) continue
    if (REPO_FILE_EXTENSION.test(repo)) continue
    if (/^\d+$/.test(owner) || /^\d+$/.test(repo)) continue
    if (/^v?\d+(?:\.\d+)+/.test(lower)) continue
    if (/^(?:deepseek|gpt|claude|cursor|copilot|opencode|antigravity)\//.test(lower)) continue
    return stripGitSuffix(repo)
  }
  return undefined
}

function repoNameFromPathRef(value: string): string | undefined {
  const clean = value.trim()
  if (!clean) return undefined
  const withoutRef = clean.replace(/^refs\/heads\//i, '')
  const pathPart = withoutRef.includes('::')
    ? withoutRef.slice(withoutRef.indexOf('::') + 2)
    : withoutRef
  if (!pathPart) return undefined
  if (/[\\/]\.orca[\\/]bots[\\/]/i.test(pathPart)) return undefined
  const looksLikePath =
    withoutRef.includes('::') ||
    /^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(withoutRef) ||
    withoutRef.includes('\\') ||
    withoutRef.split('/').filter(Boolean).length >= 3
  if (!looksLikePath) return undefined
  const normalized = pathPart.replace(/\\/g, '/').replace(/\/+$/, '')
  const segments = normalized.split('/').filter(Boolean)
  const tail = segments[segments.length - 1]
  if (!tail || /^(?:bots|worktrees|home)$/i.test(tail)) return undefined
  return stripGitSuffix(tail)
}

function repoNameFromLink(link: RawItemLink): string | undefined {
  if (!link || typeof link !== 'object') return undefined
  const kind = nonEmptyString(link.kind)?.toLowerCase() ?? ''
  const fields: string[] = []
  for (const candidate of [
    link.ref,
    link.url,
    link.title,
    link.pr && typeof link.pr === 'object' ? (link.pr as RawItemPrLink).ref : undefined
  ]) {
    const text = nonEmptyString(candidate)
    if (text) fields.push(text)
  }
  for (const field of fields) {
    const fromPrRef = repoNameFromPrRef(field)
    if (fromPrRef) return fromPrRef
    const fromPrUrl = repoNameFromPrUrl(field)
    if (fromPrUrl) return fromPrUrl
    const fromUrlText = repoNameFromUrlText(field)
    if (fromUrlText) return fromUrlText
  }
  if (kind.includes('worktree') || kind.includes('branch') || kind.includes('repo')) {
    for (const field of fields) {
      const fromPath = repoNameFromPathRef(field)
      if (fromPath) return fromPath
      const fromText = repoFromText(field)
      if (fromText) return fromText
    }
  }
  return undefined
}

function deriveDoneRepoName(raw: RawItem, pr: DonePrInfo | undefined): string | undefined {
  const fromRef = repoNameFromPrRef(pr?.ref)
  if (fromRef) return fromRef
  const fromRefUrl = repoNameFromPrUrl(httpUrl(pr?.ref))
  if (fromRefUrl) return fromRefUrl
  const fromUrl = repoNameFromPrUrl(pr?.url)
  if (fromUrl) return fromUrl
  const links = Array.isArray(raw.links) ? raw.links : []
  for (const link of links) {
    const fromLink = repoNameFromLink(link)
    if (fromLink) return fromLink
  }
  const title = typeof raw.title === 'string' ? raw.title : ''
  const fromTitleUrl = repoNameFromUrlText(title)
  if (fromTitleUrl) return fromTitleUrl
  const fromTitle = repoFromText(title)
  if (fromTitle) return fromTitle
  return undefined
}

function extractCloseNote(raw: RawItem, record: Record<string, unknown>): string | undefined {
  const waitText = raw.wait && typeof raw.wait === 'object' ? raw.wait.text : undefined
  return (
    clampCloseNote(record.closeNote) ??
    clampCloseNote(record.close_note) ??
    clampCloseNote(record.cancelReason) ??
    clampCloseNote(record.reason) ??
    clampCloseNote(record.resolution) ??
    clampCloseNote(waitText)
  )
}

function collectDonePrTexts(
  raw: RawItem,
  record: Record<string, unknown>,
  closeNote: string | undefined
): Array<{ text?: string | null; source?: ResolvedPrSource }> {
  const texts: Array<{ text?: string | null; source?: ResolvedPrSource }> = []
  const push = (value: unknown, source: ResolvedPrSource): void => {
    const clean = nonEmptyString(value)
    if (clean) texts.push({ text: clean, source })
  }
  push(closeNote, 'close-note')
  push(raw.description, 'item-link')
  push(raw.doneMeans, 'item-link')
  push(raw.title, 'item-link')
  push(raw.wait && typeof raw.wait === 'object' ? raw.wait.text : undefined, 'item-link')
  const questionText =
    typeof raw.question === 'string'
      ? raw.question
      : raw.question && typeof raw.question === 'object'
        ? raw.question.text ?? raw.question.gist ?? raw.question.question ?? raw.question.prompt
        : undefined
  push(questionText, 'event')
  for (const key of ['notes', 'note', 'comments', 'comment', 'resolution', 'reason', 'cancelReason', 'closeNote', 'close_note']) {
    const value = record[key]
    if (typeof value === 'string') push(value, key.toLowerCase().includes('note') ? 'close-note' : 'event')
  }
  for (const link of raw.links ?? []) {
    if (!link || typeof link !== 'object') continue
    const split = splitReturnSubjectBody(link.report?.subject, link.report?.body)
    push(link.report?.subject ?? split.subject, 'worker-report')
    push(link.report?.body ?? split.body, 'worker-report')
    push(link.title, 'worker-report')
    push(link.url, 'item-link')
    push(link.ref, 'item-link')
    if (link.pr && typeof link.pr === 'object') {
      const pr = link.pr as unknown as Record<string, unknown>
      push(pr.url, 'item-link')
      push(pr.ref, 'item-link')
      push(pr.title, 'worker-report')
    }
  }
  return texts
}

function resolveDonePrInfo(
  raw: RawItem,
  record: Record<string, unknown>,
  formal: DonePrInfo | undefined,
  closeNote: string | undefined
): DonePrInfo | undefined {
  const repoHint =
    nonEmptyString(record.repo) ??
    nonEmptyString(record.repoFull) ??
    nonEmptyString(record.repo_name)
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
    texts: collectDonePrTexts(raw, record, closeNote),
    repo: repoHint ?? null,
    knownState: nonEmptyString(record.linkedPrState) ?? nonEmptyString(record.linked_pr_state) ?? null
  })
  if (!resolved) return formal
  return {
    ...(resolved.url ? { url: resolved.url } : {}),
    ...(resolved.number != null ? { number: resolved.number } : {}),
    ...(resolved.state ? { state: resolved.state } : {}),
    ...(resolved.checks ? { checks: resolved.checks } : {}),
    ...(resolved.ref ? { ref: resolved.ref } : {})
  }
}

export function normalizeDoneHistoryItems(
  rawByBot: Record<string, RawItem[]>,
  bots: readonly BotNode[]
): DoneHistoryItem[] {
  const items: DoneHistoryItem[] = []
  const botList = Array.isArray(bots) ? bots : []
  const entries =
    rawByBot && typeof rawByBot === 'object' ? Object.entries(rawByBot) : []
  for (const [bucketKey, rawItems] of entries) {
    if (!Array.isArray(rawItems)) continue
    const bucketBot = resolveBotForBucketKey(bucketKey, botList)
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') continue
      const record = raw as unknown as Record<string, unknown>
      const normalizedStatus = normalizeStatusKey(record.status)
      const status: DoneHistoryItem['status'] | null =
        normalizedStatus === 'done'
          ? 'done'
          : normalizedStatus === 'cancelled'
            ? 'cancelled'
            : null
      if (!status) continue

      const owner = raw.owner && typeof raw.owner === 'object' ? raw.owner : undefined
      const ownerBotId =
        nonEmptyString(owner?.botId) ?? nonEmptyString(bucketBot?.id) ?? nonEmptyString(bucketKey) ?? ''
      const ownerBotName =
        nonEmptyString(owner?.name) ??
        nonEmptyString(botList.find((bot) => bot.id === ownerBotId)?.name) ??
        nonEmptyString(bucketBot?.name) ??
        nonEmptyString(bucketKey) ??
        ownerBotId

      const createdAtMs =
        validTimestamp(record.createdAt) ?? validTimestamp(record.updatedAt) ?? 0
      const updatedAtMs =
        validTimestamp(record.updatedAt) ??
        validTimestamp(record.lastActivityAt) ??
        createdAtMs
      const explicitClosedAtMs = firstValidTimestamp(
        record.closedAt,
        record.closed_at,
        record.completedAt,
        record.cancelledAt,
        record.canceledAt
      )
      const closedAtMs = explicitClosedAtMs ?? (updatedAtMs > 0 ? updatedAtMs : undefined)
      const closeNote = extractCloseNote(raw, record)
      const pr = resolveDonePrInfo(raw, record, extractDonePrInfo(raw), closeNote)
      const repoName = deriveDoneRepoName(raw, pr)
      const description = nonEmptyString(raw.description)
      const doneMeans = nonEmptyString(raw.doneMeans)
      const question = extractQuestionText(raw.question)
      const waitText = nonEmptyString(
        raw.wait && typeof raw.wait === 'object' ? raw.wait.text : undefined
      )
      const chat = raw.chat && typeof raw.chat === 'object' ? raw.chat : undefined
      const chatId = nonEmptyString(chat?.id)
      const chatTitle = nonEmptyString(chat?.title)
      const chatIsHome = chat ? chat.kind === 'home' : undefined
      const assigneeRaw =
        raw.assignee && typeof raw.assignee === 'object' ? raw.assignee : undefined
      const assigneeName = nonEmptyString(assigneeRaw?.name)
      const assigneeBotName =
        assigneeName && assigneeName.toLowerCase() !== ownerBotName.toLowerCase()
          ? assigneeName
          : undefined
      const linkedIssueUrl = extractIssueLink(raw)
      const workspace = extractDoneWorkspace(raw, record)
      const linkedDispatches = (raw.links ?? [])
        .filter((link) => link && link.kind === 'dispatch' && Boolean(nonEmptyString(link.ref)))
        .map((link) => nonEmptyString(link.ref) as string)
      const lastWorkerState = nonEmptyString(latestDispatchLink(raw)?.state)
      const timelineNodes = buildDoneTimelineNodes(dispatchLinksChronological(raw), workspace)
      const number =
        typeof raw.number === 'number' && Number.isFinite(raw.number) ? raw.number : 0
      const title = typeof raw.title === 'string' ? raw.title : ''
      const hostKind: HostKind | undefined = bucketBot?.hostKind

      items.push({
        key: `${ownerBotId}#${number}`,
        number,
        title,
        status,
        ownerBotId,
        ownerBotName,
        ...(hostKind ? { hostKind } : {}),
        ...(repoName ? { repoName } : {}),
        ...(pr?.url ? { linkedPrUrl: pr.url } : {}),
        ...(pr?.number != null ? { linkedPrNumber: pr.number } : {}),
        ...(pr?.state ? { linkedPrState: pr.state } : {}),
        ...(pr?.checks ? { linkedPrChecks: pr.checks } : {}),
        ...(pr?.ref ? { linkedPrRef: pr.ref } : {}),
        ...(description ? { description, fullDescription: description } : {}),
        ...(doneMeans ? { doneMeans, fullDoneMeans: doneMeans } : {}),
        ...(closeNote ? { closeNote } : {}),
        ...(question ? { question } : {}),
        ...(waitText ? { waitText } : {}),
        ...(assigneeBotName ? { assigneeBotName } : {}),
        ...(linkedIssueUrl ? { linkedIssueUrl } : {}),
        ...(workspace?.id ? { linkedWorkspaceId: workspace.id } : {}),
        ...(workspace?.label ? { linkedWorkspaceLabel: workspace.label } : {}),
        ...(workspace?.branch ? { linkedWorkspaceBranch: workspace.branch } : {}),
        ...(workspace?.identityKey
          ? { linkedWorkspaceIdentityKey: workspace.identityKey }
          : {}),
        ...(workspace?.hostId ? { linkedWorkspaceHostId: workspace.hostId } : {}),
        ...(workspace?.path ? { linkedWorkspacePath: workspace.path } : {}),
        ...(linkedDispatches.length > 0 ? { linkedDispatches } : {}),
        ...(lastWorkerState ? { lastWorkerState } : {}),
        ...(timelineNodes.length > 0 ? { timelineNodes } : {}),
        createdAtMs,
        updatedAtMs,
        ...(closedAtMs != null ? { closedAtMs } : {}),
        ...(chatId ? { chatId } : {}),
        ...(chatTitle ? { chatTitle } : {}),
        ...(chatIsHome !== undefined ? { chatIsHome } : {})
      })
    }
  }
  items.sort((a, b) => {
    const aClosed = a.closedAtMs ?? a.updatedAtMs
    const bClosed = b.closedAtMs ?? b.updatedAtMs
    if (bClosed !== aClosed) return bClosed - aClosed
    if (b.updatedAtMs !== a.updatedAtMs) return b.updatedAtMs - a.updatedAtMs
    return b.number - a.number
  })
  return items
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function containsDigitToken(text: string, digits: string, withHash: boolean): boolean {
  if (!text) return false
  const needle = withHash ? `#${digits}` : digits
  return new RegExp(`(?:^|[^0-9])${escapeRegExp(needle)}(?![0-9])`).test(text)
}

function containsWordToken(text: string, word: string): boolean {
  if (!text) return false
  return new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(word)}(?![a-z0-9])`).test(text)
}

function tokenizeDoneQuery(query: string): string[] {
  const normalized = normalizeSearchQuery(query)
  if (!normalized) return []
  const raw = normalized.split(' ')
  const terms: string[] = []
  for (let index = 0; index < raw.length; index += 1) {
    const term = raw[index]
    if (term === 'pr' && index + 1 < raw.length && /^#?\d+$/.test(raw[index + 1])) {
      const next = raw[index + 1].replace(/^#/, '')
      terms.push(`pr#${next}`)
      index += 1
      continue
    }
    terms.push(term)
  }
  return terms
}

function doneItemSearchFields(item: DoneHistoryItem): string[] {
  const raw: (string | null | undefined)[] = [
    item.title,
    item.repoName,
    item.ownerBotName,
    item.linkedPrRef,
    item.closeNote
  ]
  return raw.map((value) => normalizeSearchQuery(value)).filter(Boolean)
}

function hasLinkedPrDone(item: DoneHistoryItem): boolean {
  return (
    (typeof item.linkedPrNumber === 'number' && Number.isFinite(item.linkedPrNumber)) ||
    Boolean(item.linkedPrRef && item.linkedPrRef.trim()) ||
    Boolean(item.linkedPrUrl && item.linkedPrUrl.trim())
  )
}

function termMatchesDone(term: string, item: DoneHistoryItem, fields: readonly string[]): boolean {
  const prMatch = /^pr#(\d+)$/.exec(term)
  if (prMatch) {
    const digits = prMatch[1]
    if (item.linkedPrNumber != null && String(item.linkedPrNumber) === digits) return true
    return fields.some((field) => containsDigitToken(field, digits, true))
  }
  const hashMatch = /^#(\d+)$/.exec(term)
  if (hashMatch) {
    const digits = hashMatch[1]
    if (String(item.number) === digits) return true
    if (item.linkedPrNumber != null && String(item.linkedPrNumber) === digits) return true
    return fields.some((field) => containsDigitToken(field, digits, true))
  }
  if (/^\d+$/.test(term)) {
    if (String(item.number) === term) return true
    if (item.linkedPrNumber != null && String(item.linkedPrNumber) === term) return true
    return fields.some((field) => containsDigitToken(field, term, false))
  }
  if (term === 'pr') {
    return hasLinkedPrDone(item) || fields.some((field) => containsWordToken(field, 'pr'))
  }
  return fields.some((field) => field.includes(term))
}

export function filterDoneHistoryItems(
  items: readonly DoneHistoryItem[],
  opts: {
    window: DoneHistoryWindow
    outcome: DoneHistoryOutcome
    query?: string
    repoFilter?: string
    botId?: string | null
    now: number
  }
): DoneHistoryItem[] {
  const window = normalizeDoneHistoryWindow(opts.window)
  const maxAgeMs = DONE_HISTORY_WINDOW_MS[window]
  const botFilter = (opts.botId ?? '').trim()
  const applyBotFilter = botFilter !== '' && botFilter.toLowerCase() !== 'all'
  const normalizedRepo = normalizeSearchQuery(opts.repoFilter)
  const repoFilter = normalizedRepo === '' || normalizedRepo === 'all' ? '' : normalizedRepo
  const terms = tokenizeDoneQuery(opts.query ?? '')

  return items.filter((item) => {
    if (opts.outcome === 'done' && item.status !== 'done') return false
    if (opts.outcome === 'cancelled' && item.status !== 'cancelled') return false
    if (applyBotFilter && item.ownerBotId !== botFilter) return false
    if (repoFilter && normalizeSearchQuery(item.repoName) !== repoFilter) return false
    const ts = item.closedAtMs ?? item.updatedAtMs
    if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return false
    if (opts.now - ts > maxAgeMs) return false
    if (terms.length > 0) {
      const fields = doneItemSearchFields(item)
      if (!terms.every((term) => termMatchesDone(term, item, fields))) return false
    }
    return true
  })
}

export function doneHistoryItemToDrawerItem(
  doneItem: DoneHistoryItem,
  bots?: readonly BotNode[]
): TaskFlowItem {
  const bot = bots?.find((candidate) => candidate.id === doneItem.ownerBotId)
  const ownerBotName =
    nonEmptyString(doneItem.ownerBotName) ??
    nonEmptyString(bot?.name) ??
    doneItem.ownerBotId
  const safePrUrl = httpUrl(doneItem.linkedPrUrl)
  const nextStepLabel = doneItem.status === 'cancelled' ? 'Cancelado' : 'Concluído'
  const realDescription =
    nonEmptyString(doneItem.fullDescription) ?? nonEmptyString(doneItem.description)
  const closeNote = nonEmptyString(doneItem.closeNote)
  const descriptionSource = realDescription ?? closeNote
  const doneMeans =
    nonEmptyString(doneItem.fullDoneMeans) ?? nonEmptyString(doneItem.doneMeans)
  const question = nonEmptyString(doneItem.question)
  const waitTextSource = nonEmptyString(doneItem.waitText) ?? closeNote
  const linkedPrChecks = nonEmptyString(doneItem.linkedPrChecks)
  const prNumber =
    typeof doneItem.linkedPrNumber === 'number' && Number.isFinite(doneItem.linkedPrNumber)
      ? doneItem.linkedPrNumber
      : undefined
  const linkedPrState = nonEmptyString(doneItem.linkedPrState)
  const linkedPrRef = nonEmptyString(doneItem.linkedPrRef)
  const repoName = nonEmptyString(doneItem.repoName)
  const chatId = nonEmptyString(doneItem.chatId)
  const chatTitle = nonEmptyString(doneItem.chatTitle)
  const chatIsHome =
    typeof doneItem.chatIsHome === 'boolean' ? doneItem.chatIsHome : undefined
  const assigneeBotName = nonEmptyString(doneItem.assigneeBotName)
  const linkedIssueUrl = httpUrl(doneItem.linkedIssueUrl)
  const linkedWorkspaceId = nonEmptyString(doneItem.linkedWorkspaceId)
  const linkedWorkspaceLabel = nonEmptyString(doneItem.linkedWorkspaceLabel)
  const linkedWorkspaceBranch = nonEmptyString(doneItem.linkedWorkspaceBranch)
  const linkedWorkspaceIdentityKey = nonEmptyString(doneItem.linkedWorkspaceIdentityKey)
  const linkedWorkspaceHostId = nonEmptyString(doneItem.linkedWorkspaceHostId)
  const linkedWorkspacePath = nonEmptyString(doneItem.linkedWorkspacePath)
  const linkedDispatches = Array.isArray(doneItem.linkedDispatches)
    ? doneItem.linkedDispatches.filter((id): id is string => typeof id === 'string')
    : []
  const lastWorkerState = nonEmptyString(doneItem.lastWorkerState)
  const timelineNodes = Array.isArray(doneItem.timelineNodes)
    ? doneItem.timelineNodes.map((node) =>
        node.kind === 'worker' &&
        node.worktreeExists === undefined &&
        typeof doneItem.linkedWorkspaceExists === 'boolean'
          ? { ...node, worktreeExists: doneItem.linkedWorkspaceExists }
          : node
      )
    : []
  const hasPr = Boolean(safePrUrl || prNumber != null || linkedPrRef)
  const currentStage = deriveDoneStage({
    title: doneItem.title,
    ...(doneMeans ? { doneMeans } : {}),
    hasPr
  })
  const createdAtMs =
    typeof doneItem.createdAtMs === 'number' && Number.isFinite(doneItem.createdAtMs)
      ? doneItem.createdAtMs
      : 0
  const updatedAtMs =
    typeof doneItem.updatedAtMs === 'number' && Number.isFinite(doneItem.updatedAtMs)
      ? doneItem.updatedAtMs
      : 0

  return {
    number: doneItem.number,
    title: doneItem.title,
    ownerBotId: doneItem.ownerBotId,
    ownerBotName,
    currentStage,
    nextStepLabel,
    status: 'done',
    progressPct: 100,
    linkedDispatches,
    createdAtMs,
    updatedAtMs,
    ...(typeof doneItem.closedAtMs === 'number' && Number.isFinite(doneItem.closedAtMs)
      ? { closedAtMs: doneItem.closedAtMs }
      : {}),
    ...(safePrUrl ? { linkedPrUrl: safePrUrl } : {}),
    ...(prNumber != null ? { linkedPrNumber: prNumber } : {}),
    ...(linkedPrState ? { linkedPrState } : {}),
    ...(linkedPrChecks ? { linkedPrChecks } : {}),
    ...(linkedPrRef ? { linkedPrRef } : {}),
    ...(repoName ? { repoName } : {}),
    ...(descriptionSource
      ? {
          description: clampText(descriptionSource, DESCRIPTION_SHORT_CHARS),
          fullDescription: descriptionSource
        }
      : {}),
    ...(doneMeans
      ? {
          doneMeans: clampText(doneMeans, DESCRIPTION_SHORT_CHARS),
          fullDoneMeans: doneMeans
        }
      : {}),
    ...(closeNote ? { closeNote } : {}),
    ...(question ? { question } : {}),
    ...(waitTextSource ? { waitText: waitTextSource, fullWaitText: waitTextSource } : {}),
    ...(chatId ? { chatId } : {}),
    ...(chatTitle ? { chatTitle } : {}),
    ...(chatIsHome !== undefined ? { chatIsHome } : {}),
    ...(assigneeBotName ? { assigneeBotName } : {}),
    ...(linkedIssueUrl ? { linkedIssueUrl } : {}),
    ...(linkedWorkspaceId ? { linkedWorkspaceId } : {}),
    ...(linkedWorkspaceLabel ? { linkedWorkspaceLabel } : {}),
    ...(linkedWorkspaceBranch ? { linkedWorkspaceBranch } : {}),
    ...(linkedWorkspaceIdentityKey
      ? { linkedWorkspaceIdentityKey }
      : {}),
    ...(linkedWorkspaceHostId ? { linkedWorkspaceHostId } : {}),
    ...(linkedWorkspacePath ? { linkedWorkspacePath } : {}),
    ...(typeof doneItem.linkedWorkspaceExists === 'boolean'
      ? { linkedWorkspaceExists: doneItem.linkedWorkspaceExists }
      : {}),
    ...(lastWorkerState ? { lastWorkerState } : {}),
    ...(timelineNodes.length > 0 ? { timelineNodes } : {}),
    ...(doneItem.usage ? { usage: doneItem.usage } : {})
  }
}
