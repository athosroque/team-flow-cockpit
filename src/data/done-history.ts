import type {
  BotNode,
  DoneHistoryItem,
  DoneHistoryOutcome,
  DoneHistoryWindow,
  HostKind,
  RawItem,
  RawItemLink,
  RawItemPrLink,
  TaskFlowItem
} from '../types'
import { normalizeSearchQuery } from './cockpit-search'
import { inferPrNumber, isValidTimestampMs, PR_REF_PATTERN } from './view-helpers'

const CLOSE_NOTE_MAX_CHARS = 400
const DESCRIPTION_SHORT_CHARS = 300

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
  ref?: string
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
      if (!url && number == null && !ref) continue
      return {
        ...(url ? { url } : {}),
        ...(number != null ? { number } : {}),
        ...(state ? { state } : {}),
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
      const normalizedStatus = String(record.status ?? '')
        .trim()
        .toLowerCase()
      const status: DoneHistoryItem['status'] | null =
        normalizedStatus === 'done'
          ? 'done'
          : normalizedStatus === 'cancelled' || normalizedStatus === 'canceled'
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
      const pr = extractDonePrInfo(raw)
      const repoName = deriveDoneRepoName(raw, pr)
      const closeNote = extractCloseNote(raw, record)
      const chat = raw.chat && typeof raw.chat === 'object' ? raw.chat : undefined
      const chatId = nonEmptyString(chat?.id)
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
        ...(pr?.ref ? { linkedPrRef: pr.ref } : {}),
        ...(closeNote ? { closeNote } : {}),
        createdAtMs,
        updatedAtMs,
        ...(closedAtMs != null ? { closedAtMs } : {}),
        ...(chatId ? { chatId } : {})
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
  const maxAgeMs =
    opts.window === '24h'
      ? 86_400_000
      : opts.window === '7d'
        ? 7 * 86_400_000
        : opts.window === '30d'
          ? 30 * 86_400_000
          : null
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
    if (maxAgeMs !== null) {
      const ts = item.closedAtMs ?? item.updatedAtMs
      if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return false
      if (opts.now - ts > maxAgeMs) return false
    }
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
  const closeNote = nonEmptyString(doneItem.closeNote)
  const prNumber =
    typeof doneItem.linkedPrNumber === 'number' && Number.isFinite(doneItem.linkedPrNumber)
      ? doneItem.linkedPrNumber
      : undefined
  const linkedPrState = nonEmptyString(doneItem.linkedPrState)
  const linkedPrRef = nonEmptyString(doneItem.linkedPrRef)
  const repoName = nonEmptyString(doneItem.repoName)
  const chatId = nonEmptyString(doneItem.chatId)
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
    currentStage: 'release',
    nextStepLabel,
    status: 'done',
    progressPct: 100,
    linkedDispatches: [],
    createdAtMs,
    updatedAtMs,
    ...(safePrUrl ? { linkedPrUrl: safePrUrl } : {}),
    ...(prNumber != null ? { linkedPrNumber: prNumber } : {}),
    ...(linkedPrState ? { linkedPrState } : {}),
    ...(linkedPrRef ? { linkedPrRef } : {}),
    ...(repoName ? { repoName } : {}),
    ...(chatId ? { chatId } : {}),
    ...(closeNote
      ? {
          waitText: closeNote,
          fullWaitText: closeNote,
          description: clampText(closeNote, DESCRIPTION_SHORT_CHARS),
          fullDescription: closeNote
        }
      : {})
  }
}
