// Lê os bots reais de ~/.orca/bots/*/bot.json, resolve o avatar (PNG enviado -> data: URL,
// mascote oficial -> asset relativo) e os ícones reais dos agentes/workers.
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { pngToDataUrl } from './png'
import { folderForBot, mascotFor, normalizeBotKey, packagedAvatarFor } from './bot-registry'
import type { AvatarSource, BotFsRecord, BotMeta, ModelStatus } from '../types'

const BOTS_ROOT = path.join(os.homedir(), '.orca', 'bots')
/**
 * Bots internos/zumbis que existem só em `~/.orca/bots/` e nunca em `orca bot list`.
 * `unreviewed-agent-work` é interno do Orca; manter fora da UI e das consultas CLI evita
 * o erro recorrente `No bot named Unreviewed agent work` no host remoto.
 */
const IGNORED_BOT_KEYS = new Set(['unreviewed agent work', 'unreviewed-agent-work'])

/** `true` para nomes/ids/pastas de bots internos que nunca devem aparecer no painel. */
export function isIgnoredBotKey(value: string | null | undefined): boolean {
  return IGNORED_BOT_KEYS.has((value ?? '').trim().toLowerCase())
}

/** `true` quando o registro (ou metadado) aponta para um bot interno a ocultar. */
export function isIgnoredBot(entry: { name?: string; id?: string; folder?: string }): boolean {
  return [entry.name, entry.id, entry.folder].some((value) => isIgnoredBotKey(value))
}

const MASCOT_MAX_CODE_LENGTH = 8
const AVATAR_MAX_PX = 64

const MASCOT_FALLBACK = 'E1'
const KNOWN_MASCOTS = new Set([
  'A1',
  'B1',
  'D1',
  'E1',
  'F1',
  'G1',
  'H1',
  'H2',
  'I1',
  'J1',
  'K2',
  'L2',
  'M1',
  'N1',
  'O1',
  'P3',
  'Q1',
  'R3',
  'S2',
  'T1'
])

/** Arquivo de ícone real do agente a partir do motor/prefixo normalizado. */
function agentIconFile(agent: string | null | undefined): string | null {
  const value = (agent ?? '').trim().toLowerCase()
  if (!value) return null
  if (value.startsWith('opencode')) return 'opencode.png'
  if (value.startsWith('antigravity')) return 'antigravity.png'
  if (value.startsWith('gemini')) return 'gemini.png'
  if (
    value.startsWith('claude') ||
    value.startsWith('openclaude') ||
    value.startsWith('anthropic')
  ) {
    return 'openclaude.png'
  }
  if (value.startsWith('copilot')) return 'copilot.png'
  if (value.startsWith('cursor')) return 'cursor.png'
  return null
}

/** Registro fixo de papéis por pasta de bot; cai na `specialty` do CLI quando não há entrada. */
const ROLE_BY_FOLDER: Record<string, string> = {
  fabrica3d: 'Coordenação · Spec · Release',
  'qa-fabrica3d': 'Auditoria Read-Only · Veredito SHA',
  'frontend-3d': 'Next.js 15 · Taktilab UI',
  'custos-3d': 'Slicer A1 · Blender · Custos Decimal',
  'homelab-infra': 'Homelab · Docker · Traefik',
  'pentest-xeon': 'Segurança Ofensiva · Homelab',
  'repo-xeon': 'Merge --no-ff · Push · Sync GitHub',
  'weblab-3d': 'Protótipos 3D · Web Lab',
  cebraspe: 'Crawler · Parser PDF · LLM',
  'orca-dev': 'Contribuição e suporte do Orca',
  frontend: 'Frontend · Claude'
}

const ACCENT_BY_FOLDER: Record<string, string> = {
  fabrica3d: '#6d28d9',
  'qa-fabrica3d': '#7c3aed',
  'frontend-3d': '#0f766e',
  'custos-3d': '#0284c7',
  'homelab-infra': '#475569',
  'pentest-xeon': '#dc2626',
  'repo-xeon': '#0f766e',
  'weblab-3d': '#ea580c',
  cebraspe: '#0891b2',
  'orca-dev': '#0f766e',
  frontend: '#db2777'
}

/** Rótulo do papel: `specialty` viva do CLI vence; a pasta registrada é só fallback. */
export function fullRoleLabelFor(folder: string, specialty?: string): string {
  const live = specialty?.replace(/\s+/g, ' ').trim()
  if (live) return live
  return ROLE_BY_FOLDER[folder] ?? 'Bot do time'
}

export function roleLabelFor(folder: string, specialty?: string): string {
  const full = fullRoleLabelFor(folder, specialty)
  return full.length <= 120 ? full : `${full.slice(0, 119)}…`
}

export function accentForFolder(folder: string): string {
  return ACCENT_BY_FOLDER[folder] ?? '#475569'
}

export function agentEngine(agent: string | null | undefined): 'antigravity' | 'opencode' | 'other' {
  const value = (agent ?? '').trim().toLowerCase()
  if (
    value.startsWith('antigravity') ||
    value === 'gemini' ||
    value.startsWith('gemini/') ||
    value.startsWith('gemini-')
  ) {
    return 'antigravity'
  }
  if (value.startsWith('opencode')) return 'opencode'
  return 'other'
}

const PROVIDER_LABELS: Record<string, string> = {
  'opencode-go': 'OpenCode Go',
  opencode: 'OpenCode',
  antigravity: 'Antigravity',
  gemini: 'Gemini',
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  openrouter: 'OpenRouter'
}

/** `opencode/opencode-go/deepseek-v4.1-flash` -> `OpenCode Go · deepseek-v4.1-flash`. */
function dynamicModelLabel(agent: string): string | null {
  const parts = agent.split('/').filter(Boolean)
  if (parts.length < 2) return null
  const model = parts[parts.length - 1]
  const provider = parts[parts.length - 2]
  const providerLabel =
    PROVIDER_LABELS[provider.toLowerCase()] ??
    provider
      .replace(/[-_]+/g, ' ')
      .split(' ')
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ')
  return `${providerLabel} · ${model}`
}

export function modelLabelFor(agent: string | null | undefined): string {
  const value = (agent ?? '').trim()
  const dynamic = value.includes('/') ? dynamicModelLabel(value) : null
  if (dynamic) return dynamic
  const engine = agentEngine(value)
  if (engine === 'antigravity') return 'Antigravity · modelo não especificado (padrão)'
  if (engine === 'opencode') return 'OpenCode · modelo não especificado (padrão)'
  if (!value) return 'Agente'
  return value.charAt(0).toUpperCase() + value.slice(1)
}

const EXPECTED_OPENCODE_PROVIDER = 'opencode-go'
const EXPECTED_OPENCODE_MODEL = 'deepseek-v4.1-flash'
const FREE_MODEL_MARKERS = ['big-pickle', 'free', 'gratuit', 'no-cost']

function looksLikeFreeModel(provider: string, model: string): boolean {
  const combined = `${provider}/${model}`.toLowerCase()
  if (FREE_MODEL_MARKERS.some((marker) => combined.includes(marker))) return true
  return provider === 'opencode'
}

/**
 * Classifica o modelo real informado pelo host:
 * - `standard`: `provider/model` esperado (ex.: `opencode/opencode-go/deepseek-v4.1-flash`);
 * - `unspecified`: host só informou o motor, sem `provider/model`;
 * - `nonstandard`: modelo gratuito/não esperado (ex.: `opencode/big-pickle`).
 */
export function modelStatusFor(agent: string | null | undefined): ModelStatus {
  const value = (agent ?? '').trim()
  if (!value) return 'unspecified'
  const engine = agentEngine(value)
  const parts = value.split('/').filter(Boolean)
  if (engine === 'opencode') {
    if (!value.includes('/') || parts.length < 2) return 'unspecified'
    const model = (parts[parts.length - 1] ?? '').toLowerCase()
    const provider = (parts[parts.length - 2] ?? '').toLowerCase()
    if (looksLikeFreeModel(provider, model)) return 'nonstandard'
    if (provider === EXPECTED_OPENCODE_PROVIDER && model === EXPECTED_OPENCODE_MODEL) {
      return 'standard'
    }
    return 'nonstandard'
  }
  if (engine === 'antigravity') {
    if (!value.includes('/') || parts.length < 2) return 'unspecified'
    const model = (parts[parts.length - 1] ?? '').toLowerCase()
    const provider = (parts[parts.length - 2] ?? '').toLowerCase()
    return looksLikeFreeModel(provider, model) ? 'nonstandard' : 'standard'
  }
  if (!value.includes('/') || parts.length < 2) return 'standard'
  const model = (parts[parts.length - 1] ?? '').toLowerCase()
  const provider = (parts[parts.length - 2] ?? '').toLowerCase()
  return looksLikeFreeModel(provider, model) ? 'nonstandard' : 'standard'
}

/**
 * O ícone real do agente executor, relativo à raiz do plugin.
 * Agente desconhecido devolve `null` — nunca fingir que é OpenCode.
 */
export function agentIconFor(agent: string | null | undefined): string | null {
  const file = agentIconFile(agent)
  return file ? `assets/agent-icons/${file}` : null
}

/** Códigos de mascote oficiais em ordem estável (usados no fallback determinístico). */
const MASCOT_CODES = [...KNOWN_MASCOTS].sort()

/** Paleta de destaque para bots sem cor explícita (fallback determinístico por hash). */
const ACCENT_PALETTE = [
  '#6d28d9',
  '#0f766e',
  '#0284c7',
  '#dc2626',
  '#ea580c',
  '#db2777',
  '#0891b2',
  '#7c3aed',
  '#16a34a',
  '#ca8a04'
]

function hashKey(value: string): number {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0
  }
  return hash
}

/** Mascote determinístico para o mesmo id/nome (mascotes remotos/novos sem asset). */
export function deterministicMascotFor(key: string): string {
  if (MASCOT_CODES.length === 0) return MASCOT_FALLBACK
  return MASCOT_CODES[hashKey(key) % MASCOT_CODES.length]
}

/** Cor de destaque determinística para o mesmo id/nome (nunca cinza fixo). */
export function deterministicAccentFor(key: string): string {
  return ACCENT_PALETTE[hashKey(key) % ACCENT_PALETTE.length]
}

function sanitizeMascotCode(value: string): string {
  const code = value.replace(/^mascot:/i, '').trim().toUpperCase()
  if (/^[A-Z0-9]{1,8}$/.test(code) && code.length <= MASCOT_MAX_CODE_LENGTH && KNOWN_MASCOTS.has(code)) {
    return code
  }
  return MASCOT_FALLBACK
}

/**
 * Resolve a imagem do bot seguindo a prioridade do Orca:
 * 1. avatar customizado (`upload:`) com o PNG lido;
 * 2. `avatar` mascote;
 * 3. `generatedOverMascot` (rascunho gerado sobre o mascote);
 * 4. só iniciais (fallback).
 */
export function resolveAvatarSource(
  config: { avatar?: string | null; generatedOverMascot?: string | null },
  uploadedDataUrl: string | null,
  folder?: string
): AvatarSource {
  const raw = config.avatar ?? ''
  if (raw.startsWith('upload:')) {
    if (uploadedDataUrl) return { kind: 'data', src: uploadedDataUrl }
  }
  const packaged = folder ? packagedAvatarFor(folder) : null
  if (packaged) return { kind: 'asset', src: packaged }
  const mascot = raw.startsWith('mascot:')
    ? raw
    : config.generatedOverMascot?.startsWith('mascot:')
      ? config.generatedOverMascot
      : null
  if (mascot) {
    const code = sanitizeMascotCode(mascot)
    return { kind: 'asset', src: `assets/bot-mascots/${code}.svg` }
  }
  const folderMascot = folder ? mascotFor(folder) : null
  if (folderMascot) return { kind: 'asset', src: folderMascot }
  return { kind: 'fallback', src: null }
}

interface AvatarCacheEntry {
  key: string
  dataUrl: string | null
}

const avatarCache = new Map<string, AvatarCacheEntry>()

async function readAvatarDataUrl(folder: string, file: string): Promise<string | null> {
  try {
    const stat = await fs.stat(file)
    const key = `${stat.mtimeMs}:${stat.size}`
    const cached = avatarCache.get(folder)
    if (cached && cached.key === key) return cached.dataUrl
    const buffer = await fs.readFile(file)
    let dataUrl: string | null = null
    try {
      dataUrl = pngToDataUrl(buffer, AVATAR_MAX_PX)
    } catch {
      dataUrl = null
    }
    avatarCache.set(folder, { key, dataUrl })
    return dataUrl
  } catch {
    return null
  }
}

/** Lê todos os bots com bot.json em ~/.orca/bots. Falhas de um bot não derrubam os outros. */
export async function loadBotRecords(botsRoot = BOTS_ROOT): Promise<BotFsRecord[]> {
  let entries: string[]
  try {
    entries = await fs.readdir(botsRoot)
  } catch {
    return []
  }
  const records: BotFsRecord[] = []
  await Promise.all(
    entries.map(async (folder) => {
      const dir = path.join(botsRoot, folder)
      const configPath = path.join(dir, 'bot.json')
      let config: Record<string, unknown>
      try {
        const raw = await fs.readFile(configPath, 'utf8')
        config = JSON.parse(raw) as Record<string, unknown>
      } catch {
        return
      }
      const pngPath = path.join(dir, 'avatar.png')
      let mtimeMs: number | null = null
      let size: number | null = null
      try {
        const stat = await fs.stat(pngPath)
        mtimeMs = stat.mtimeMs
        size = stat.size
      } catch {
        mtimeMs = null
      }
      const uploaded = mtimeMs === null ? null : await readAvatarDataUrl(folder, pngPath)
      const avatarRaw = typeof config.avatar === 'string' ? config.avatar : null
      const generated =
        typeof config.generatedOverMascot === 'string' ? config.generatedOverMascot : null
      const id = typeof config.id === 'string' ? config.id : folder
      const name = typeof config.name === 'string' ? config.name : folder
      if (isIgnoredBot({ name, id, folder })) return
      const canonicalFolder = folderForBot(id, name) ?? folder
      const avatar = resolveAvatarSource(
        { avatar: avatarRaw, generatedOverMascot: generated },
        uploaded,
        canonicalFolder
      )
      records.push({
        folder: canonicalFolder,
        id,
        name,
        agent: typeof config.agent === 'string' ? config.agent : 'other',
        avatarRaw,
        avatarColor: typeof config.avatarColor === 'string' ? config.avatarColor : null,
        generatedOverMascot: generated,
        avatarRevision: typeof config.avatarRevision === 'number' ? config.avatarRevision : null,
        avatarPngPath: mtimeMs === null ? null : pngPath,
        avatarMtimeMs: mtimeMs,
        avatarSize: size,
        avatar
      })
    })
  )
  records.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  return records
}

function recordFromMeta(meta: BotMeta): BotFsRecord {
  const known = folderForBot(meta.id, meta.name)
  const slug = normalizeBotKey(meta.name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const folder = known ?? (slug || 'bot')
  const name = meta.name || known || folder
  const avatarRaw = meta.avatar?.trim() ? meta.avatar.trim() : null
  const hashKeyValue = (meta.id || meta.name || folder).trim().toLowerCase()
  let avatar = resolveAvatarSource({ avatar: avatarRaw }, null, known ?? undefined)
  // Bot remoto/novo sem pasta local e sem asset empacotado: mascote determinístico,
  // nunca iniciais no cinza fixo.
  if (avatar.kind === 'fallback') {
    avatar = {
      kind: 'asset',
      src: `assets/bot-mascots/${deterministicMascotFor(hashKeyValue)}.svg`
    }
  }
  const knownAccent = known ? ACCENT_BY_FOLDER[known] : undefined
  const avatarColor =
    (meta.avatarColor?.trim() || null) ?? knownAccent ?? deterministicAccentFor(hashKeyValue)
  return {
    folder,
    id: meta.id || folder,
    name,
    agent: meta.agent || 'other',
    avatarRaw,
    avatarColor,
    generatedOverMascot: null,
    avatarRevision: null,
    avatarPngPath: null,
    avatarMtimeMs: null,
    avatarSize: null,
    avatar,
    ...(meta.specialty?.trim() ? { fullRoleLabel: fullRoleLabelFor(folder, meta.specialty) } : {})
  }
}

export interface MergeBotRecordsOptions {
  /**
   * `true` quando `orca bot list` respondeu com sucesso (mesmo que com lista vazia).
   * Nesse caso o disco serve só para enriquecer os bots que existem no CLI; bots que só
   * existem em `~/.orca/bots/` (zumbis/internos) nunca entram.
   * `false` faz o disco virar fallback total (sem os bots internos ignorados).
   */
  botListOk?: boolean
  /** Registros lidos de `~/.orca/bots` no host remoto (SSH), usados só por bots `ssh`. */
  remoteRecords?: BotFsRecord[]
}

/**
 * Junta bots lidos do disco com os que existem no CLI (ex.: o Xeon visto do Windows).
 *
 * - Com `botListOk`, os bots do CLI são a fonte da verdade: o disco só enriquece (avatar,
 *   pasta, papel) os bots que casam por id e depois por nome. Nenhum bot exclusivo do
 *   disco é adicionado, o que elimina zumbis como `unreviewed-agent-work`.
 * - Sem `botListOk` (CLI falhou por completo), usa o disco como fallback, ignorando os
 *   bots internos e sem inventar escopo remoto (quem monta o snapshot os marca `local`).
 * - Bots locais (`hostKind !== 'ssh'`) usam exclusivamente o disco local. Bots `ssh` sem
 *   registro local caem em `remoteRecords` (id e depois nome normalizado), cujo avatar
 *   real em `data:` URL vence os assets empacotados e mascotes.
 */
export function mergeBotRecords(
  records: BotFsRecord[],
  botMeta: BotMeta[],
  options: MergeBotRecordsOptions = {}
): BotFsRecord[] {
  const usableDisk = records.filter((record) => !isIgnoredBot(record))
  const usableRemote = (options.remoteRecords ?? []).filter((record) => !isIgnoredBot(record))
  const metas = botMeta.filter((meta) => !isIgnoredBot(meta))
  const botListOk = options.botListOk ?? metas.length > 0

  if (!botListOk) {
    const fallback = [...usableDisk]
    fallback.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    return fallback
  }

  const indexRecords = (list: BotFsRecord[]) => {
    const byId = new Map<string, BotFsRecord>()
    const byName = new Map<string, BotFsRecord>()
    for (const record of list) {
      const idKey = normalizeBotKey(record.id)
      const nameKey = normalizeBotKey(record.name)
      if (idKey && !byId.has(idKey)) byId.set(idKey, record)
      if (nameKey && !byName.has(nameKey)) byName.set(nameKey, record)
    }
    return { byId, byName }
  }
  const diskIndex = indexRecords(usableDisk)
  const remoteIndex = indexRecords(usableRemote)
  const pick = (index: ReturnType<typeof indexRecords>, idKey: string, nameKey: string) =>
    (idKey ? index.byId.get(idKey) : undefined) ??
    (nameKey ? index.byName.get(nameKey) : undefined)

  const usedDisk = new Set<BotFsRecord>()
  const usedRemote = new Set<BotFsRecord>()
  const merged: BotFsRecord[] = []
  for (const meta of metas) {
    if (!meta?.id && !meta?.name) continue
    const idKey = normalizeBotKey(meta.id)
    const nameKey = normalizeBotKey(meta.name)
    let source = pick(diskIndex, idKey, nameKey)
    let fromRemote = false
    if (source && usedDisk.has(source)) source = undefined
    if (!source && meta.hostKind === 'ssh') {
      const remote = pick(remoteIndex, idKey, nameKey)
      if (remote && !usedRemote.has(remote)) {
        source = remote
        fromRemote = true
      }
    }
    if (source) {
      if (fromRemote) usedRemote.add(source)
      else usedDisk.add(source)
      // Mesmo com o bot no disco, o motor vivo do CLI (`bot list --json`) vence um
      // `bot.json` antigo — é o que mantém papel/motor/avatar corretos para quem baixa o plugin.
      const liveAgent = (meta.agent ?? '').trim()
      const liveAvatar = (meta.avatar ?? '').trim()
      const liveAvatarColor = (meta.avatarColor ?? '').trim()
      const enriched: BotFsRecord = {
        ...source,
        ...(liveAgent ? { agent: liveAgent } : {}),
        ...(liveAvatarColor && !source.avatarColor ? { avatarColor: liveAvatarColor } : {})
      }
      if (liveAvatar && source.avatar.kind === 'fallback') {
        const resolved = resolveAvatarSource({ avatar: liveAvatar }, null, undefined)
        if (resolved.kind !== 'fallback') {
          enriched.avatar = resolved
          enriched.avatarRaw = liveAvatar
        }
      }
      merged.push(enriched)
      continue
    }
    merged.push(recordFromMeta(meta))
  }
  merged.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  return merged
}
