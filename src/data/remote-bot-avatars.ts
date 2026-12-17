// Leitor backend dos avatares reais dos bots do host remoto (~/.orca/bots via SSH).
// Usa `ssh.exe` explícito no Windows, cache em memória por ambiente com TTL de 120s e
// cache-busting incremental: metadados em 1 chamada SSH e PNG só para avatares novos/alterados.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fullRoleLabelFor, isIgnoredBot, resolveAvatarSource } from './bot-fs-reader'
import { pngToDataUrl } from './png'
import type { BotFsRecord } from '../types'

const WINDOWS_SSH = 'C:\\Windows\\System32\\OpenSSH\\ssh.exe'
const LOCAL_TARGETS = new Set(['', 'local'])
const AVATAR_MAX_PX = 64
const MAX_BUFFER = 32 * 1024 * 1024
const MAX_CACHED_AVATARS = 128
const SAFE_REMOTE_FOLDER = /^[A-Za-z0-9._-]+$/

/** TTL do cache de metadados/avatares remotos (alinhado ao TTL de `botList`). */
export const REMOTE_CACHE_TTL_MS = 120_000
/** Timeout curto da execução SSH para nunca travar o polling do painel. */
export const REMOTE_SSH_TIMEOUT_MS = 6_000

const NODE_METADATA_SCRIPT = `
const fs = require('fs');
const path = require('path');
const os = require('os');
const root = path.join(os.homedir(), '.orca', 'bots');
let dirs = [];
try { dirs = fs.readdirSync(root); } catch (error) { dirs = []; }
const out = [];
for (const folder of dirs) {
  const dir = path.join(root, folder);
  let config;
  try { config = JSON.parse(fs.readFileSync(path.join(dir, 'bot.json'), 'utf8')); } catch (error) { continue; }
  if (!config || typeof config !== 'object' || Array.isArray(config)) continue;
  let mtimeMs = null;
  let size = null;
  try {
    const stats = fs.statSync(path.join(dir, 'avatar.png'));
    if (stats.isFile()) { mtimeMs = stats.mtimeMs; size = stats.size; }
  } catch (error) {}
  const text = (key) => (typeof config[key] === 'string' ? config[key] : null);
  const launch = config.launch && typeof config.launch === 'object' && !Array.isArray(config.launch) ? config.launch : null;
  const launchModelRaw = launch ? launch.model : null;
  const launchModel = typeof launchModelRaw === 'string' && launchModelRaw.trim() ? launchModelRaw.trim() : null;
  const launchOptions = launch && launch.options && typeof launch.options === 'object' && !Array.isArray(launch.options) ? launch.options : null;
  const effortRaw = launchOptions ? launchOptions.effort : null;
  const launchEffort = typeof effortRaw === 'string' && effortRaw.trim() ? effortRaw.trim() : (typeof effortRaw === 'number' && Number.isFinite(effortRaw) ? String(effortRaw) : null);
  const revision = config.avatarRevision;
  out.push({
    folder,
    id: text('id'),
    name: text('name'),
    agent: text('agent'),
    avatar: text('avatar'),
    avatarColor: text('avatarColor'),
    avatarRevision: typeof revision === 'number' && Number.isFinite(revision) ? revision : null,
    specialty: text('specialty'),
    generatedOverMascot: text('generatedOverMascot'),
    launchModel,
    launchEffort,
    mtimeMs,
    size
  });
}
process.stdout.write(JSON.stringify(out));
`.trim()

const PYTHON_METADATA_SCRIPT = `
import os, json, sys
root = os.path.join(os.path.expanduser('~'), '.orca', 'bots')
try:
    dirs = os.listdir(root)
except Exception:
    dirs = []
out = []
for folder in dirs:
    directory = os.path.join(root, folder)
    try:
        with open(os.path.join(directory, 'bot.json'), 'r', encoding='utf-8') as handle:
            config = json.load(handle)
    except Exception:
        continue
    if not isinstance(config, dict):
        continue
    mtime = None
    size = None
    try:
        png_path = os.path.join(directory, 'avatar.png')
        stats = os.stat(png_path)
        if os.path.isfile(png_path):
            mtime = stats.st_mtime * 1000.0
            size = stats.st_size
    except Exception:
        pass
    def text(key):
        value = config.get(key)
        return value if isinstance(value, str) else None
    launch = config.get('launch')
    if not isinstance(launch, dict):
        launch = {}
    launch_model = launch.get('model')
    launch_model = launch_model.strip() if isinstance(launch_model, str) and launch_model.strip() else None
    launch_options = launch.get('options')
    if not isinstance(launch_options, dict):
        launch_options = {}
    launch_effort = launch_options.get('effort')
    if isinstance(launch_effort, str):
        launch_effort = launch_effort.strip() or None
    elif isinstance(launch_effort, (int, float)) and not isinstance(launch_effort, bool):
        launch_effort = str(launch_effort)
    else:
        launch_effort = None
    revision = config.get('avatarRevision')
    if isinstance(revision, bool) or not isinstance(revision, (int, float)):
        revision = None
    out.append({
        'folder': folder,
        'id': text('id'),
        'name': text('name'),
        'agent': text('agent'),
        'avatar': text('avatar'),
        'avatarColor': text('avatarColor'),
        'avatarRevision': revision,
        'specialty': text('specialty'),
        'generatedOverMascot': text('generatedOverMascot'),
        'launchModel': launch_model,
        'launchEffort': launch_effort,
        'mtimeMs': mtime,
        'size': size,
    })
sys.stdout.write(json.dumps(out))
`.trim()

const NODE_AVATAR_SCRIPT = `
const fs = require('fs');
const path = require('path');
const os = require('os');
const payload = process.argv[1] || '';
const folders = JSON.parse(Buffer.from(payload, 'base64').toString('utf8'));
const root = path.join(os.homedir(), '.orca', 'bots');
const out = [];
for (const folder of folders) {
  if (typeof folder !== 'string' || !folder || folder === '.' || folder === '..') continue;
  if (folder.includes('/') || folder.includes(String.fromCharCode(92))) continue;
  try {
    const data = fs.readFileSync(path.join(root, folder, 'avatar.png'));
    out.push({ folder, data: data.toString('base64') });
  } catch (error) {}
}
process.stdout.write(JSON.stringify(out));
`.trim()

const PYTHON_AVATAR_SCRIPT = `
import os, json, sys, base64
payload = sys.argv[1] if len(sys.argv) > 1 else ''
folders = json.loads(base64.b64decode(payload).decode('utf-8'))
root = os.path.join(os.path.expanduser('~'), '.orca', 'bots')
out = []
for folder in folders:
    if not isinstance(folder, str) or not folder or folder in ('.', '..'):
        continue
    if '/' in folder or chr(92) in folder:
        continue
    try:
        with open(os.path.join(root, folder, 'avatar.png'), 'rb') as handle:
            data = handle.read()
        out.append({'folder': folder, 'data': base64.b64encode(data).decode('ascii')})
    except Exception:
        pass
sys.stdout.write(json.dumps(out))
`.trim()

export interface RemoteBotMetadataEntry {
  folder: string
  id: string | null
  name: string | null
  agent: string | null
  avatar: string | null
  avatarColor: string | null
  avatarRevision: number | null
  specialty: string | null
  generatedOverMascot: string | null
  launchModel: string | null
  launchEffort: string | null
  mtimeMs: number | null
  size: number | null
}

export interface RemoteAvatarPayload {
  folder: string
  data: string
}

interface AvatarCacheEntry {
  key: string
  dataUrl: string | null
}

interface RemoteEnvironmentCache {
  fetchedAt: number
  records: BotFsRecord[]
  avatars: Map<string, AvatarCacheEntry>
}

export interface RemoteAvatarErrorInfo {
  target: string
  stage: 'metadata' | 'avatars'
  message: string
}

export interface LoadRemoteBotRecordsOptions {
  force?: boolean
  execFile?: typeof execFile
  platform?: NodeJS.Platform
  now?: () => number
  sshCommand?: string
  timeoutMs?: number
  /** Diagnóstico opcional de falha SSH; nunca lança e preserva o fallback para o cache válido. */
  onError?: (info: RemoteAvatarErrorInfo) => void
}

const remoteEnvironmentCache = new Map<string, RemoteEnvironmentCache>()
const inflight = new Map<string, Promise<BotFsRecord[]>>()
const latestRequestByTarget = new Map<string, number>()
let cacheGeneration = 0
let requestSequence = 0

/**
 * Executável do SSH: caminho absoluto do OpenSSH no Windows quando ele existe no disco;
 * caso contrário cai em `ssh.exe`/`ssh` resolvidos pelo PATH.
 */
export function remoteSshExecutable(
  platform: NodeJS.Platform = process.platform,
  exists: (candidate: string) => boolean = existsSync
): string {
  if (platform !== 'win32') return 'ssh'
  try {
    if (exists(WINDOWS_SSH)) return WINDOWS_SSH
  } catch {
    // Falha ao consultar o disco: segue com o binário do PATH.
  }
  return 'ssh.exe'
}

/** Alvo SSH seguro: nunca pode começar com `-` (flag injetada) nem conter espaços/controle. */
export function isSafeSshTarget(target: string | null | undefined): boolean {
  const value = (target ?? '').trim()
  if (!value || value.startsWith('-')) return false
  return !/[\s\u0000-\u001f\u007f]/.test(value)
}

/** Limpa todo o cache em memória e invalida respostas SSH ainda em voo (usado pelos testes). */
export function clearRemoteBotAvatarCache(): void {
  cacheGeneration += 1
  remoteEnvironmentCache.clear()
  inflight.clear()
  latestRequestByTarget.clear()
}

function remoteTargetEnabled(targetEnvironment: string | null | undefined): boolean {
  const target = (targetEnvironment ?? '').trim().toLowerCase()
  return !LOCAL_TARGETS.has(target)
}

function isSafeRemoteFolder(folder: string): boolean {
  return (
    folder !== '.' &&
    folder !== '..' &&
    SAFE_REMOTE_FOLDER.test(folder)
  )
}

function buildRemoteCommand(
  nodeScript: string,
  pythonScript: string,
  payloadBase64?: string
): string {
  const nodeEncoded = Buffer.from(nodeScript, 'utf8').toString('base64')
  const pythonEncoded = Buffer.from(pythonScript, 'utf8').toString('base64')
  const payloadArg = payloadBase64 ? ` ${payloadBase64}` : ''
  return `sh -c 'if command -v node >/dev/null 2>&1; then node -e "$(printf %s ${nodeEncoded} | base64 -d)"${payloadArg}; elif command -v python3 >/dev/null 2>&1; then python3 -c "$(printf %s ${pythonEncoded} | base64 -d)"${payloadArg}; else exit 1; fi'`
}

function runSsh(
  execFileImpl: typeof execFile,
  sshCommand: string,
  target: string,
  command: string,
  timeoutMs: number
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!isSafeSshTarget(target)) {
      reject(new Error('alvo SSH inválido'))
      return
    }
    try {
      execFileImpl(
        sshCommand,
        ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=4', target, command],
        {
          timeout: timeoutMs,
          maxBuffer: MAX_BUFFER,
          windowsHide: true,
          shell: false,
          encoding: 'utf8'
        },
        (error, stdout) => {
          if (error) {
            reject(error)
            return
          }
          resolve(typeof stdout === 'string' ? stdout : Buffer.from(stdout ?? '').toString('utf8'))
        }
      )
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)))
    }
  })
}

function errorMessageOf(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim()
  const text = String(error ?? '').trim()
  return text || 'erro desconhecido'
}

function notifyRemoteAvatarError(
  handler: ((info: RemoteAvatarErrorInfo) => void) | undefined,
  info: RemoteAvatarErrorInfo
): void {
  if (!handler) return
  try {
    handler(info)
  } catch {
    // Callback de diagnóstico nunca pode derrubar o fallback silencioso de cache.
  }
}

function arrayFromParsed(parsed: unknown): unknown[] | null {
  if (Array.isArray(parsed)) return parsed
  if (parsed && typeof parsed === 'object') {
    const bots = (parsed as { bots?: unknown }).bots
    if (Array.isArray(bots)) return bots
  }
  return null
}

function scanJsonCandidates(text: string): unknown[] {
  const values: unknown[] = []
  let index = 0
  while (index < text.length) {
    const char = text[index]
    if (char !== '{' && char !== '[') {
      index += 1
      continue
    }
    let depth = 0
    let inString = false
    let escaped = false
    let end = -1
    for (let cursor = index; cursor < text.length; cursor += 1) {
      const current = text[cursor]
      if (inString) {
        if (escaped) escaped = false
        else if (current === '\\') escaped = true
        else if (current === '"') inString = false
        continue
      }
      if (current === '"') {
        inString = true
        continue
      }
      if (current === '{' || current === '[') depth += 1
      else if (current === '}' || current === ']') {
        depth -= 1
        if (depth === 0) {
          end = cursor
          break
        }
      }
    }
    if (end < 0) {
      index += 1
      continue
    }
    try {
      values.push(JSON.parse(text.slice(index, end + 1)))
      index = end + 1
    } catch {
      index += 1
    }
  }
  return values
}

function parseJsonArray(stdout: string): unknown[] {
  const text = (stdout ?? '').replace(/^\uFEFF/, '').trim()
  if (!text) return []
  try {
    const direct = arrayFromParsed(JSON.parse(text) as unknown)
    if (direct) return direct
  } catch {
    // Banners/MOTD do SSH podem preceder o JSON: tenta extrair candidatos abaixo.
  }
  const candidates = scanJsonCandidates(text)
  const arrays = candidates.filter(
    (value): value is unknown[] => Array.isArray(value)
  )
  if (arrays.length > 0) return arrays[arrays.length - 1]
  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    const bots = arrayFromParsed(candidates[index])
    if (bots) return bots
  }
  throw new Error('resposta remota não é uma lista JSON')
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Normaliza a saída JSON do passo 1 (bot.json + stat de avatar.png do host remoto). */
export function parseRemoteBotMetadata(stdout: string): RemoteBotMetadataEntry[] {
  const entries: RemoteBotMetadataEntry[] = []
  for (const item of parseJsonArray(stdout)) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Record<string, unknown>
    const folder = typeof raw.folder === 'string' ? raw.folder.trim() : ''
    if (!folder) continue
    const textOf = (key: string): string | null =>
      typeof raw[key] === 'string' ? (raw[key] as string) : null
    const nonEmptyText = (value: unknown): string | null =>
      typeof value === 'string' && value.trim() ? value.trim() : null
    const nestedLaunch =
      raw.launch && typeof raw.launch === 'object' && !Array.isArray(raw.launch)
        ? (raw.launch as Record<string, unknown>)
        : null
    const nestedOptions =
      nestedLaunch?.options &&
      typeof nestedLaunch.options === 'object' &&
      !Array.isArray(nestedLaunch.options)
        ? (nestedLaunch.options as Record<string, unknown>)
        : null
    const effortRaw = nestedOptions?.effort
    const nestedEffort =
      typeof effortRaw === 'string'
        ? nonEmptyText(effortRaw)
        : typeof effortRaw === 'number' && Number.isFinite(effortRaw)
          ? String(effortRaw)
          : null
    entries.push({
      folder,
      id: textOf('id'),
      name: textOf('name'),
      agent: textOf('agent'),
      avatar: textOf('avatar'),
      avatarColor: textOf('avatarColor'),
      avatarRevision: numberOrNull(raw.avatarRevision),
      specialty: textOf('specialty'),
      generatedOverMascot: textOf('generatedOverMascot'),
      launchModel: nonEmptyText(raw.launchModel) ?? nonEmptyText(nestedLaunch?.model),
      launchEffort: nonEmptyText(raw.launchEffort) ?? nestedEffort,
      mtimeMs: numberOrNull(raw.mtimeMs),
      size: numberOrNull(raw.size)
    })
  }
  return entries
}

/** Normaliza a saída JSON do passo 2 (PNGs alterados em base64). */
export function parseRemoteAvatarPayload(stdout: string): RemoteAvatarPayload[] {
  const payloads: RemoteAvatarPayload[] = []
  for (const item of parseJsonArray(stdout)) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Record<string, unknown>
    const folder = typeof raw.folder === 'string' ? raw.folder.trim() : ''
    const data = typeof raw.data === 'string' ? raw.data : ''
    if (!folder || !data) continue
    payloads.push({ folder, data })
  }
  return payloads
}

function avatarCacheKey(entry: RemoteBotMetadataEntry): string {
  return [
    entry.folder,
    entry.avatar ?? '',
    entry.avatarRevision ?? '',
    entry.mtimeMs ?? '',
    entry.size ?? ''
  ].join('\u0000')
}

async function fetchRemoteAvatars(
  execFileImpl: typeof execFile,
  sshCommand: string,
  target: string,
  folders: string[],
  timeoutMs: number
): Promise<Map<string, string>> {
  const payloadBase64 = Buffer.from(JSON.stringify(folders), 'utf8').toString('base64')
  const command = buildRemoteCommand(NODE_AVATAR_SCRIPT, PYTHON_AVATAR_SCRIPT, payloadBase64)
  const stdout = await runSsh(execFileImpl, sshCommand, target, command, timeoutMs)
  const map = new Map<string, string>()
  for (const payload of parseRemoteAvatarPayload(stdout)) {
    map.set(payload.folder, payload.data)
  }
  return map
}

function buildRemoteRecords(
  entries: RemoteBotMetadataEntry[],
  avatars: Map<string, AvatarCacheEntry>
): BotFsRecord[] {
  const records: BotFsRecord[] = []
  for (const entry of entries) {
    const id = entry.id ?? entry.folder
    const name = entry.name ?? entry.folder
    if (isIgnoredBot({ name, id, folder: entry.folder })) continue
    const canonicalFolder = entry.folder
    const uploadedDataUrl = avatars.get(entry.folder)?.dataUrl ?? null
    const avatar = resolveAvatarSource(
      { avatar: entry.avatar, generatedOverMascot: entry.generatedOverMascot },
      uploadedDataUrl,
      canonicalFolder
    )
    const agent = entry.agent?.trim() || 'other'
    records.push({
      folder: canonicalFolder,
      id,
      name,
      agent,
      rawAgent: agent,
      ...(entry.launchModel ? { launchModel: entry.launchModel } : {}),
      ...(entry.launchEffort ? { launchEffort: entry.launchEffort } : {}),
      avatarRaw: entry.avatar,
      avatarColor: entry.avatarColor,
      generatedOverMascot: entry.generatedOverMascot,
      avatarRevision: entry.avatarRevision,
      avatarPngPath: null,
      avatarMtimeMs: entry.mtimeMs,
      avatarSize: entry.size,
      avatar,
      ...(entry.specialty?.trim()
        ? { fullRoleLabel: fullRoleLabelFor(canonicalFolder, entry.specialty) }
        : {})
    })
  }
  records.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  return records
}

async function refreshRemoteBotRecords(
  target: string,
  options: LoadRemoteBotRecordsOptions,
  cached: RemoteEnvironmentCache | undefined,
  now: () => number,
  generation: number,
  requestId: number
): Promise<BotFsRecord[]> {
  const execFileImpl = options.execFile ?? execFile
  const sshCommand = options.sshCommand ?? remoteSshExecutable(options.platform)
  const timeoutMs = options.timeoutMs ?? REMOTE_SSH_TIMEOUT_MS
  const canCommit = (): boolean =>
    generation === cacheGeneration && latestRequestByTarget.get(target) === requestId
  try {
    const metadataCommand = buildRemoteCommand(NODE_METADATA_SCRIPT, PYTHON_METADATA_SCRIPT)
    const metadataStdout = await runSsh(execFileImpl, sshCommand, target, metadataCommand, timeoutMs)
    const entries = parseRemoteBotMetadata(metadataStdout)
    const previousAvatars = cached?.avatars ?? new Map<string, AvatarCacheEntry>()
    const nextAvatars = new Map<string, AvatarCacheEntry>()
    const keysByFolder = new Map<string, string>()
    const toFetch: string[] = []

    for (const entry of entries) {
      const id = entry.id ?? entry.folder
      const name = entry.name ?? entry.folder
      if (isIgnoredBot({ name, id, folder: entry.folder })) continue
      if (entry.mtimeMs === null || !isSafeRemoteFolder(entry.folder)) continue
      const key = avatarCacheKey(entry)
      keysByFolder.set(entry.folder, key)
      const previous = previousAvatars.get(entry.folder)
      if (previous && previous.key === key) {
        nextAvatars.set(entry.folder, previous)
      } else {
        toFetch.push(entry.folder)
      }
    }

    const recordAvatars = new Map<string, AvatarCacheEntry>(nextAvatars)
    if (toFetch.length > 0) {
      let fetched = new Map<string, string>()
      let avatarFetchFailed = false
      try {
        fetched = await fetchRemoteAvatars(
          execFileImpl,
          sshCommand,
          target,
          toFetch,
          timeoutMs
        )
      } catch (error) {
        avatarFetchFailed = true
        notifyRemoteAvatarError(options.onError, {
          target,
          stage: 'avatars',
          message: errorMessageOf(error)
        })
      }
      for (const folder of toFetch) {
        const key = keysByFolder.get(folder) as string
        const encoded = fetched.get(folder)
        if (encoded) {
          let dataUrl: string | null = null
          try {
            dataUrl = pngToDataUrl(Buffer.from(encoded, 'base64'), AVATAR_MAX_PX)
          } catch {
            dataUrl = null
          }
          const entry: AvatarCacheEntry = { key, dataUrl }
          nextAvatars.set(folder, entry)
          recordAvatars.set(folder, entry)
        } else if (avatarFetchFailed) {
          // Metadados novos preservados; avatar antigo (se houver) segue só para exibição
          // e a pasta permanece fora do cache de avatares para nova tentativa no próximo ciclo.
          const previous = previousAvatars.get(folder)
          if (previous) recordAvatars.set(folder, previous)
        } else {
          const entry: AvatarCacheEntry = { key, dataUrl: null }
          nextAvatars.set(folder, entry)
          recordAvatars.set(folder, entry)
        }
      }
    }

    if (nextAvatars.size > MAX_CACHED_AVATARS) {
      for (const folder of [...nextAvatars.keys()]) {
        if (nextAvatars.size <= MAX_CACHED_AVATARS) break
        nextAvatars.delete(folder)
      }
    }
    if (recordAvatars.size > MAX_CACHED_AVATARS) {
      for (const folder of [...recordAvatars.keys()]) {
        if (recordAvatars.size <= MAX_CACHED_AVATARS) break
        recordAvatars.delete(folder)
      }
    }

    const records = buildRemoteRecords(entries, recordAvatars)
    if (canCommit()) {
      remoteEnvironmentCache.set(target, {
        fetchedAt: now(),
        records,
        avatars: nextAvatars
      })
    }
    return records
  } catch (error) {
    // Falha de SSH (metadados): não estende `fetchedAt`; preserva o último cache válido.
    notifyRemoteAvatarError(options.onError, {
      target,
      stage: 'metadata',
      message: errorMessageOf(error)
    })
    if (cached) return cached.records
    return []
  }
}

/**
 * Lê os registros reais de `~/.orca/bots` no host remoto configurado, com cache por
 * ambiente (TTL 120s) e invalidação imediata com `force: true`. Nunca lança erro:
 * falha/timeout de SSH devolve o último cache válido ou `[]`.
 */
export async function loadRemoteBotRecords(
  targetEnvironment: string,
  options: LoadRemoteBotRecordsOptions = {}
): Promise<BotFsRecord[]> {
  const target = (targetEnvironment ?? '').trim()
  if (!remoteTargetEnabled(target) || !isSafeSshTarget(target)) return []
  const now = options.now ?? Date.now
  const force = options.force === true
  const generation = cacheGeneration
  const cached = remoteEnvironmentCache.get(target)
  if (!force && cached && now() - cached.fetchedAt < REMOTE_CACHE_TTL_MS) {
    return cached.records
  }
  if (!force) {
    const pending = inflight.get(target)
    if (pending) return pending
  }
  const requestId = ++requestSequence
  latestRequestByTarget.set(target, requestId)
  const task = refreshRemoteBotRecords(
    target,
    options,
    cached,
    now,
    generation,
    requestId
  ).catch((error: unknown) => {
    notifyRemoteAvatarError(options.onError, {
      target,
      stage: 'metadata',
      message: errorMessageOf(error)
    })
    return cached?.records ?? []
  })
  let tracked: Promise<BotFsRecord[]>
  tracked = task.finally(() => {
    if (inflight.get(target) === tracked) inflight.delete(target)
  })
  inflight.set(target, tracked)
  return tracked
}
