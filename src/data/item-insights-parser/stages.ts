import type { ItemInsightStage, ItemInsightTriage } from '../../types'
import {
  MODEL_FILE_EXT_RE,
  cleanMarkdown,
  extractPrescribedSkillsFromText,
  isRecord,
  nonEmptyString,
  parseMaybeJson,
  truncate,
  type ItemInsightEventInput
} from './skills'

const STAGE_HEADING_RE =
  /^\s*(?:#{2,6}\s+(?:\*\*)?|[-*]\s+\*\*|\*\*)\s*Est[aá]gio\s*(\d+)\b(.*)$/i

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
