import type {
  ItemInsightLongRead,
  ItemInsightPrescribedSkill,
  ItemInsightReadSkill,
  ItemInsightSkillComparison
} from '../../types'
import type {
  ItemInsightReaderKind,
  ItemInsightReaderRef
} from '../../types/items-flow-insights'

export const LONG_READ_TRUNCATE_50K_BYTES = 50 * 1024

const OUTPUT_CAP_TAIL_CHARS = 320
const OUTPUT_CAP_MARKER_RE = /\bOutput (?:capped|truncated) at 50 KB\b/i

export interface ItemInsightEventInput {
  id?: number
  kind?: string
  data?: unknown
  createdAtMs?: number
}

export interface TimeInterval {
  startMs: number
  endMs: number
}

export interface ItemStatusTransitionInput {
  atMs?: number
  from?: string | null
  to?: string | null
}

export interface ItemExecutionTimelineInput {
  windowStartMs?: number
  windowEndMs?: number
  initialStatus?: string | null
  transitions?: readonly ItemStatusTransitionInput[] | null
}

export interface ItemExecutionTimeline {
  executionDurationMs?: number
  queueDurationMs?: number
  executionStartedAtMs?: number
  executionEndedAtMs?: number
  activeIntervals: TimeInterval[]
  queueIntervals: TimeInterval[]
  usedTransitions: boolean
}

export interface ItemTimeBreakdownInput {
  windowStartMs?: number
  windowEndMs?: number
  workerIntervals?: readonly TimeInterval[]
  workerInProgressIntervals?: readonly TimeInterval[]
  validatorIntervals?: readonly TimeInterval[]
  ciIntervals?: readonly TimeInterval[]
  initialStatus?: string | null
  statusTransitions?: readonly ItemStatusTransitionInput[] | null
}

export interface OpencodeReadClassification {
  readSkill?: ItemInsightReadSkill
  longRead?: ItemInsightLongRead
}

const SKILL_PATH_RE = /([A-Za-z0-9][A-Za-z0-9._-]*)[\\/]+SKILL\.md\b/gi
const CLI_TOOL_NAMES = new Set([
  'awk',
  'az',
  'bash',
  'biome',
  'brew',
  'bun',
  'cargo',
  'cat',
  'cd',
  'choco',
  'cmd',
  'code',
  'conda',
  'cp',
  'curl',
  'cypress',
  'deno',
  'docker',
  'echo',
  'emacs',
  'eslint',
  'find',
  'firebase',
  'flake8',
  'gcc',
  'gcloud',
  'gh',
  'git',
  'go',
  'gradle',
  'grep',
  'head',
  'heroku',
  'java',
  'jest',
  'jq',
  'kubectl',
  'less',
  'ls',
  'make',
  'man',
  'mkdir',
  'mocha',
  'more',
  'mvn',
  'mypy',
  'mysql',
  'netlify',
  'nano',
  'node',
  'npm',
  'npx',
  'nvim',
  'orca',
  'oxfmt',
  'oxlint',
  'perl',
  'php',
  'pip',
  'pipx',
  'playwright',
  'pnpm',
  'poetry',
  'powershell',
  'prettier',
  'psql',
  'pwd',
  'pwsh',
  'pytest',
  'python',
  'python3',
  'rg',
  'rm',
  'ruby',
  'ruff',
  'rustc',
  'scp',
  'sed',
  'sh',
  'sqlite3',
  'ssh',
  'tail',
  'tar',
  'terraform',
  'tmux',
  'touch',
  'tsc',
  'uv',
  'vercel',
  'vim',
  'vite',
  'vitest',
  'webpack',
  'where',
  'which',
  'wget',
  'winget',
  'wsl',
  'yarn',
  'zip'
])
const GENERIC_SKILL_NAMES = new Set([
  'skill',
  'skills',
  'skill.md',
  'read',
  'ler',
  'none',
  'null',
  'true',
  'false'
])
const NEVER_SKILL_NAMES = new Set(['ci'])
const SKILL_LABEL_AT_START_RE =
  /^\s*(?:[-*•]\s+|#{1,6}\s+)?(?:\*{1,2}|_{1,2})?\s*(?:skills?|habilidades)\b[^:\n]{0,90}:\s*(?:\*{1,2})?/i
const SKILL_LABEL_CUE_RE =
  /\b(?:com\s+(?:as?\s+)?|(?:usar|use|usando|traduz(?:a|ir)|ler|leia|carreg(?:ar|ue)|prescrev(?:er|a)|aplic(?:ar|que)|consult(?:ar|e))\s+(?:(?:as?|o|the)\s+)?)(?:\*{1,2}|_{1,2})?\s*(?:skills?|habilidades)\b[^:\n]{0,90}:\s*(?:\*{1,2})?|\b(?:prescribed|required|recommended|mandatory)\s+(?:\*{1,2}|_{1,2})?\s*skills?\b[^:\n]{0,60}:\s*(?:\*{1,2})?|\bskills?\s+(?:indicad[ao]s?|obrigat[oó]ri[ao]s?|prescrit[ao]s?|recomendad[ao]s?|reais?|nativas?)\b[^:\n]{0,60}:\s*(?:\*{1,2})?/i
const SKILL_DIRECTIVE_RE =
  /\b(?:traduz(?:a|ir)|ler|leia|use|usar|usem|carreg(?:ar|ue)|prescrev(?:er|a)|aplic(?:ar|que)|consult(?:ar|e))\s+(?:(?:as|a|o|the)\s+)?skills?(?:\s+(?:reais|obrigat[oó]ri[ao]s?|indicad[ao]s?|recomendad[ao]s?|prescrit[ao]s?|nativas?))?\b/gi
const NEGATIVE_CLAUSE_RE =
  /\b(?:proibid[oa]s?\b|(?:n[aã]o|nunca|jam[aá]s|evite|do\s+not|don't|never)\b[^.\n]{0,100}?\b(?:ler|leia|usar|use|prescrever|prescreva|incluir|inclua|carregar|carregue|aplicar|aplique|leitura|read|prescribe|include|load|obrigat[oó]ri[ao])\b)/i
const NEGATIVE_HEADER_RE =
  /^\s*[-*]?\s*\*{0,2}[^:\n]*\b(?:n[aã]o\s+(?:ler|leia|usar|prescrever|incluir|carregar)|proibid[oa]s?|nunca\s+(?:ler|usar|prescrever)|do\s+not\s+(?:read|use))\b[^:\n]*:\s*\*{0,2}\s*$/i
const MODEL_FILE_EXT_RE = /\.(?:md|ts|tsx|js|jsx|json|css|html|sqlite|db|txt|ya?ml)$/i
const SKILL_PATH_STANDALONE_PREFIX_RE =
  /^\s*(?:[-*•]\s+|\d+\.\s+)?(?:`|\*{1,2}|_{1,2}|["'])*\s*$/
const SKILL_PATH_STANDALONE_SUFFIX_RE =
  /^\s*(?:`|\*{1,2}|_{1,2}|["'])*(?:\s*\([^)\n]*\))?[\s.,;:]*$/
const SKILL_DIRECTIVE_CLAUSE_RE = new RegExp(SKILL_DIRECTIVE_RE.source, 'i')

const utf8Encoder = new TextEncoder()

function utf8ByteLength(value: string): number {
  if (!value) return 0
  return utf8Encoder.encode(value).length
}

function isOutputTruncated50k(
  output: string,
  outputBytes: number,
  metadata: Record<string, unknown>
): boolean {
  if (outputBytes < LONG_READ_TRUNCATE_50K_BYTES) return false
  const tail = output.slice(-OUTPUT_CAP_TAIL_CHARS)
  return (
    OUTPUT_CAP_MARKER_RE.test(tail) ||
    Boolean(metadata.truncated) ||
    outputBytes > LONG_READ_TRUNCATE_50K_BYTES
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if (!trimmed) return undefined
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return value
  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    return value
  }
}

function cleanMarkdown(value: string): string {
  return value
    .replace(/`+/g, '')
    .replace(/\*\*+/g, '')
    .replace(/__+/g, '')
    .replace(/^\s*#{1,6}\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function findClauseBounds(text: string, index: number): { start: number; end: number } {
  let start = index
  while (start > 0) {
    const prev = text[start - 1]
    if (/[;()|\n]/.test(prev)) break
    if (prev === '.' && /\s/.test(text[start] ?? '')) break
    start -= 1
  }
  let end = index
  while (end < text.length) {
    const ch = text[end]
    if (/[;()|\n]/.test(ch)) break
    if (ch === '.' && /\s/.test(text[end + 1] ?? '')) break
    end += 1
  }
  return { start, end }
}

function isNegativeAt(text: string, index: number): boolean {
  const { start, end } = findClauseBounds(text, index)
  const clause = text.slice(start, end)
  if (NEGATIVE_CLAUSE_RE.test(clause)) return true
  const lineStart = text.lastIndexOf('\n', Math.max(0, index - 1)) + 1
  const lineEndRaw = text.indexOf('\n', index)
  const lineEnd = lineEndRaw >= 0 ? lineEndRaw : text.length
  const lineText = text.slice(lineStart, lineEnd)
  if (!/^\s*[-*•]\s+/.test(lineText)) return false
  let prevEnd = lineStart - 1
  while (prevEnd > 0) {
    const prevStart = text.lastIndexOf('\n', prevEnd - 1) + 1
    const prevLine = text.slice(prevStart, prevEnd).trim()
    if (prevLine) return NEGATIVE_HEADER_RE.test(prevLine)
    prevEnd = prevStart - 1
  }
  return false
}

function isCliToolName(value: string): boolean {
  const clean = value.trim().toLowerCase().replace(/\.exe$/i, '')
  return CLI_TOOL_NAMES.has(clean)
}

function isSkillName(value: string): boolean {
  const clean = value.trim()
  if (!clean || clean.length > 64) return false
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(clean)) return false
  if (clean.includes('/') || clean.includes('\\')) return false
  if (MODEL_FILE_EXT_RE.test(clean)) return false
  if (isCliToolName(clean)) return false
  if (NEVER_SKILL_NAMES.has(clean.toLowerCase())) return false
  return !GENERIC_SKILL_NAMES.has(clean.toLowerCase())
}

function normalizeSkillName(value: string): string {
  return value
    .trim()
    .replace(/^['"`*]+|['"`*.,;:]+$/g, '')
    .trim()
}

function expandPathStart(text: string, index: number): number {
  let start = index
  while (start > 0 && /[A-Za-z0-9._\-\\/:]/.test(text[start - 1])) start -= 1
  return start
}

function parseSkillTokenFromPiece(piece: string): { token: string; relIndex: number } | undefined {
  const tokenMatch = /^[\s*`"':]*([a-z0-9][a-z0-9._-]*)/i.exec(piece)
  if (!tokenMatch) return undefined
  const token = normalizeSkillName(tokenMatch[1])
  const relIndex = Math.max(0, piece.indexOf(tokenMatch[1]))
  const afterToken = piece.slice(relIndex + tokenMatch[1].length)
  if (!/^[\s*`"'.,;:)\]]*(?:\([^)]*\)[\s*`"'.,;:)\]]*)?$/.test(afterToken)) return undefined
  if (!isSkillName(token)) return undefined
  return { token, relIndex }
}

function extractSkillsFromList(
  rest: string,
  restStartIndex: number,
  add: (name: string, index: number) => void
): void {
  let cursor = 0
  for (const piece of rest.split(/([,;|·])/)) {
    const pieceStart = cursor
    cursor += piece.length
    if (/^[,;|·]$/.test(piece)) continue
    const parsed = parseSkillTokenFromPiece(piece)
    if (!parsed) continue
    add(parsed.token, restStartIndex + pieceStart + parsed.relIndex)
  }
}

function parseSingleSkillTokenLine(line: string): { token: string; index: number } | undefined {
  const bullet = /^(\s*[-*•]\s+)(.+)$/.exec(line)
  const body = bullet ? bullet[2] : line
  const baseOffset = bullet ? bullet[1].length : 0
  const match = /^`?([A-Za-z0-9][A-Za-z0-9._-]*)`?\s*(?:\([^)]*\))?\s*[.,;:]?\s*$/.exec(body)
  if (!match) return undefined
  const token = normalizeSkillName(match[1])
  if (!isSkillName(token)) return undefined
  const rel = body.indexOf(match[1])
  return { token, index: baseOffset + Math.max(0, rel) }
}

function isPrescribedSkillPath(sourceText: string, pathStart: number, pathEnd: number): boolean {
  const lineStart = sourceText.lastIndexOf('\n', Math.max(0, pathStart - 1)) + 1
  const lineEndRaw = sourceText.indexOf('\n', pathEnd)
  const lineEnd = lineEndRaw >= 0 ? lineEndRaw : sourceText.length
  const lineText = sourceText.slice(lineStart, lineEnd)
  if (SKILL_LABEL_AT_START_RE.test(lineText) || SKILL_LABEL_CUE_RE.test(lineText)) return true
  const prefix = sourceText.slice(lineStart, pathStart)
  const suffix = sourceText.slice(pathEnd, lineEnd)
  if (
    SKILL_PATH_STANDALONE_PREFIX_RE.test(prefix) &&
    SKILL_PATH_STANDALONE_SUFFIX_RE.test(suffix)
  ) {
    return true
  }
  const { start, end } = findClauseBounds(sourceText, pathStart)
  return SKILL_DIRECTIVE_CLAUSE_RE.test(sourceText.slice(start, end))
}

export function extractPrescribedSkillsFromText(
  text: string | null | undefined,
  source: 'task-spec' | 'manifesto'
): ItemInsightPrescribedSkill[] {
  const sourceText = typeof text === 'string' ? text : ''
  if (!sourceText.trim()) return []
  const hits: ItemInsightPrescribedSkill[] = []
  const byKey = new Map<string, ItemInsightPrescribedSkill>()
  const add = (rawName: string, path: string | undefined, index: number): void => {
    const name = normalizeSkillName(rawName)
    if (!isSkillName(name) || isNegativeAt(sourceText, index)) return
    const key = name.toLowerCase()
    const existing = byKey.get(key)
    if (existing) {
      if (path && !existing.path) existing.path = path
      return
    }
    const entry: ItemInsightPrescribedSkill = {
      name,
      ...(path ? { path } : {}),
      source
    }
    byKey.set(key, entry)
    hits.push(entry)
  }

  for (const pathMatch of sourceText.matchAll(SKILL_PATH_RE)) {
    const idx = pathMatch.index ?? 0
    const pathStart = expandPathStart(sourceText, idx)
    const pathEnd = idx + pathMatch[0].length
    if (!isPrescribedSkillPath(sourceText, pathStart, pathEnd)) continue
    const fullPath = sourceText.slice(pathStart, pathEnd)
    add(pathMatch[1], fullPath, idx)
  }

  const lines = sourceText.split('\n')
  let lineOffset = 0
  let activeSkillList = false
  for (const rawLine of lines) {
    const line = rawLine.replace(/\r$/, '')
    const isBullet = /^\s*[-*•]\s+/.test(line)
    const label = SKILL_LABEL_AT_START_RE.exec(line) ?? SKILL_LABEL_CUE_RE.exec(line)
    if (label) {
      const restStart = (label.index ?? 0) + label[0].length
      const rest = line.slice(restStart)
      extractSkillsFromList(rest, lineOffset + restStart, (name, index) =>
        add(name, undefined, index)
      )
      activeSkillList = rest.replace(/[\s*`"'.]/g, '').length === 0
    } else if (activeSkillList && isBullet) {
      const item = parseSingleSkillTokenLine(line)
      if (item) add(item.token, undefined, lineOffset + item.index)
    } else {
      activeSkillList = false
      for (const directive of line.matchAll(SKILL_DIRECTIVE_RE)) {
        const start = directive.index ?? 0
        const bounds = findClauseBounds(line, start)
        const tailStart = start + directive[0].length
        const tail = line.slice(tailStart, bounds.end)
        extractSkillsFromList(tail, lineOffset + tailStart, (name, index) =>
          add(name, undefined, index)
        )
        for (const tick of tail.matchAll(/`([^`\n]+)`/g)) {
          const token = normalizeSkillName(tick[1])
          if (!isSkillName(token)) continue
          const rel = tailStart + (tick.index ?? 0)
          add(token, undefined, lineOffset + rel)
        }
      }
    }
    lineOffset += rawLine.length + 1
  }
  return hits
}


export function classifyOpencodeReadPart(
  partData: unknown,
  sessionId: string,
  dispatchId?: string,
  createdAtMs?: number
): OpencodeReadClassification | null {
  const parsed = parseMaybeJson(partData)
  if (!isRecord(parsed) || parsed.type !== 'tool') return null
  const tool = nonEmptyString(parsed.tool)?.toLowerCase()
  if (tool !== 'read' && tool !== 'skill') return null
  const state = isRecord(parsed.state) ? parsed.state : {}
  const input = isRecord(state.input) ? state.input : {}
  const metadata = isRecord(state.metadata) ? state.metadata : {}
  const output = typeof state.output === 'string' ? state.output : ''
  const outputBytes = utf8ByteLength(output)
  const readAtMs =
    typeof createdAtMs === 'number' && Number.isFinite(createdAtMs) && createdAtMs > 0
      ? createdAtMs
      : undefined
  const base = {
    sessionId,
    ...(dispatchId ? { dispatchId } : {}),
    ...(readAtMs !== undefined ? { readAtMs } : {})
  }
  if (tool === 'skill') {
    const name = nonEmptyString(input.name) ?? nonEmptyString(input.skill)
    if (!name) return null
    return {
      readSkill: {
        ...base,
        name,
        path: `skill:${name}`,
        outputBytes,
        truncated50k: isOutputTruncated50k(output, outputBytes, metadata),
        partial: false,
        sourceTool: 'skill'
      }
    }
  }
  const filePath =
    nonEmptyString(input.filePath) ??
    nonEmptyString(input.filepath) ??
    nonEmptyString(input.path)
  if (!filePath) return null
  const truncated50k = isOutputTruncated50k(output, outputBytes, metadata)
  const hasOffset = input.offset !== undefined && input.offset !== null
  const hasLimit = input.limit !== undefined && input.limit !== null
  const partial = !truncated50k && (Boolean(metadata.truncated) || hasOffset || hasLimit)
  const isLong = truncated50k || outputBytes >= 32 * 1024
  const isSkillFile = /(?:^|[\\/])SKILL\.md$/i.test(filePath)
  const result: OpencodeReadClassification = {}
  if (isSkillFile) {
    const segments = filePath.split(/[\\/]/).filter(Boolean)
    const name = segments.length >= 2 ? segments[segments.length - 2] : undefined
    if (name) {
      result.readSkill = {
        ...base,
        name,
        path: filePath,
        outputBytes,
        truncated50k,
        partial,
        sourceTool: 'read'
      }
    }
  }
  if (isLong) {
    result.longRead = {
      ...base,
      path: filePath,
      outputBytes,
      truncated50k
    }
  }
  return result.readSkill || result.longRead ? result : null
}

const READER_KIND_ORDER: Record<ItemInsightReaderKind, number> = {
  worker: 0,
  principal: 1,
  handoff: 2,
  validator: 3
}

function cleanReaderRef(value: unknown): ItemInsightReaderRef | undefined {
  if (!isRecord(value)) return undefined
  const label = nonEmptyString(value.label)
  const kind = nonEmptyString(value.kind)
  if (!label || !kind || !(kind in READER_KIND_ORDER)) return undefined
  const nodeId = nonEmptyString(value.nodeId)
  const dispatchId = nonEmptyString(value.dispatchId)
  const sessionId = nonEmptyString(value.sessionId)
  const botId = nonEmptyString(value.botId)
  const botName = nonEmptyString(value.botName)
  return {
    label,
    kind: kind as ItemInsightReaderKind,
    ...(nodeId ? { nodeId } : {}),
    ...(dispatchId ? { dispatchId } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...(botId ? { botId } : {}),
    ...(botName ? { botName } : {})
  }
}

function readerIdentityKey(reader: ItemInsightReaderRef): string {
  return [
    reader.kind,
    reader.label.toLowerCase(),
    reader.nodeId ?? '',
    reader.dispatchId ?? '',
    reader.sessionId ?? '',
    reader.botId ?? ''
  ].join('\u0000')
}

function readerWorkerOrdinal(reader: ItemInsightReaderRef): number {
  const match = /^W#?(\d+)$/i.exec(reader.label.trim())
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER
}

function sortReaderList(readers: Iterable<ItemInsightReaderRef>): ItemInsightReaderRef[] {
  return [...readers].sort((a, b) => {
    const rankDiff = READER_KIND_ORDER[a.kind] - READER_KIND_ORDER[b.kind]
    if (rankDiff !== 0) return rankDiff
    if (a.kind === 'worker') {
      const aOrdinal = readerWorkerOrdinal(a)
      const bOrdinal = readerWorkerOrdinal(b)
      if (aOrdinal !== bOrdinal) return aOrdinal - bOrdinal
    }
    const labelDiff = a.label.localeCompare(b.label)
    if (labelDiff !== 0) return labelDiff
    return readerIdentityKey(a).localeCompare(readerIdentityKey(b))
  })
}

export function buildSkillsComparison(
  prescribed: readonly ItemInsightPrescribedSkill[] | null | undefined,
  read: readonly ItemInsightReadSkill[] | null | undefined,
  options: { readerOf?: (entry: ItemInsightReadSkill) => ItemInsightReaderRef | undefined } = {}
): ItemInsightSkillComparison[] {
  const prescribedMap = new Map<
    string,
    { name: string; sources: Set<'task-spec' | 'manifesto'>; order: number }
  >()
  let order = 0
  for (const entry of prescribed ?? []) {
    const key = normalizeSkillName(entry.name).toLowerCase()
    if (!key) continue
    let current = prescribedMap.get(key)
    if (!current) {
      current = { name: normalizeSkillName(entry.name), sources: new Set(), order }
      order += 1
      prescribedMap.set(key, current)
    }
    current.sources.add(entry.source)
  }
  const readMap = new Map<
    string,
    {
      count: number
      truncated50k: boolean
      partial: boolean
      maxOutputBytes: number
      sourceTools: Set<'read' | 'skill'>
      readers: Map<string, ItemInsightReaderRef>
      order: number
    }
  >()
  let readOrder = 0
  for (const entry of read ?? []) {
    const key = normalizeSkillName(entry.name).toLowerCase()
    if (!key) continue
    let current = readMap.get(key)
    if (!current) {
      current = {
        count: 0,
        truncated50k: false,
        partial: false,
        maxOutputBytes: 0,
        sourceTools: new Set(),
        readers: new Map(),
        order: readOrder
      }
      readOrder += 1
      readMap.set(key, current)
    }
    current.count += 1
    if (entry.truncated50k === true && entry.outputBytes >= LONG_READ_TRUNCATE_50K_BYTES) {
      current.truncated50k = true
    }
    current.partial = current.partial || entry.partial
    current.maxOutputBytes = Math.max(current.maxOutputBytes, entry.outputBytes)
    current.sourceTools.add(entry.sourceTool)
    const reader = cleanReaderRef(entry.reader ?? options.readerOf?.(entry))
    if (reader) {
      const readerKey = readerIdentityKey(reader)
      if (!current.readers.has(readerKey)) current.readers.set(readerKey, reader)
    }
  }
  const readersOf = (
    readInfo:
      | { readers: Map<string, ItemInsightReaderRef> }
      | undefined
  ): ItemInsightReaderRef[] => {
    if (!readInfo || readInfo.readers.size === 0) return []
    return sortReaderList(readInfo.readers.values())
  }
  const result: ItemInsightSkillComparison[] = []
  for (const [key, info] of prescribedMap) {
    const readInfo = readMap.get(key)
    const readers = readersOf(readInfo)
    result.push({
      name: info.name,
      status: readInfo ? 'read' : 'unread',
      prescribedBy: (['task-spec', 'manifesto'] as const).filter((source) =>
        info.sources.has(source)
      ),
      readCount: readInfo?.count ?? 0,
      truncated50k:
        (readInfo?.truncated50k ?? false) &&
        (readInfo?.maxOutputBytes ?? 0) >= LONG_READ_TRUNCATE_50K_BYTES,
      partial: readInfo?.partial ?? false,
      maxOutputBytes: readInfo?.maxOutputBytes ?? 0,
      sourceTools: (['read', 'skill'] as const).filter((tool) => readInfo?.sourceTools.has(tool)),
      ...(readers.length > 0 ? { readers } : {})
    })
  }
  const extras = [...readMap.entries()]
    .filter(([key]) => !prescribedMap.has(key))
    .sort((a, b) => a[1].order - b[1].order)
  for (const [key, info] of extras) {
    const readers = readersOf(info)
    result.push({
      name: key,
      status: 'extra',
      prescribedBy: [],
      readCount: info.count,
      truncated50k:
        info.truncated50k && info.maxOutputBytes >= LONG_READ_TRUNCATE_50K_BYTES,
      partial: info.partial,
      maxOutputBytes: info.maxOutputBytes,
      sourceTools: (['read', 'skill'] as const).filter((tool) => info.sourceTools.has(tool)),
      ...(readers.length > 0 ? { readers } : {})
    })
  }
  return result
}

/** Normaliza a chave de deduplicação de leituras: `/` como separador e case-insensitive em Windows. */
export function normalizeLongReadPathKey(path: string): string {
  const raw = String(path ?? '').trim()
  if (!raw) return ''
  const usesBackslash = raw.includes('\\')
  const unc = raw.startsWith('\\\\')
  let normalized = raw.replace(/\\/g, '/').replace(/\/{2,}/g, '/')
  if (unc && !normalized.startsWith('//')) normalized = `/${normalized}`
  normalized = normalized.replace(/^(?:\.\/)+/, '')
  const isWindowsPath = usesBackslash || unc || /^[a-z]:\//i.test(normalized)
  return isWindowsPath ? normalized.toLowerCase() : normalized
}

function longReadPathSegments(key: string): string[] {
  return key.split('/').filter(Boolean)
}

function isWindowsPathKey(key: string): boolean {
  return /^[a-z]:\//.test(key)
}

function isAbsolutePathKey(key: string): boolean {
  return key.startsWith('/') || isWindowsPathKey(key)
}

function longReadPathsEquivalent(a: string, b: string): boolean {
  if (!a || !b) return false
  if (a === b) return true
  const aSegments = longReadPathSegments(a)
  const bSegments = longReadPathSegments(b)
  if (aSegments.length < 2 || bSegments.length < 2) return false
  const aAbsolute = isAbsolutePathKey(a)
  const bAbsolute = isAbsolutePathKey(b)
  const aWindows = isWindowsPathKey(a)
  const bWindows = isWindowsPathKey(b)
  if (aAbsolute && bAbsolute && aWindows !== bWindows) return false
  const caseInsensitive = aWindows || bWindows
  let i = aSegments.length - 1
  let j = bSegments.length - 1
  let common = 0
  while (i >= 0 && j >= 0) {
    const left = caseInsensitive ? aSegments[i].toLowerCase() : aSegments[i]
    const right = caseInsensitive ? bSegments[j].toLowerCase() : bSegments[j]
    if (left !== right) break
    common += 1
    i -= 1
    j -= 1
  }
  if (common < 2) return false
  if (common === aSegments.length || common === bSegments.length) return true
  return aAbsolute && bAbsolute
}

export interface ConsolidateLongReadsOptions {
  /** Origem/worker da leitura (ex.: `W#1`), usada quando a entrada ainda não traz `sources`. */
  sourceOf?: (entry: ItemInsightLongRead) => string | undefined
  /** Leitor(res) resolvido(s) para a leitura, combinado com `entry.readers`. */
  readerOf?: (entry: ItemInsightLongRead) => ItemInsightReaderRef | undefined
}

function sourceSortKey(source: string): [number, string] {
  const match = /^W#?(\d+)$/i.exec(source.trim())
  return match ? [Number(match[1]), source.toLowerCase()] : [Number.MAX_SAFE_INTEGER, source.toLowerCase()]
}

function sortConsolidatedSources(sources: Iterable<string>): string[] {
  return [...sources].sort((a, b) => {
    const [aNum, aText] = sourceSortKey(a)
    const [bNum, bText] = sourceSortKey(b)
    if (aNum !== bNum) return aNum - bNum
    return aText.localeCompare(bText)
  })
}

/**
 * Deduplica leituras longas pelo caminho normalizado e consolida `count` (total de leituras),
 * `outputBytes` (maior tamanho observado), `truncated50k` (OR) e `sources` (workers ordenados).
 */
export function consolidateLongReads(
  entries: readonly ItemInsightLongRead[] | null | undefined,
  options: ConsolidateLongReadsOptions = {}
): ItemInsightLongRead[] {
  const groups = new Map<
    string,
    {
      entry: ItemInsightLongRead
      keys: string[]
      sources: Set<string>
      sourceSeen: Set<string>
      hasSources: boolean
      readers: Map<string, ItemInsightReaderRef>
    }
  >()
  const result: ItemInsightLongRead[] = []
  const findGroup = (key: string) => {
    const direct = groups.get(key)
    if (direct) return direct
    for (const group of groups.values()) {
      if (group.keys.some((candidate) => longReadPathsEquivalent(candidate, key))) return group
    }
    return undefined
  }
  for (const raw of entries ?? []) {
    if (!raw) continue
    const displayPath = typeof raw.path === 'string' ? raw.path.trim() : ''
    if (!displayPath) continue
    const key = normalizeLongReadPathKey(displayPath)
    const rawCount =
      typeof raw.count === 'number' && Number.isFinite(raw.count) && raw.count > 0
        ? Math.max(1, Math.trunc(raw.count))
        : 1
    const rawBytes =
      typeof raw.outputBytes === 'number' && Number.isFinite(raw.outputBytes) && raw.outputBytes > 0
        ? raw.outputBytes
        : 0
    const incomingSources: string[] = []
    if (Array.isArray(raw.sources)) {
      for (const value of raw.sources) {
        const clean = typeof value === 'string' ? value.trim() : ''
        if (clean) incomingSources.push(clean)
      }
    }
    if (incomingSources.length === 0) {
      const source = options.sourceOf?.(raw)?.trim()
      if (source) incomingSources.push(source)
    }
    const incomingReaders: ItemInsightReaderRef[] = []
    if (Array.isArray(raw.readers)) {
      for (const value of raw.readers) {
        const reader = cleanReaderRef(value)
        if (reader) incomingReaders.push(reader)
      }
    }
    const resolvedReader = cleanReaderRef(options.readerOf?.(raw))
    if (resolvedReader) incomingReaders.push(resolvedReader)
    let group = findGroup(key)
    if (!group) {
      const copy: ItemInsightLongRead = {
        sessionId: raw.sessionId,
        ...(raw.dispatchId ? { dispatchId: raw.dispatchId } : {}),
        path: displayPath,
        outputBytes: rawBytes,
        truncated50k: raw.truncated50k === true,
        ...(raw.readAtMs !== undefined ? { readAtMs: raw.readAtMs } : {}),
        count: rawCount
      }
      group = {
        entry: copy,
        keys: [key],
        sources: new Set(),
        sourceSeen: new Set(),
        hasSources: false,
        readers: new Map()
      }
      groups.set(key, group)
      result.push(copy)
    } else {
      if (!group.keys.includes(key)) group.keys.push(key)
      group.entry.outputBytes = Math.max(group.entry.outputBytes, rawBytes)
      group.entry.truncated50k = group.entry.truncated50k || raw.truncated50k === true
      group.entry.count = (group.entry.count ?? 1) + rawCount
    }
    for (const source of incomingSources) {
      const seenKey = source.toLowerCase()
      if (group.sourceSeen.has(seenKey)) continue
      group.sourceSeen.add(seenKey)
      group.sources.add(source)
      group.hasSources = true
    }
    for (const reader of incomingReaders) {
      const readerKey = readerIdentityKey(reader)
      if (!group.readers.has(readerKey)) group.readers.set(readerKey, reader)
    }
  }
  for (const group of groups.values()) {
    if (group.hasSources) {
      const sources = sortConsolidatedSources(group.sources)
      if (sources.length > 0) group.entry.sources = sources
    }
    if (group.readers.size > 0) {
      group.entry.readers = sortReaderList(group.readers.values())
    }
  }
  return result
}

/** Conta estágios detectados por rótulos/estágios reais (ex.: `Estágio 1/3` → 3), sem inventar. */

export {
  MODEL_FILE_EXT_RE,
  isRecord,
  nonEmptyString,
  truncate,
  parseMaybeJson,
  cleanMarkdown,
  utf8ByteLength
}
