import type {
  ItemInsightLongRead,
  ItemInsightPrescribedSkill,
  ItemInsightReadSkill,
  ItemInsightSkillComparison,
  ItemInsightStage,
  ItemInsightTime,
  ItemInsightTimeBucket,
  ItemInsightTriage
} from '../types'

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
const STAGE_HEADING_RE =
  /^\s*(?:#{2,6}\s+(?:\*\*)?|[-*]\s+\*\*|\*\*)\s*Est[aá]gio\s*(\d+)\b(.*)$/i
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

function extractStatusText(raw: string): string | undefined {
  const text = cleanMarkdown(raw)
  if (/\bconclu[ií]d[oa]\b/i.test(text)) return 'concluído'
  if (/\bem\s+andamento\b/i.test(text)) return 'em andamento'
  const waiting = /\baguardando\b[^.;,\n]*/i.exec(text)
  if (waiting) return truncate(waiting[0].trim(), 60)
  if (/\bpendente\b/i.test(text)) return 'pendente'
  if (/\bbloquead[oa]\b/i.test(text)) return 'bloqueado'
  if (/\bcancelad[oa]\b/i.test(text)) return 'cancelado'
  if (/\biniciad[oa]\b/i.test(text)) return 'iniciado'
  if (/\bpausad[oa]\b/i.test(text)) return 'pausado'
  if (/[✅✔☑]/u.test(text)) return 'concluído'
  if (/🔄/u.test(text)) return 'em andamento'
  if (/⏳/u.test(text)) return 'aguardando'
  if (/❌/u.test(text)) return 'cancelado'
  return undefined
}

function normalizeStatus(raw: string): string | undefined {
  const extracted = extractStatusText(raw)
  if (extracted) return extracted
  const cleaned = cleanMarkdown(raw).replace(/^[^\p{L}\p{N}]+/u, '').trim()
  return cleaned ? truncate(cleaned, 60) : undefined
}

function isStatusText(raw: string): boolean {
  const text = cleanMarkdown(raw).trim()
  if (!text) return false
  if (extractStatusText(text)) return true
  return /^\s*(?:todo|done|running|completed|in\s+progress|a\s+fazer)\b/i.test(text)
}

function splitInlineStatus(raw: string): { title: string; status?: string } {
  const cleaned = cleanMarkdown(raw).trim()
  const paren = /\s*\(([^()]*)\)\s*$/.exec(cleaned)
  if (paren && isStatusText(paren[1])) {
    const title = cleaned.slice(0, paren.index).trim()
    const status = normalizeStatus(paren[1])
    if (title) return { title, ...(status ? { status } : {}) }
  }
  const dash = /\s+[—–-]\s+([^—–\-\n]+)$/.exec(cleaned)
  if (dash && isStatusText(dash[1])) {
    const title = cleaned.slice(0, dash.index).trim()
    const status = normalizeStatus(dash[1])
    if (title) return { title, ...(status ? { status } : {}) }
  }
  return { title: cleaned }
}

function extractModelEffort(raw: string): { model?: string; effort?: string } {
  const text = raw.replace(/`/g, '')
  let model: string | undefined
  let effort: string | undefined
  for (const match of text.matchAll(
    /([a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*(?:#[a-z0-9._-]+)?)/gi
  )) {
    const token = match[1]
    const hash = token.lastIndexOf('#')
    const base = hash > 0 ? token.slice(0, hash) : token
    if (MODEL_FILE_EXT_RE.test(base)) continue
    model = base
    if (hash > 0) effort = token.slice(hash + 1)
    break
  }
  const effortMatch = /#\s*(max|high|medium|low|minimal|xhigh)\b/i.exec(text)
  if (effortMatch) effort = effortMatch[1]
  if (!effort) {
    const explicit =
      /\b(?:esfor[cç]o|effort)\s*[:=]?\s*(max|high|medium|low|minimal|xhigh)\b/i.exec(text)
    if (explicit) effort = explicit[1]
  }
  return {
    ...(model ? { model: model.toLowerCase() } : {}),
    ...(effort ? { effort: effort.toLowerCase() } : {})
  }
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

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((cell) => cell.trim())
}

function parseTableStages(text: string): ItemInsightStage[] {
  const lines = text.split(/\r?\n/)
  const stages: ItemInsightStage[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.includes('|')) {
      i += 1
      continue
    }
    const headerCells = splitTableRow(line)
    if (!headerCells.some((cell) => /est[aá]gio/i.test(cell))) {
      i += 1
      continue
    }
    const separator = lines[i + 1]?.trim() ?? ''
    if (!/^\|?\s*:?-{3,}/.test(separator)) {
      i += 1
      continue
    }
    const modelCol = headerCells.findIndex((cell) => /(modelo|modo|model)/i.test(cell))
    const skillsCol = headerCells.findIndex((cell) => /skill/i.test(cell))
    const statusCol = headerCells.findIndex((cell) => /(status|estado|situa)/i.test(cell))
    let ordinal = 0
    let j = i + 2
    while (j < lines.length) {
      const row = lines[j].trim()
      if (!row.startsWith('|')) break
      if (/^\|?\s*:?-{3,}/.test(row)) {
        j += 1
        continue
      }
      const cells = splitTableRow(row)
      const title = cleanMarkdown(cells[0] ?? '')
      if (!title) {
        j += 1
        continue
      }
      ordinal += 1
      const indexMatch = /est[aá]gio\s*(\d+)/i.exec(title)
      const index = indexMatch ? Number(indexMatch[1]) : ordinal
      const modelExtract = extractModelEffort(modelCol >= 0 ? cells[modelCol] ?? '' : '')
      const skillsCell = skillsCol >= 0 ? cells[skillsCol] ?? '' : ''
      const skills = extractPrescribedSkillsFromText(`Skills: ${skillsCell}`, 'manifesto').map(
        (entry) => entry.name
      )
      const statusRaw = statusCol >= 0 ? cells[statusCol] ?? '' : ''
      const status = statusRaw ? normalizeStatus(statusRaw) : undefined
      stages.push({
        index,
        title: truncate(title, 200),
        ...(modelExtract.model ? { model: modelExtract.model } : {}),
        ...(modelExtract.effort ? { effort: modelExtract.effort } : {}),
        skillsPrescribed: skills,
        ...(status ? { status } : {})
      })
      j += 1
    }
    i = j
  }
  return stages
}

function parseSectionStages(text: string): ItemInsightStage[] {
  const lines = text.split(/\r?\n/)
  const headingIndexes: number[] = []
  for (let i = 0; i < lines.length; i += 1) {
    if (STAGE_HEADING_RE.test(lines[i])) headingIndexes.push(i)
  }
  const stages: ItemInsightStage[] = []
  for (let h = 0; h < headingIndexes.length; h += 1) {
    const start = headingIndexes[h]
    const match = STAGE_HEADING_RE.exec(lines[start])
    if (!match) continue
    const index = Number(match[1])
    const rawContent = lines[start]
      .replace(/^\s*(?:#{2,6}\s+|[-*]\s+)?(?:\*\*)?/, '')
      .replace(/\*\*\s*$/, '')
    const { title, status: inlineStatus } = splitInlineStatus(rawContent)
    const end = h + 1 < headingIndexes.length ? headingIndexes[h + 1] : lines.length
    const blockLines: string[] = []
    for (let i = start + 1; i < end; i += 1) {
      if (/^\s*#{1,6}\s+/.test(lines[i])) break
      blockLines.push(lines[i])
    }
    const block = blockLines.join('\n')
    const modelLines = blockLines.filter((line) =>
      /^\s*[-*]?\s*\*{0,2}(?:Modelo|Modo|Model|Esfor[cç]o|Effort)\b[^:\n]*:/i.test(line)
    )
    const modelExtract = extractModelEffort([rawContent, ...modelLines].join('\n'))
    const statusLine = /^\s*[-*]?\s*\*{0,2}Status\*{0,2}\s*:\s*(.+)$/im.exec(block)
    const status = statusLine
      ? normalizeStatus(statusLine[1])
      : inlineStatus
    const skills = extractPrescribedSkillsFromText(`${rawContent}\n${block}`, 'manifesto').map(
      (entry) => entry.name
    )
    if (!title) continue
    stages.push({
      index,
      title: truncate(title, 200),
      ...(modelExtract.model ? { model: modelExtract.model } : {}),
      ...(modelExtract.effort ? { effort: modelExtract.effort } : {}),
      skillsPrescribed: skills,
      ...(status ? { status } : {})
    })
  }
  return stages
}

function parseNumberedStages(text: string): ItemInsightStage[] {
  const lines = text.split(/\r?\n/)
  const blocks: Array<{ index: number; firstLine: string; lines: string[] }> = []
  for (let i = 0; i < lines.length; i += 1) {
    const match = /^\s*(\d+)\.\s+(.+)$/.exec(lines[i])
    if (!match) continue
    const firstLine = match[2].trim()
    if (!firstLine.startsWith('**')) continue
    const blockLines = [lines[i]]
    let j = i + 1
    while (j < lines.length && !/^\s*\d+\.\s+/.test(lines[j])) {
      blockLines.push(lines[j])
      j += 1
    }
    blocks.push({ index: Number(match[1]), firstLine, lines: blockLines })
    i = j - 1
  }
  return blocks.map(({ index, firstLine, lines: blockLines }) => {
    const block = blockLines.join('\n')
    const stripped = firstLine
      .replace(/^\*\*/, '')
      .replace(/:\s*\*\*\s*$/, '')
      .replace(/\*\*\s*$/, '')
      .replace(/\*\*/g, '')
    const withoutProfile = stripped.replace(
      /\s*\((?:[^()]*\bPerfil\s*[PMG]\b[^()]*)\)\s*:?\s*$/i,
      ''
    )
    const { title, status: inlineStatus } = splitInlineStatus(withoutProfile)
    const modelExtract = extractModelEffort(firstLine)
    const statusLine = /^\s*[-*]?\s*\*{0,2}Status\*{0,2}\s*:\s*(.+)$/im.exec(block)
    const status = statusLine ? normalizeStatus(statusLine[1]) : inlineStatus
    const skills = extractPrescribedSkillsFromText(block, 'manifesto').map((entry) => entry.name)
    return {
      index,
      title: truncate(title, 200),
      ...(modelExtract.model ? { model: modelExtract.model } : {}),
      ...(modelExtract.effort ? { effort: modelExtract.effort } : {}),
      skillsPrescribed: skills,
      ...(status ? { status } : {})
    }
  })
}

function isTitlePrefix(prefix: string): boolean {
  const stripped = prefix.replace(/[#*_>`]/g, '').trim()
  if (!stripped) return true
  return /^(?:[-–—:•]\s*)?(?:\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2}(?:\s+BRT)?\s*[-–—:]\s*)?$/.test(
    stripped
  )
}

function hasTitleLikeMatch(text: string, pattern: RegExp): boolean {
  const globalRe = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`)
  for (const match of text.matchAll(globalRe)) {
    const idx = match.index ?? 0
    const lineStart = text.lastIndexOf('\n', idx - 1) + 1
    const prefix = text.slice(lineStart, idx)
    if (isTitlePrefix(prefix)) return true
  }
  return false
}

function isUpdateManifesto(text: string): boolean {
  const updateTitle = hasTitleLikeMatch(
    text,
    /atualiza[cç][aã]o\s+do\s+manifesto/i
  )
  if (!updateTitle) return false
  const fullTitle = hasTitleLikeMatch(text, /manifesto\s+de\s+divis[aã]o/i)
  return !fullTitle
}

function isFullManifesto(text: string): boolean {
  const header = hasTitleLikeMatch(text, /manifesto\s+de\s+divis[aã]o/i)
  const profile = /\bperfil\s*[:\-–—]?\s*[PMG]\b/i.test(text)
  const stageNumber = /\best[aá]gio\s*\d+/i.test(text)
  const scout = /\bscout\b/i.test(text)
  const table = /^\s*\|.+\|\s*$/m.test(text) && /^\s*\|?\s*:?-{3,}/m.test(text)
  const numbered = /^\s*\d+\.\s+\*\*.+/m.test(text)
  const heading = /^\s*#{2,6}\s+\S/m.test(text)
  const skillDirective = /\bskill\s+indicada\b|\bskills?\b[^.\n]{0,40}:/i.test(text)
  const structure =
    profile || stageNumber || table || numbered || heading || skillDirective || scout
  if (header && structure) return true
  return profile && (stageNumber || table || numbered || heading || skillDirective)
}

function extractProfile(text: string): 'P' | 'M' | 'G' | undefined {
  const match =
    /\bperfil\s*[:\-–—]?\s*([PMG])\b/i.exec(text) ??
    /\btriagem\s*[:\-–—]?\s*([PMG])\b/i.exec(text)
  if (!match) return undefined
  return match[1].toUpperCase() as 'P' | 'M' | 'G'
}

function extractScout(text: string): 'used' | 'skipped' | 'unknown' {
  const skipped =
    /\bsem\s+scout\b/i.test(text) ||
    /\bdispensar\s+(?:o\s+)?scout\b/i.test(text) ||
    /\bscout\b[^.\n]{0,50}\b(?:dispensad[oa]|ignorad[oa]|desnecess[aá]ri[oa]|n[aã]o\s+(?:usado|necess[aá]rio|executado))\b/i.test(
      text
    )
  if (skipped) return 'skipped'
  const used =
    /\bcom\s+scout\b/i.test(text) ||
    /\bscout\s*\(#/i.test(text) ||
    /\bscout\b[^.\n]{0,50}\b(?:usado|disparad[oa]|conclu[ií]d[oa]|executad[oa]|rodad[oa]|acionad[oa]|necess[aá]ri[oa]|em\s+andamento|do\s+item)\b/i.test(
      text
    )
  return used ? 'used' : 'unknown'
}

function extractStrategy(text: string): string | undefined {
  const explicit = /estrat[eé]gia[^:\n]*:\s*([^\n]+)/i.exec(text)
  if (explicit) {
    const cleaned = cleanMarkdown(explicit[1])
    if (cleaned) return truncate(cleaned, 200)
  }
  const paren = /manifesto\s+de\s+divis[aã]o[^\n]*?\(([^)\n]+)\)/i.exec(text)
  if (paren) {
    const cleaned = cleanMarkdown(paren[1])
    if (cleaned && !/^item\s*#/i.test(cleaned)) return truncate(cleaned, 200)
  }
  return undefined
}

function parseManifestoStages(text: string): ItemInsightStage[] {
  const tableStages = parseTableStages(text)
  if (tableStages.length > 0) return tableStages
  const sectionStages = parseSectionStages(text)
  if (sectionStages.length > 0) return sectionStages
  return parseNumberedStages(text)
}

function applyManifestoUpdate(stages: ItemInsightStage[], text: string): ItemInsightStage[] {
  const lines = text.split(/\r?\n/)
  const updates = new Map<number, string>()
  for (const line of lines) {
    const re = /\best[aá]gio\s*(\d+)\b/gi
    const matches = [...line.matchAll(re)]
    for (let i = 0; i < matches.length; i += 1) {
      const match = matches[i]
      const start = match.index ?? 0
      const end = i + 1 < matches.length ? matches[i + 1].index ?? line.length : line.length
      const status = extractStatusText(line.slice(start, end))
      if (!status) continue
      updates.set(Number(match[1]), status)
    }
  }
  if (updates.size === 0) return stages
  return stages.map((stage) => {
    const status = updates.get(stage.index)
    return status ? { ...stage, status } : stage
  })
}

function eventTextOf(event: ItemInsightEventInput): string {
  const data = parseMaybeJson(event.data)
  if (typeof data === 'string') return data
  if (!isRecord(data)) return ''
  for (const key of ['text', 'note', 'body', 'comment', 'message']) {
    const value = data[key]
    if (typeof value === 'string' && value.trim()) return value
  }
  return ''
}

export function parseManifestoFromEvents(
  events: readonly ItemInsightEventInput[] | null | undefined
): ItemInsightTriage {
  const ordered = (events ?? [])
    .filter((event) => (event.kind ?? '').trim().toLowerCase() === 'commented')
    .slice()
    .sort((a, b) => {
      const aMs = typeof a.createdAtMs === 'number' && Number.isFinite(a.createdAtMs) ? a.createdAtMs : 0
      const bMs = typeof b.createdAtMs === 'number' && Number.isFinite(b.createdAtMs) ? b.createdAtMs : 0
      if (aMs !== bMs) return aMs - bMs
      return (a.id ?? 0) - (b.id ?? 0)
    })
  const sourceEventIds: number[] = []
  let found = false
  let profile: 'P' | 'M' | 'G' | undefined
  let scout: 'used' | 'skipped' | 'unknown' = 'unknown'
  let strategy: string | undefined
  let stages: ItemInsightStage[] = []
  const pendingUpdates: string[] = []

  for (const event of ordered) {
    const text = eventTextOf(event)
    if (!text.trim()) continue
    if (isUpdateManifesto(text)) {
      if (found) {
        stages = applyManifestoUpdate(stages, text)
        if (typeof event.id === 'number') sourceEventIds.push(event.id)
      } else {
        pendingUpdates.push(text)
      }
      continue
    }
    if (!isFullManifesto(text)) continue
    found = true
    profile = extractProfile(text) ?? profile
    scout = extractScout(text)
    strategy = extractStrategy(text) ?? strategy
    stages = parseManifestoStages(text)
    for (const pending of pendingUpdates.splice(0)) {
      stages = applyManifestoUpdate(stages, pending)
    }
    if (typeof event.id === 'number') sourceEventIds.push(event.id)
  }

  if (!found) {
    return {
      found: false,
      hasFormalManifesto: false,
      detectedStagesCount: 0,
      sourceEventIds: [],
      scout: 'unknown',
      stages: []
    }
  }
  return {
    found: true,
    hasFormalManifesto: true,
    detectedStagesCount: stages.length,
    sourceEventIds,
    ...(profile ? { profile } : {}),
    scout,
    ...(strategy ? { strategy } : {}),
    stages
  }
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
        truncated50k: /Output capped at 50 KB/i.test(output),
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
  const truncated50k = /Output capped at 50 KB/i.test(output)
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

export function buildSkillsComparison(
  prescribed: readonly ItemInsightPrescribedSkill[] | null | undefined,
  read: readonly ItemInsightReadSkill[] | null | undefined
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
        order: readOrder
      }
      readOrder += 1
      readMap.set(key, current)
    }
    current.count += 1
    current.truncated50k = current.truncated50k || entry.truncated50k
    current.partial = current.partial || entry.partial
    current.maxOutputBytes = Math.max(current.maxOutputBytes, entry.outputBytes)
    current.sourceTools.add(entry.sourceTool)
  }
  const result: ItemInsightSkillComparison[] = []
  for (const [key, info] of prescribedMap) {
    const readInfo = readMap.get(key)
    result.push({
      name: info.name,
      status: readInfo ? 'read' : 'unread',
      prescribedBy: (['task-spec', 'manifesto'] as const).filter((source) =>
        info.sources.has(source)
      ),
      readCount: readInfo?.count ?? 0,
      truncated50k: readInfo?.truncated50k ?? false,
      partial: readInfo?.partial ?? false,
      maxOutputBytes: readInfo?.maxOutputBytes ?? 0,
      sourceTools: (['read', 'skill'] as const).filter((tool) => readInfo?.sourceTools.has(tool))
    })
  }
  const extras = [...readMap.entries()]
    .filter(([key]) => !prescribedMap.has(key))
    .sort((a, b) => a[1].order - b[1].order)
  for (const [key, info] of extras) {
    result.push({
      name: key,
      status: 'extra',
      prescribedBy: [],
      readCount: info.count,
      truncated50k: info.truncated50k,
      partial: info.partial,
      maxOutputBytes: info.maxOutputBytes,
      sourceTools: (['read', 'skill'] as const).filter((tool) => info.sourceTools.has(tool))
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
  const isWindowsPath = usesBackslash || unc || /^[a-z]:\//i.test(normalized)
  return isWindowsPath ? normalized.toLowerCase() : normalized
}

export interface ConsolidateLongReadsOptions {
  /** Origem/worker da leitura (ex.: `W#1`), usada quando a entrada ainda não traz `sources`. */
  sourceOf?: (entry: ItemInsightLongRead) => string | undefined
}

function sourceSortKey(source: string): [number, string] {
  const match = /^W#(\d+)$/i.exec(source.trim())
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
      sources: Set<string>
      sourceSeen: Set<string>
      hasSources: boolean
    }
  >()
  const result: ItemInsightLongRead[] = []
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
    let group = groups.get(key)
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
      group = { entry: copy, sources: new Set(), sourceSeen: new Set(), hasSources: false }
      groups.set(key, group)
      result.push(copy)
    } else {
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
  }
  for (const group of groups.values()) {
    if (!group.hasSources) continue
    const sources = sortConsolidatedSources(group.sources)
    if (sources.length > 0) group.entry.sources = sources
  }
  return result
}

/** Conta estágios detectados por rótulos/estágios reais (ex.: `Estágio 1/3` → 3), sem inventar. */
export function countDetectedStages(
  stageLabels: readonly (string | null | undefined)[] | null | undefined
): number {
  const unique = new Set<string>()
  let declaredTotal = 0
  for (const raw of stageLabels ?? []) {
    const clean = cleanMarkdown(typeof raw === 'string' ? raw : '')
    if (!clean) continue
    unique.add(clean.toLowerCase())
    const total = /\best[aá]gio\s*\d+\s*\/\s*(\d+)/i.exec(clean)
    if (total) {
      const parsed = Number(total[1])
      if (Number.isFinite(parsed) && parsed > declaredTotal) declaredTotal = parsed
    }
  }
  return Math.max(unique.size, declaredTotal)
}

const WORKER_TITLE_PREFIX_RE =
  /^(?:est[aá]gio\s*\d+(?:\s*\/\s*\d+)?|frente\s+paralela\s+[a-z]|paralelo\s+[a-z])\b[\s:—–-]*/i

/** Título limpo do worker: sem markdown e sem prefixo de estágio/frente já exibido em `stageLabel`. */
export function cleanItemInsightTaskTitle(
  raw: string | null | undefined,
  stageLabel?: string | null
): string | undefined {
  if (typeof raw !== 'string') return undefined
  const cleaned = cleanMarkdown(raw)
  if (!cleaned) return undefined
  const withoutPrefix = cleaned.replace(WORKER_TITLE_PREFIX_RE, '').trim()
  const base = withoutPrefix || cleaned
  const label = typeof stageLabel === 'string' ? cleanMarkdown(stageLabel) : ''
  if (label && base.toLowerCase() === label.toLowerCase()) return undefined
  return truncate(base, 180)
}

function isValidInterval(interval: TimeInterval): boolean {
  return (
    Number.isFinite(interval.startMs) &&
    Number.isFinite(interval.endMs) &&
    interval.endMs > interval.startMs
  )
}

export function mergeTimeIntervals(intervals: readonly TimeInterval[] | null | undefined): TimeInterval[] {
  const valid = (intervals ?? []).filter(isValidInterval).map((interval) => ({
    startMs: interval.startMs,
    endMs: interval.endMs
  }))
  valid.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)
  const merged: TimeInterval[] = []
  for (const interval of valid) {
    const last = merged[merged.length - 1]
    if (last && interval.startMs <= last.endMs) {
      if (interval.endMs > last.endMs) last.endMs = interval.endMs
      continue
    }
    merged.push(interval)
  }
  return merged
}

/** Remove de `base` qualquer trecho coberto por `subtract` (mesclando os dois lados antes). */
export function subtractTimeIntervals(
  base: readonly TimeInterval[] | null | undefined,
  subtract: readonly TimeInterval[] | null | undefined
): TimeInterval[] {
  const baseMerged = mergeTimeIntervals(base)
  const subtractMerged = mergeTimeIntervals(subtract)
  if (subtractMerged.length === 0) return baseMerged
  const result: TimeInterval[] = []
  for (const interval of baseMerged) {
    let cursor = interval.startMs
    for (const cut of subtractMerged) {
      if (cut.endMs <= cursor) continue
      if (cut.startMs >= interval.endMs) break
      if (cut.startMs > cursor) {
        result.push({ startMs: cursor, endMs: Math.min(cut.startMs, interval.endMs) })
      }
      cursor = Math.max(cursor, cut.endMs)
      if (cursor >= interval.endMs) break
    }
    if (cursor < interval.endMs) result.push({ startMs: cursor, endMs: interval.endMs })
  }
  return result
}

function sumIntervals(intervals: readonly TimeInterval[]): number {
  return intervals.reduce((total, interval) => total + (interval.endMs - interval.startMs), 0)
}

function roundPercent(ms: number, totalMs: number): number {
  return Math.round((ms / totalMs) * 1000) / 10
}

const PAUSED_ITEM_STATUSES = new Set([
  'planned',
  'backlog',
  'paused',
  'pause',
  'on-hold',
  'on_hold',
  'hold',
  'queued',
  'queue'
])

function normalizeItemStatus(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase().replace(/\s+/g, '-')
  return normalized || undefined
}

function isPausedItemStatus(status: string | undefined): boolean {
  if (!status) return false
  return PAUSED_ITEM_STATUSES.has(status) || PAUSED_ITEM_STATUSES.has(status.replace(/\s+/g, '_'))
}

/** Extrai transições reais de status (`item_events.kind = status/status_changed`), ordenadas. */
export function extractItemStatusTransitions(
  events: readonly ItemInsightEventInput[] | null | undefined
): ItemStatusTransitionInput[] {
  const transitions: Array<ItemStatusTransitionInput & { atMs: number }> = []
  for (const event of events ?? []) {
    const kind = (event.kind ?? '').trim().toLowerCase()
    if (kind !== 'status' && kind !== 'status_changed' && kind !== 'status-changed') continue
    if (typeof event.createdAtMs !== 'number' || !Number.isFinite(event.createdAtMs)) continue
    const data = parseMaybeJson(event.data)
    if (!isRecord(data)) continue
    const from = nonEmptyString(data.from)
    const to = nonEmptyString(data.to) ?? nonEmptyString(data.status)
    if (!to) continue
    transitions.push({
      atMs: event.createdAtMs,
      ...(from ? { from } : {}),
      to
    })
  }
  return transitions.sort((a, b) => a.atMs - b.atMs)
}

/**
 * Tempo efetivo real do item a partir das transições de status:
 * - intervalos ativos somam em `executionDurationMs`;
 * - intervalos em Planned/backlog/pausado somam em `queueDurationMs` (fila inicial + pausas);
 * - sem histórico de transições, fallback conservador: status pausado -> fila; senão execução.
 */
export function computeItemExecutionTimeline(
  input: ItemExecutionTimelineInput
): ItemExecutionTimeline {
  const start = input.windowStartMs
  const end = input.windowEndMs
  const validWindow =
    typeof start === 'number' &&
    typeof end === 'number' &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    end > start
  if (!validWindow) {
    return { activeIntervals: [], queueIntervals: [], usedTransitions: false }
  }
  const windowStartMs = start as number
  const windowEndMs = end as number
  const transitions = (input.transitions ?? [])
    .filter(
      (transition): transition is ItemStatusTransitionInput & { atMs: number } =>
        typeof transition?.atMs === 'number' && Number.isFinite(transition.atMs)
    )
    .slice()
    .sort((a, b) => a.atMs - b.atMs)
  const usedTransitions = transitions.length > 0
  const initialStatus = usedTransitions
    ? normalizeItemStatus(transitions[0].from) ?? normalizeItemStatus(input.initialStatus) ?? 'planned'
    : normalizeItemStatus(input.initialStatus) ?? 'working'
  const active: TimeInterval[] = []
  const queue: TimeInterval[] = []
  const pushSegment = (segmentStart: number, segmentEnd: number, status: string | undefined): void => {
    if (segmentEnd <= segmentStart) return
    if (isPausedItemStatus(status)) {
      queue.push({ startMs: segmentStart, endMs: segmentEnd })
    } else {
      active.push({ startMs: segmentStart, endMs: segmentEnd })
    }
  }
  let cursor = windowStartMs
  let status: string | undefined = initialStatus
  for (const transition of transitions) {
    if (transition.atMs <= windowStartMs) {
      status = normalizeItemStatus(transition.to) ?? status
      continue
    }
    if (transition.atMs >= windowEndMs) break
    pushSegment(cursor, transition.atMs, status)
    status = normalizeItemStatus(transition.to) ?? status
    cursor = transition.atMs
  }
  pushSegment(cursor, windowEndMs, status)
  const activeMerged = mergeTimeIntervals(active)
  const queueMerged = mergeTimeIntervals(queue)
  const executionDurationMs = sumIntervals(activeMerged)
  const queueDurationMs = sumIntervals(queueMerged)
  return {
    executionDurationMs,
    queueDurationMs,
    ...(activeMerged.length > 0
      ? {
          executionStartedAtMs: activeMerged[0].startMs,
          executionEndedAtMs: activeMerged[activeMerged.length - 1].endMs
        }
      : {}),
    activeIntervals: activeMerged,
    queueIntervals: queueMerged,
    usedTransitions
  }
}

/** Conta ondas reais de workers (sequenciais = nova onda; sobrepostos = mesma onda), sem inventar. */
export function countWorkerWaves(
  workers:
    | readonly { startedAtMs?: number; completedAtMs?: number; inProgress?: boolean }[]
    | null
    | undefined,
  nowMs?: number
): number {
  const list = Array.isArray(workers) ? workers : []
  if (list.length === 0) return 0
  const timed = list
    .filter(
      (worker): worker is { startedAtMs: number; completedAtMs?: number; inProgress?: boolean } =>
        typeof worker?.startedAtMs === 'number' && Number.isFinite(worker.startedAtMs)
    )
    .slice()
    .sort((a, b) => a.startedAtMs - b.startedAtMs)
  if (timed.length === 0) return 1
  let waves = 0
  let currentEnd = Number.NEGATIVE_INFINITY
  for (const worker of timed) {
    const rawEnd =
      typeof worker.completedAtMs === 'number' && Number.isFinite(worker.completedAtMs)
        ? worker.completedAtMs
        : worker.inProgress === true && typeof nowMs === 'number' && Number.isFinite(nowMs)
          ? Math.max(worker.startedAtMs, nowMs)
          : worker.startedAtMs
    const workerEnd = Math.max(worker.startedAtMs, rawEnd)
    if (waves === 0 || worker.startedAtMs >= currentEnd) {
      waves += 1
      currentEnd = workerEnd
    } else if (workerEnd > currentEnd) {
      currentEnd = workerEnd
    }
  }
  return Math.max(1, waves)
}

function clampIntervals(
  intervals: readonly TimeInterval[] | null | undefined,
  windowStartMs: number,
  windowEndMs: number
): TimeInterval[] {
  const result: TimeInterval[] = []
  for (const interval of intervals ?? []) {
    if (!isValidInterval(interval)) continue
    const startMs = Math.max(windowStartMs, interval.startMs)
    const endMs = Math.min(windowEndMs, interval.endMs)
    if (endMs > startMs) result.push({ startMs, endMs })
  }
  return result
}

/**
 * Distribuição de tempo do item com partição explícita:
 * - `totalMs`: tempo corrido (elapsed) da janela (`windowEndMs - windowStartMs`);
 * - `toolActiveDurationMs`: tempo ativo em tools = união dos workers concluídos + em curso;
 * - `workersCompletedMs`: união dos intervalos de workers concluídos;
 * - `inProgressMs`: união dos intervalos de workers em curso, sem contar de novo o trecho
 *   já coberto pelos concluídos (`subtractTimeIntervals`);
 * - validador/CI: uniões próprias, recortadas à janela do item e descontando a união
 *   já coberta por workers (validador) e por workers ∪ validador (CI);
 * - `coordinationMs`: `effectiveMs - união de todas as fases medidas (workers concluídos ∪
 *   em curso ∪ validador ∪ CI)`, clampado em `>= 0`; nunca absorve worker em curso;
 * - `effectiveMs = executionDurationMs` quando disponível e > 0 (fallback `totalMs`):
 *   intervalos são recortados a `[executionStartedAtMs, executionEndedAtMs]` e todos os
 *   buckets/percentuais somam 100% do tempo efetivo, sem incluir fila `Planned`.
 */
export function computeItemTimeBreakdown(input: ItemTimeBreakdownInput): ItemInsightTime {
  const start = input.windowStartMs
  const end = input.windowEndMs
  const hasWindow =
    typeof start === 'number' &&
    typeof end === 'number' &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    end > start
  const windowStartMs = hasWindow ? (start as number) : undefined
  const windowEndMs = hasWindow ? (end as number) : undefined
  const totalMs = hasWindow ? (end as number) - (start as number) : undefined
  const notes: string[] = []
  const buckets: ItemInsightTimeBucket[] = []
  if (!hasWindow || windowStartMs === undefined || windowEndMs === undefined || totalMs === undefined) {
    for (const raw of [
      { key: 'workers' as const, label: 'workers' },
      { key: 'validator' as const, label: 'validador' },
      { key: 'ci' as const, label: 'CI' }
    ]) {
      buckets.push({ key: raw.key, intervalCount: 0, unavailable: true })
      notes.push(`janela do item indisponível para ${raw.label}`)
    }
    buckets.push({ key: 'coordination', intervalCount: 0, unavailable: true })
    return {
      buckets,
      overlapsResolvedByUnion: false,
      pendingPhases: ['workers', 'validator', 'ci'],
      ...(notes.length > 0 ? { notes } : {})
    }
  }
  const timeline = computeItemExecutionTimeline({
    windowStartMs,
    windowEndMs,
    initialStatus: input.initialStatus,
    transitions: input.statusTransitions
  })
  const executionDurationMs = timeline.executionDurationMs
  const hasExecutionDuration =
    typeof executionDurationMs === 'number' &&
    Number.isFinite(executionDurationMs) &&
    executionDurationMs > 0
  const effectiveMs = hasExecutionDuration ? (executionDurationMs as number) : totalMs
  const effectiveStartMs =
    hasExecutionDuration &&
    typeof timeline.executionStartedAtMs === 'number' &&
    Number.isFinite(timeline.executionStartedAtMs)
      ? Math.max(windowStartMs, timeline.executionStartedAtMs)
      : windowStartMs
  const effectiveEndMs =
    hasExecutionDuration &&
    typeof timeline.executionEndedAtMs === 'number' &&
    Number.isFinite(timeline.executionEndedAtMs)
      ? Math.min(windowEndMs, timeline.executionEndedAtMs)
      : windowEndMs
  const completedClamped = clampIntervals(input.workerIntervals, effectiveStartMs, effectiveEndMs)
  const inProgressClamped = clampIntervals(
    input.workerInProgressIntervals,
    effectiveStartMs,
    effectiveEndMs
  )
  const validatorClamped = clampIntervals(input.validatorIntervals, effectiveStartMs, effectiveEndMs)
  const ciClamped = clampIntervals(input.ciIntervals, effectiveStartMs, effectiveEndMs)

  const completedMerged = mergeTimeIntervals(completedClamped)
  const workersCompletedRawMs = sumIntervals(completedMerged)
  const inProgressMerged = mergeTimeIntervals(inProgressClamped)
  const inProgressOnly = subtractTimeIntervals(inProgressMerged, completedMerged)
  const inProgressRawMs = sumIntervals(inProgressOnly)
  const workersAllMerged = mergeTimeIntervals([...completedMerged, ...inProgressMerged])
  const validatorMerged = mergeTimeIntervals(validatorClamped)
  const validatorOnly = subtractTimeIntervals(validatorMerged, workersAllMerged)
  const validatorRawMs = sumIntervals(validatorOnly)
  const ciMerged = mergeTimeIntervals(ciClamped)
  const ciCovered = mergeTimeIntervals([...workersAllMerged, ...validatorMerged])
  const ciOnly = subtractTimeIntervals(ciMerged, ciCovered)
  const ciRawMs = sumIntervals(ciOnly)

  // Clamp final para que a soma das fases medidas nunca exceda o tempo efetivo
  // (pausas internas dentro de [executionStartedAtMs, executionEndedAtMs] não viram fase).
  let remainingMs = effectiveMs
  const capMs = (value: number): number => {
    const capped = Math.max(0, Math.min(value, remainingMs))
    remainingMs -= capped
    return capped
  }
  const workersCompletedMs = capMs(workersCompletedRawMs)
  const inProgressMs = capMs(inProgressRawMs)
  const validatorMs = capMs(validatorRawMs)
  const ciMs = capMs(ciRawMs)

  const pushBucket = (
    key: 'workers' | 'inProgress' | 'validator' | 'ci',
    intervals: readonly TimeInterval[],
    ms: number,
    label: string
  ): void => {
    if (intervals.length === 0) {
      buckets.push({ key, intervalCount: 0, unavailable: true })
      notes.push(`sem intervalos reais de ${label}`)
      return
    }
    buckets.push({
      key,
      ms,
      pct: roundPercent(ms, effectiveMs),
      intervalCount: intervals.length
    })
  }
  pushBucket('workers', completedClamped, workersCompletedMs, 'workers')
  if (inProgressClamped.length > 0) {
    buckets.push({
      key: 'inProgress',
      ms: inProgressMs,
      pct: roundPercent(inProgressMs, effectiveMs),
      intervalCount: inProgressClamped.length
    })
  }
  pushBucket('validator', validatorClamped, validatorMs, 'validador')
  pushBucket('ci', ciClamped, ciMs, 'CI')

  const toolActiveMerged = workersAllMerged
  const toolActiveDurationMs = Math.min(sumIntervals(toolActiveMerged), effectiveMs)
  const measuredUnion = mergeTimeIntervals([
    ...completedMerged,
    ...inProgressMerged,
    ...validatorMerged,
    ...ciMerged
  ])
  const unionMs = sumIntervals(measuredUnion)
  const rawMeasuredMs =
    workersCompletedRawMs +
    sumIntervals(inProgressMerged) +
    sumIntervals(validatorMerged) +
    sumIntervals(ciMerged)
  const coordinationMs = Math.max(
    0,
    effectiveMs - (workersCompletedMs + inProgressMs + validatorMs + ciMs)
  )
  const coordinationPct = roundPercent(coordinationMs, effectiveMs)
  buckets.push({
    key: 'coordination',
    ms: coordinationMs,
    pct: coordinationPct,
    intervalCount: coordinationMs > 0 ? 1 : 0
  })

  const overlapsResolvedByUnion = rawMeasuredMs > unionMs
  const pendingPhases: Array<'workers' | 'validator' | 'ci'> = []
  if (completedClamped.length === 0 && inProgressClamped.length === 0) pendingPhases.push('workers')
  if (validatorClamped.length === 0) pendingPhases.push('validator')
  if (ciClamped.length === 0) pendingPhases.push('ci')
  return {
    windowStartMs,
    windowEndMs,
    totalMs,
    toolActiveDurationMs,
    buckets,
    overlapsResolvedByUnion,
    ...(notes.length > 0 ? { notes } : {}),
    workersCompletedMs,
    inProgressMs,
    coordinationMs,
    pendingPhases,
    ...(timeline.executionDurationMs !== undefined
      ? { executionDurationMs: timeline.executionDurationMs }
      : {}),
    ...(timeline.queueDurationMs !== undefined ? { queueDurationMs: timeline.queueDurationMs } : {}),
    ...(timeline.executionStartedAtMs !== undefined
      ? { executionStartedAtMs: timeline.executionStartedAtMs }
      : {}),
    ...(timeline.executionEndedAtMs !== undefined
      ? { executionEndedAtMs: timeline.executionEndedAtMs }
      : {})
  }
}

function matchStageLabel(text: string): string | undefined {
  const source = text.trim()
  if (!source) return undefined
  if (/\bmicro[\s-]?fix\b/i.test(source)) return 'Micro-fix'
  const parallel = /\bparalel[oa]\s+([A-Za-z])\b/i.exec(source)
  if (parallel) return `Paralelo ${parallel[1].toUpperCase()}`
  const stage = /\best[aá]gio\s*(\d+)(?:\s*\/\s*(\d+))?/i.exec(source)
  if (stage) return stage[2] ? `Estágio ${stage[1]}/${stage[2]}` : `Estágio ${stage[1]}`
  if (/\bscout\b/i.test(source)) return 'Scout'
  return undefined
}

export function extractStageLabel(
  taskTitle: string | null | undefined,
  spec?: string | null
): string | undefined {
  const fromTitle = matchStageLabel(typeof taskTitle === 'string' ? taskTitle : '')
  if (fromTitle) return fromTitle
  if (typeof spec !== 'string' || !spec.trim()) return undefined
  const headings = spec
    .split(/\r?\n/)
    .slice(0, 12)
    .filter((line) => /^\s*#{1,6}\s+/.test(line))
  for (const heading of headings) {
    const label = matchStageLabel(heading)
    if (label) return label
  }
  return undefined
}
