import type { ItemInsightResolvedPr } from '../types'

export type ResolvedPrSource = NonNullable<ItemInsightResolvedPr['source']>

export interface ResolvedPrTextInput {
  text?: string | null
  source?: ResolvedPrSource
}

export interface ResolvedPrLinkedInput {
  url?: string | null
  number?: number | string | null
  state?: string | null
  checks?: string | null
  ref?: string | null
}

export interface ResolveResolvedPrInput {
  linked?: ResolvedPrLinkedInput | null
  texts?: readonly ResolvedPrTextInput[] | null
  repo?: string | null
  knownState?: string | null
}

interface PrMention {
  owner: string
  repo: string
  number: number
  ref: string
  url: string
  state?: 'merged' | 'closed'
  source: ResolvedPrSource
  confidence: number
  order: number
}

const COMMON_DIR_TOKENS = new Set([
  'src',
  'docs',
  'doc',
  'lib',
  'app',
  'apps',
  'packages',
  'scripts',
  'assets',
  'test',
  'tests',
  'public',
  'components',
  'data',
  'dist',
  'build',
  'config',
  'types',
  'panel',
  'worker',
  'templates',
  '.github',
  'node_modules',
  'bin',
  'out',
  'coverage'
])

const FILE_EXT_RE =
  /\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|mdx|css|scss|html|py|go|rs|rb|java|kt|swift|php|sh|ps1|bat|cmd|yml|yaml|toml|lock|txt|log)$/i

const BRANCH_PREFIXES = new Set([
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

const MODEL_SCOPE_PREFIXES =
  /^(?:deepseek|gpt|claude|cursor|copilot|opencode|antigravity)\//

const STOP_SLUGS = new Set([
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
  'pós-deploy',
  'line-clamp'
])

const GITHUB_REPO_URL_RE =
  /https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?=[\/#?\s).,;:]|$)/gi
const GITHUB_PR_URL_RE =
  /https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)/gi
const PR_REF_RE = /(^|[^\w./-])([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#(\d+)\b/g
const PR_HASH_RE = /\b(?:pr|pull\s+request|pull)\s*(?:n[ºo°]\.?\s*)?#\s*(\d+)\b/gi
const EXPLICIT_REPO_RE =
  /\b(?:reposit[oó]rio|repo)\s*(?::|=|\s)\s*([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/gi
const SLUG_RE =
  /(?:^|[\s(`"'])([A-Za-z0-9][A-Za-z0-9._-]*)\/([A-Za-z0-9][A-Za-z0-9._-]*)(?=$|[\s)`"',.;:!?#])/g

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function stripGitSuffix(value: string): string {
  return value.replace(/\.git$/i, '')
}

function validRepoTokens(owner: string, repo: string): boolean {
  const cleanOwner = cleanText(owner)
  const cleanRepo = stripGitSuffix(cleanText(repo))
  if (!cleanOwner || !cleanRepo) return false
  if (/^\d+$/.test(cleanOwner) || /^\d+$/.test(cleanRepo)) return false
  if (FILE_EXT_RE.test(cleanOwner) || FILE_EXT_RE.test(cleanRepo)) return false
  const lowerOwner = cleanOwner.toLowerCase()
  const lowerRepo = cleanRepo.toLowerCase()
  if (COMMON_DIR_TOKENS.has(lowerOwner) || COMMON_DIR_TOKENS.has(lowerRepo)) return false
  if (BRANCH_PREFIXES.has(lowerOwner)) return false
  if (STOP_SLUGS.has(`${lowerOwner}/${lowerRepo}`) || STOP_SLUGS.has(lowerRepo)) return false
  if (MODEL_SCOPE_PREFIXES.test(`${lowerOwner}/${lowerRepo}`)) return false
  return true
}

export function normalizeRepoSlug(value: unknown): string | undefined {
  const raw = cleanText(value)
  if (!raw) return undefined
  const fromUrl = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:[\/#?]|$)/i.exec(raw)
  if (fromUrl) {
    const repo = stripGitSuffix(fromUrl[2])
    return validRepoTokens(fromUrl[1], repo) ? `${fromUrl[1]}/${repo}` : undefined
  }
  const direct = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(raw)
  if (!direct) return undefined
  const repo = stripGitSuffix(direct[2])
  return validRepoTokens(direct[1], repo) ? `${direct[1]}/${repo}` : undefined
}

export function extractRepoSlugFromTexts(
  texts: readonly (ResolvedPrTextInput | string | null | undefined)[]
): string | undefined {
  const entries = texts
    .map((entry) => (typeof entry === 'string' ? { text: entry } : entry))
    .filter((entry): entry is ResolvedPrTextInput => Boolean(entry))
  for (const entry of entries) {
    const text = cleanText(entry.text)
    if (!text) continue
    for (const match of text.matchAll(GITHUB_REPO_URL_RE)) {
      const repo = stripGitSuffix(match[2])
      if (validRepoTokens(match[1], repo)) return `${match[1]}/${repo}`
    }
    for (const match of text.matchAll(PR_REF_RE)) {
      const repo = stripGitSuffix(match[3])
      if (validRepoTokens(match[2], repo)) return `${match[2]}/${repo}`
    }
    for (const match of text.matchAll(EXPLICIT_REPO_RE)) {
      const repo = stripGitSuffix(match[2])
      if (validRepoTokens(match[1], repo)) return `${match[1]}/${repo}`
    }
  }
  for (const entry of entries) {
    const text = cleanText(entry.text)
    if (!text) continue
    for (const match of text.matchAll(SLUG_RE)) {
      const repo = stripGitSuffix(match[2])
      if (validRepoTokens(match[1], repo)) return `${match[1]}/${repo}`
    }
  }
  return undefined
}

function foldText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

const MERGE_STATE_RE =
  /\b(?:mergead[oa]s?|merged|merge(?:ar|ou|ado|ada)?|squash[-\s]?merge(?:d)?|merge\s+(?:na|no|em|para|to|into)\s+(?:master|main|develop|branch)|apos\s+(?:o\s+)?merge|pos[-\s]?merge)\b/
const CLOSED_STATE_RE = /\b(?:fechad[oa]s?|closed|encerrad[oa]|cancelad[oa])\b/

function detectStateFromLine(line: string): 'merged' | 'closed' | undefined {
  const folded = foldText(line)
    .replace(/\bsem\s+merge(?:ar)?\b/g, ' ')
    .replace(/\bnao\s+mergead[oa]s?\b/g, ' ')
  if (MERGE_STATE_RE.test(folded)) return 'merged'
  if (CLOSED_STATE_RE.test(folded)) return 'closed'
  return undefined
}

function lineStateAt(text: string, index: number, endIndex: number): 'merged' | 'closed' | undefined {
  const lineStart = text.lastIndexOf('\n', Math.max(0, index - 1)) + 1
  const nextNewline = text.indexOf('\n', Math.max(index, endIndex))
  const lineEnd = nextNewline >= 0 ? nextNewline : text.length
  return detectStateFromLine(text.slice(lineStart, lineEnd))
}

function pushMention(
  list: PrMention[],
  text: string,
  source: ResolvedPrSource,
  order: number,
  owner: string,
  repoInput: string,
  numberInput: number,
  index: number,
  endIndex: number,
  confidence: number
): void {
  const repo = stripGitSuffix(repoInput)
  if (!Number.isInteger(numberInput) || numberInput <= 0) return
  if (!validRepoTokens(owner, repo)) return
  const state = lineStateAt(text, index, endIndex)
  list.push({
    owner,
    repo,
    number: numberInput,
    ref: `${owner}/${repo}#${numberInput}`,
    url: `https://github.com/${owner}/${repo}/pull/${numberInput}`,
    ...(state ? { state } : {}),
    source,
    confidence,
    order
  })
}

function extractMentionsFromText(
  text: string,
  source: ResolvedPrSource,
  order: number,
  repoHint: string | undefined,
  out: PrMention[]
): void {
  const clean = cleanText(text)
  if (!clean) return
  for (const match of clean.matchAll(GITHUB_PR_URL_RE)) {
    const index = match.index ?? 0
    pushMention(
      out,
      clean,
      source,
      order,
      match[1],
      match[2],
      Number(match[3]),
      index,
      index + match[0].length,
      3
    )
  }
  for (const match of clean.matchAll(PR_REF_RE)) {
    const prefixLength = match[1].length
    const index = (match.index ?? 0) + prefixLength
    const full = `${match[2]}/${match[3]}#${match[4]}`
    pushMention(
      out,
      clean,
      source,
      order,
      match[2],
      match[3],
      Number(match[4]),
      index,
      index + full.length,
      2
    )
  }
  if (!repoHint) return
  const slash = repoHint.indexOf('/')
  if (slash <= 0) return
  const owner = repoHint.slice(0, slash)
  const repo = repoHint.slice(slash + 1)
  for (const match of clean.matchAll(PR_HASH_RE)) {
    const index = match.index ?? 0
    const hashIndex = clean.indexOf('#', index)
    const number = Number(match[1])
    const before = clean.slice(Math.max(0, index - 1), index)
    if (before && /[\w/]/.test(before)) continue
    pushMention(
      out,
      clean,
      source,
      order,
      owner,
      repo,
      number,
      hashIndex >= 0 ? hashIndex : index,
      index + match[0].length,
      1
    )
  }
}

function normalizeLinked(
  linked: ResolvedPrLinkedInput | null | undefined
): { owner?: string; repo?: string; number?: number; url?: string; ref?: string; state?: string; checks?: string } | undefined {
  if (!linked) return undefined
  let url = cleanText(linked.url)
  if (url && !/^https?:\/\//i.test(url)) url = ''
  let ref = cleanText(linked.ref)
  if (ref && /^https?:\/\//i.test(ref)) {
    if (!url) url = ref
    ref = ''
  }
  const urlMatch = url
    ? /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)/i.exec(url)
    : null
  const refMatch = ref ? /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#(\d+)$/.exec(ref) : null
  const owner = urlMatch?.[1] ?? refMatch?.[1]
  const repo = stripGitSuffix(urlMatch?.[2] ?? refMatch?.[2] ?? '')
  const rawNumber =
    typeof linked.number === 'number' && Number.isFinite(linked.number)
      ? Math.trunc(linked.number)
      : typeof linked.number === 'string' && /^\d+$/.test(linked.number.trim())
        ? Number(linked.number.trim())
        : undefined
  const number =
    rawNumber ??
    (urlMatch ? Number(urlMatch[3]) : undefined) ??
    (refMatch ? Number(refMatch[3]) : undefined)
  const state = cleanText(linked.state) || undefined
  const checks = cleanText(linked.checks) || undefined
  if (!url && !owner && !repo && number === undefined && !ref) return undefined
  if (url && !/^https?:\/\//i.test(url)) url = ''
  let builtRef = ref
  if (!builtRef && owner && repo && number !== undefined && validRepoTokens(owner, repo)) {
    builtRef = `${owner}/${repo}#${number}`
  }
  let builtUrl = url
  if (!builtUrl && owner && repo && number !== undefined && validRepoTokens(owner, repo)) {
    builtUrl = `https://github.com/${owner}/${repo}/pull/${number}`
  }
  return {
    ...(owner && repo && validRepoTokens(owner, repo) ? { owner, repo: stripGitSuffix(repo) } : {}),
    ...(number !== undefined ? { number } : {}),
    ...(builtUrl ? { url: builtUrl } : {}),
    ...(builtRef ? { ref: builtRef } : {}),
    ...(state ? { state } : {}),
    ...(checks ? { checks } : {})
  }
}

function mergedState(
  linkedState: string | undefined,
  mentionStates: { merged: boolean; closed: boolean }
): string {
  const rawLinked = cleanText(linkedState)
  const linkedFolded = foldText(rawLinked)
  const linkedMerged = /\b(?:mergead[oa]s?|merged|merge)\b/.test(linkedFolded)
  const linkedClosed = /\b(?:fechad[oa]s?|closed|encerrad[oa]|cancelad[oa])\b/.test(linkedFolded)
  if (mentionStates.merged) return linkedMerged && rawLinked ? rawLinked : 'merged'
  if (linkedMerged) return rawLinked || 'merged'
  if (mentionStates.closed) return linkedClosed && rawLinked ? rawLinked : 'closed'
  if (linkedClosed) return rawLinked || 'closed'
  return rawLinked || 'open'
}

export function resolvePrInfo(input: ResolveResolvedPrInput): ItemInsightResolvedPr | undefined {
  const linked = normalizeLinked(input.linked)
  const texts = Array.isArray(input.texts) ? input.texts : []
  const repoFromInput = normalizeRepoSlug(input.repo)
  const repoHint = repoFromInput ?? extractRepoSlugFromTexts(texts)
  const mentions: PrMention[] = []
  texts.forEach((entry, index) => {
    if (!entry) return
    const source = entry.source ?? 'item-link'
    extractMentionsFromText(entry.text ?? '', source, index, repoHint, mentions)
  })

  if (linked?.url || linked?.ref || (linked?.owner && linked?.repo && linked.number !== undefined)) {
    const matchingNumber = linked.number
    const sameMentions = matchingNumber !== undefined
      ? mentions.filter((mention) => mention.number === matchingNumber)
      : mentions.length > 0
        ? [mentions[0]]
        : []
    const mentionStates = {
      merged: sameMentions.some((mention) => mention.state === 'merged'),
      closed: sameMentions.some((mention) => mention.state === 'closed')
    }
    const owner = linked.owner
    const repo = linked.repo
    const number = linked.number ?? sameMentions[0]?.number
    const url =
      linked.url ??
      (owner && repo && number !== undefined ? `https://github.com/${owner}/${repo}/pull/${number}` : '')
    if (!url) return undefined
    const ref =
      linked.ref ??
      (owner && repo && number !== undefined ? `${owner}/${repo}#${number}` : sameMentions[0]?.ref)
    const state = mergedState(linked.state ?? input.knownState ?? undefined, mentionStates)
    const primaryMention = sameMentions[0]
    return {
      url,
      ...(number !== undefined ? { number } : {}),
      state,
      ...(ref ? { ref } : {}),
      ...(linked.checks ? { checks: linked.checks } : {}),
      source: 'item-link' as const,
      ...(primaryMention ? {} : {})
    }
  }

  if (mentions.length === 0) return undefined
  const byKey = new Map<string, PrMention & { merged: boolean; closed: boolean; bestOrder: number }>()
  for (const mention of mentions) {
    const key = `${mention.owner}/${mention.repo}#${mention.number}`.toLowerCase()
    const existing = byKey.get(key)
    if (!existing) {
      byKey.set(key, {
        ...mention,
        merged: mention.state === 'merged',
        closed: mention.state === 'closed',
        bestOrder: mention.order
      })
      continue
    }
    existing.merged = existing.merged || mention.state === 'merged'
    existing.closed = existing.closed || mention.state === 'closed'
    if (
      mention.confidence > existing.confidence ||
      (mention.confidence === existing.confidence && mention.order < existing.bestOrder)
    ) {
      const mergedFlag = existing.merged
      const closedFlag = existing.closed
      const bestOrder = Math.min(existing.bestOrder, mention.order)
      byKey.set(key, {
        ...mention,
        merged: mergedFlag,
        closed: closedFlag,
        bestOrder
      })
    }
  }
  const candidates = [...byKey.values()].sort((a, b) => {
    if (b.confidence !== a.confidence) return b.confidence - a.confidence
    if (a.order !== b.order) return a.order - b.order
    return `${a.owner}/${a.repo}#${a.number}`.localeCompare(`${b.owner}/${b.repo}#${b.number}`)
  })
  const chosen = candidates[0]
  if (!chosen) return undefined
  const state = mergedState(input.knownState ?? undefined, {
    merged: chosen.merged,
    closed: chosen.closed
  })
  return {
    url: chosen.url,
    number: chosen.number,
    state,
    ref: chosen.ref,
    source: chosen.source
  }
}
