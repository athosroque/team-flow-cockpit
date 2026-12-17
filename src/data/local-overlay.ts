// Overlay local opcional: permite customizar papéis, cores, estágios, avatares e rótulos
// sem embutir dados pessoais no repositório. Desligado por padrão (só lê do disco quando
// `localOverlayPath` é preenchido explicitamente); ausência/erro é ignorado silenciosamente.
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { pngToDataUrl } from './png'
import { normalizeBotKey } from './bot-registry'
import type { BotFsRecord, LocalOverlay } from '../types'

export const LOCAL_OVERLAY_FILENAME = 'team-flow-cockpit.local.json'
export const LOCAL_OVERLAY_MAX_AVATAR_PX = 64

export function defaultLocalOverlayPath(homeDir: string = os.homedir()): string {
  return path.join(homeDir, '.orca', LOCAL_OVERLAY_FILENAME)
}

/**
 * Expande `~`, `~/...` e `~\...` com `os.homedir()` + `path.join()` de forma segura
 * em Windows, macOS e Linux.
 */
export function expandHomePath(
  rawPath: string | null | undefined,
  homeDir: string = os.homedir()
): string {
  const trimmed = (rawPath ?? '').trim()
  if (!trimmed) return ''
  if (trimmed === '~') return homeDir
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    const rest = trimmed
      .slice(2)
      .split(/[/\\]+/)
      .filter(Boolean)
    return rest.length > 0 ? path.join(homeDir, ...rest) : homeDir
  }
  return trimmed
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function numberInRangeOf(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : undefined
}

function stringMapOf(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const out: Record<string, string> = {}
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof key !== 'string' || !key.trim() || typeof raw !== 'string') continue
    const clean = raw.trim()
    if (clean) out[key.trim()] = clean
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export interface ParseLocalOverlayOptions {
  /** Diretório base para resolver caminhos relativos de `botAvatars`. */
  baseDir?: string
  /** Injeção opcional de leitura de arquivo PNG para os avatares locais. */
  readAvatarFile?: (filePath: string) => Promise<Buffer | Uint8Array | null>
  /** Injeção opcional de conversão de avatar (substitui `readAvatarFile` + `pngToDataUrl`). */
  avatarDataUrl?: (filePath: string, maxPx: number) => Promise<string | null>
  /** Maior lado do thumbnail do avatar local (padrão 64 px). */
  maxAvatarPx?: number
}

export interface LoadLocalOverlayOptions extends ParseLocalOverlayOptions {
  /** Caminho explícito do JSON de overlay; quando vazio/ausente o overlay fica desligado (não lê disco). */
  configPath?: string | null
  homeDir?: string
  /** Injeção opcional de leitura do JSON (retorna `null`/lança quando não existe). */
  readTextFile?: (filePath: string) => Promise<string | null>
}

async function resolveBotAvatars(
  raw: Record<string, string> | undefined,
  options: ParseLocalOverlayOptions,
  homeDir: string = os.homedir()
): Promise<Record<string, string> | undefined> {
  if (!raw) return undefined
  const baseDir = options.baseDir ?? process.cwd()
  const maxPx = options.maxAvatarPx ?? LOCAL_OVERLAY_MAX_AVATAR_PX
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    const expanded = expandHomePath(value, homeDir)
    const filePath = path.isAbsolute(expanded) ? expanded : path.resolve(baseDir, expanded)
    try {
      let dataUrl: string | null = null
      if (options.avatarDataUrl) {
        dataUrl = await options.avatarDataUrl(filePath, maxPx)
      } else {
        const buffer = options.readAvatarFile
          ? await options.readAvatarFile(filePath)
          : await fs.readFile(filePath)
        if (buffer) dataUrl = pngToDataUrl(buffer, maxPx)
      }
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png;base64,')) {
        out[key] = dataUrl
      }
    } catch {
      // Avatar inválido/ausente é simplesmente ignorado.
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** Normaliza um objeto JSON de overlay já parseado, sem lançar erro para campos inválidos. */
export async function parseLocalOverlay(
  raw: unknown,
  options: ParseLocalOverlayOptions = {}
): Promise<LocalOverlay> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const source = raw as Record<string, unknown>
  const botRoles = stringMapOf(source.botRoles)
  const botAccents = stringMapOf(source.botAccents)
  const botStages = stringMapOf(source.botStages)
  const stageLabels = stringMapOf(source.stageLabels)
  const botAvatars = await resolveBotAvatars(stringMapOf(source.botAvatars), options)
  const remoteLabel = textOf(source.remoteLabel)
  const targetEnvironment = textOf(source.targetEnvironment)
  const ownerName = textOf(source.ownerName)
  const memoryWarnPct = numberInRangeOf(source.memoryWarnPct, 50, 95)
  const parsedMemoryDangerPct = numberInRangeOf(source.memoryDangerPct, 60, 99)
  const memoryDangerPct =
    memoryWarnPct != null &&
    parsedMemoryDangerPct != null &&
    parsedMemoryDangerPct <= memoryWarnPct
      ? undefined
      : parsedMemoryDangerPct
  const staleOutputSeconds = numberInRangeOf(source.staleOutputSeconds, 30, 1800)
  return {
    ...(botRoles ? { botRoles } : {}),
    ...(botAccents ? { botAccents } : {}),
    ...(botStages ? { botStages } : {}),
    ...(stageLabels ? { stageLabels } : {}),
    ...(botAvatars ? { botAvatars } : {}),
    ...(remoteLabel ? { remoteLabel } : {}),
    ...(targetEnvironment ? { targetEnvironment } : {}),
    ...(ownerName ? { ownerName } : {}),
    ...(memoryWarnPct != null ? { memoryWarnPct } : {}),
    ...(memoryDangerPct != null ? { memoryDangerPct } : {}),
    ...(staleOutputSeconds != null ? { staleOutputSeconds } : {})
  }
}

/**
 * Carrega o overlay local opcional apenas quando `configPath` é explicitamente preenchido.
 * Quando vazio/ausente, retorna `{}` sem acessar o disco. Expande `~` cross-OS e nunca lança.
 */
export async function loadLocalOverlay(
  options: LoadLocalOverlayOptions = {}
): Promise<LocalOverlay> {
  try {
    const explicit = (options.configPath ?? '').trim()
    if (!explicit) return {}
    const filePath = expandHomePath(explicit, options.homeDir)
    const text = options.readTextFile
      ? await options.readTextFile(filePath)
      : await fs.readFile(filePath, 'utf8')
    if (!text) return {}
    const parsed: unknown = JSON.parse(text)
    return await parseLocalOverlay(parsed, {
      ...options,
      baseDir: options.baseDir ?? path.dirname(filePath)
    })
  } catch {
    return {}
  }
}

/** Busca um valor em mapa de overlay por chaves candidatas (case-insensitive). */
export function overlayLookup(
  map: Record<string, string> | undefined,
  keys: readonly (string | null | undefined)[]
): string | undefined {
  if (!map) return undefined
  for (const rawKey of keys) {
    const key = normalizeBotKey(rawKey)
    if (!key) continue
    for (const [candidate, value] of Object.entries(map)) {
      if (normalizeBotKey(candidate) === key && value.trim()) return value.trim()
    }
  }
  return undefined
}

/** Aplica `botRoles`, `botAccents` e `botAvatars` de um overlay a um registro de bot. */
export function applyOverlayToBotRecord(
  record: BotFsRecord,
  overlay: LocalOverlay | undefined
): BotFsRecord {
  if (!overlay) return record
  const keys = [record.folder, record.id, record.name]
  const role = overlayLookup(overlay.botRoles, keys)
  const accent = overlayLookup(overlay.botAccents, keys)
  const avatar = overlayLookup(overlay.botAvatars, keys)
  if (!role && !accent && !avatar) return record
  return {
    ...record,
    ...(role ? { fullRoleLabel: role } : {}),
    ...(accent ? { avatarColor: accent } : {}),
    ...(avatar && avatar.startsWith('data:image/')
      ? { avatar: { kind: 'data', src: avatar } }
      : {})
  }
}

/** Aplica o overlay a todos os registros de bots, preservando ordem e demais campos. */
export function applyOverlayToBotRecords(
  records: readonly BotFsRecord[],
  overlay: LocalOverlay | undefined
): BotFsRecord[] {
  if (!overlay) return [...records]
  return records.map((record) => applyOverlayToBotRecord(record, overlay))
}
