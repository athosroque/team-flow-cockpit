// Lê os bots reais de ~/.orca/bots/*/bot.json, resolve o avatar (PNG enviado -> data: URL,
// mascote oficial -> asset relativo) e os ícones reais dos agentes/workers.
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { pngToDataUrl } from './png'
import {
  deterministicAccentFor,
  deterministicMascotFor,
  mascotAssetFor,
  mascotAssetForCode,
  normalizeBotKey,
  slugifyBotName
} from './bot-registry'

export {
  deterministicAccentFor,
  deterministicMascotFor,
  normalizeBotKey,
  sanitizeMascotCode
} from './bot-registry'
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

const AVATAR_MAX_PX = 64

export { agentIconFor } from './agent-icons'

/** Rótulo do papel: `specialty` viva do CLI vence; sem ela usa fallback genérico. */
export function fullRoleLabelFor(_folder: string, specialty?: string): string {
  const live = specialty?.replace(/\s+/g, ' ').trim()
  if (live) return live
  return 'Bot do time'
}

export function roleLabelFor(folder: string, specialty?: string): string {
  const full = fullRoleLabelFor(folder, specialty)
  return full.length <= 120 ? full : `${full.slice(0, 119)}…`
}

const SOUL_ROLE_MAX_CHARS = 500

/**
 * Extrai o 1º parágrafo descritivo do `SOUL.md` (texto não-vazio após o título `# ...`,
 * ignorando cabeçalhos `## ...`, listas e linhas em branco), normalizando espaços e
 * limitando com segurança a ~500 chars para preservar o orçamento do snapshot.
 */
export function firstSoulParagraph(markdown: string): string | undefined {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n')
  const parts: string[] = []
  let started = false
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!started) {
      if (!line) continue
      if (/^#{1,6}\s/.test(line)) continue
      if (/^[-*+]\s/.test(line) || /^\d+[.)]\s/.test(line)) continue
      started = true
      parts.push(line)
      continue
    }
    if (!line) break
    if (/^#{1,6}\s/.test(line)) break
    if (/^[-*+]\s/.test(line) || /^\d+[.)]\s/.test(line)) break
    parts.push(line)
  }
  const paragraph = parts.join(' ').replace(/\s+/g, ' ').trim()
  if (!paragraph) return undefined
  return paragraph.length <= SOUL_ROLE_MAX_CHARS
    ? paragraph
    : `${paragraph.slice(0, SOUL_ROLE_MAX_CHARS - 1)}…`
}

/** Cor de destaque determinística por pasta/id quando o CLI não informa cor. */
export function accentForFolder(folder: string): string {
  return deterministicAccentFor(folder)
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

/**
 * Nome canônico do motor para comparar `bot.json` (`source.agent`) com o motor vivo do CLI
 * (`meta.agent`): antigravity/opencode são normalizados e motores `other` mantêm o nome real
 * (`claude`, `codex`, `copilot`, `cursor`, ...), sem confundir um com o outro.
 */
export function canonicalAgentKey(agent: string | null | undefined): string {
  const value = (agent ?? '').trim().toLowerCase()
  if (!value) return ''
  const engine = agentEngine(value)
  if (engine === 'antigravity') return 'antigravity'
  if (engine === 'opencode') return 'opencode'
  if (value.startsWith('claude') || value.startsWith('openclaude') || value.startsWith('anthropic')) {
    return 'claude'
  }
  if (value.startsWith('codex')) return 'codex'
  if (value.startsWith('copilot')) return 'copilot'
  if (value.startsWith('cursor')) return 'cursor'
  if (value.startsWith('dsh')) return 'dsh'
  if (value.startsWith('muse')) return 'muse'
  if (value.startsWith('zcode')) return 'zcode'
  if (value.startsWith('gemini')) return 'gemini'
  const base = value.split('/')[0].trim()
  if (!base || base === 'other' || base === 'motor') return ''
  return base
}

/**
 * Monta a fonte `motor/modelo` a partir do motor real e do `launch.model` do `bot.json`
 * (ex.: `opencode` + `opencode-go/deepseek-v4.1-flash`; `claude` + `claude-opus-4-6`).
 */
export function modelSourceForLaunch(
  agent: string | null | undefined,
  launchModel: string | null | undefined
): string | null {
  const model = (launchModel ?? '').trim()
  if (!model) return null
  const engine = agentEngine(agent)
  const motor =
    engine === 'antigravity'
      ? 'antigravity'
      : engine === 'opencode'
        ? 'opencode'
        : canonicalAgentKey(agent)
  if (!motor) return model
  if (model.toLowerCase().startsWith(`${motor.toLowerCase()}/`)) return model
  return `${motor}/${model}`
}

/** Lê `launch.model` e `launch.options.effort` reais de um `bot.json` já parseado. */
export function launchFieldsFromBotConfig(config: Record<string, unknown>): {
  launchModel?: string
  launchEffort?: string
} {
  const launchRaw = config.launch
  if (!launchRaw || typeof launchRaw !== 'object' || Array.isArray(launchRaw)) return {}
  const launch = launchRaw as Record<string, unknown>
  const launchModel =
    typeof launch.model === 'string' && launch.model.trim() ? launch.model.trim() : undefined
  const optionsRaw = launch.options
  const options =
    optionsRaw && typeof optionsRaw === 'object' && !Array.isArray(optionsRaw)
      ? (optionsRaw as Record<string, unknown>)
      : null
  const effortRaw = options?.effort
  const launchEffort =
    typeof effortRaw === 'string' && effortRaw.trim()
      ? effortRaw.trim()
      : typeof effortRaw === 'number' && Number.isFinite(effortRaw)
        ? String(effortRaw)
        : undefined
  return {
    ...(launchModel ? { launchModel } : {}),
    ...(launchEffort ? { launchEffort } : {})
  }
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

/**
 * Classifica o modelo real informado pelo host:
 * - `standard`: qualquer modelo explícito informado (ex.: `opencode/big-pickle`,
 *   `opencode/opencode-go/deepseek-v4.1-flash`, `antigravity/gemini-4-hydrogen`);
 * - `unspecified`: host só informou o motor, sem modelo explícito (vazio/indefinido).
 * A UI já exibe o modelo real em uso; não há alerta de modelo fora do padrão.
 */
export function modelStatusFor(agent: string | null | undefined): ModelStatus {
  const value = (agent ?? '').trim()
  if (!value) return 'unspecified'
  const engine = agentEngine(value)
  if (engine === 'opencode' || engine === 'antigravity') {
    const parts = value.split('/').filter(Boolean)
    if (!value.includes('/') || parts.length < 2) return 'unspecified'
  }
  return 'standard'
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
  _folder?: string
): AvatarSource {
  const raw = config.avatar ?? ''
  if (raw.startsWith('upload:')) {
    if (uploadedDataUrl) return { kind: 'data', src: uploadedDataUrl }
  }
  const mascot = raw.startsWith('mascot:')
    ? raw
    : config.generatedOverMascot?.startsWith('mascot:')
      ? config.generatedOverMascot
      : null
  if (mascot) return { kind: 'asset', src: mascotAssetForCode(mascot) }
  return { kind: 'fallback', src: null }
}

interface AvatarCacheEntry {
  key: string
  dataUrl: string | null
}

const AVATAR_CACHE_MAX_ENTRIES = 64
const avatarCache = new Map<string, AvatarCacheEntry>()

/** Limpa o cache de avatares em memória (usado no ciclo de vida do worker e em testes). */
export function clearAvatarCache(): void {
  avatarCache.clear()
}

function cacheAvatarEntry(folder: string, entry: AvatarCacheEntry): void {
  if (avatarCache.has(folder)) avatarCache.delete(folder)
  while (avatarCache.size >= AVATAR_CACHE_MAX_ENTRIES) {
    const oldest = avatarCache.keys().next().value
    if (oldest === undefined) break
    avatarCache.delete(oldest)
  }
  avatarCache.set(folder, entry)
}

async function readAvatarDataUrl(folder: string, file: string): Promise<string | null> {
  try {
    const stat = await fs.stat(file)
    const key = `${stat.mtimeMs}:${stat.size}`
    const cached = avatarCache.get(folder)
    if (cached && cached.key === key) {
      cacheAvatarEntry(folder, cached)
      return cached.dataUrl
    }
    const buffer = await fs.readFile(file)
    let dataUrl: string | null = null
    try {
      dataUrl = pngToDataUrl(buffer, AVATAR_MAX_PX)
    } catch {
      dataUrl = null
    }
    cacheAvatarEntry(folder, { key, dataUrl })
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
        const parsed = JSON.parse(raw) as unknown
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
        config = parsed as Record<string, unknown>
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
      const avatar = resolveAvatarSource(
        { avatar: avatarRaw, generatedOverMascot: generated },
        uploaded,
        folder
      )
      const agent =
        typeof config.agent === 'string' && config.agent.trim() ? config.agent.trim() : 'other'
      const launch = launchFieldsFromBotConfig(config)
      let fullRoleLabel: string | undefined
      try {
        const soul = await fs.readFile(path.join(dir, 'SOUL.md'), 'utf8')
        fullRoleLabel = firstSoulParagraph(soul)
      } catch {
        fullRoleLabel = undefined
      }
      records.push({
        folder,
        id,
        name,
        agent,
        rawAgent: agent,
        ...launch,
        ...(fullRoleLabel ? { fullRoleLabel } : {}),
        avatarRaw,
        avatarColor: typeof config.avatarColor === 'string' ? config.avatarColor : null,
        generatedOverMascot: generated,
        avatarRevision: typeof config.avatarRevision === 'number' ? config.avatarRevision : null,
        ...(typeof config.paused === 'boolean' ? { paused: config.paused } : {}),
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
  const folder = slugifyBotName(meta.name) || 'bot'
  const name = meta.name || folder
  const avatarRaw = meta.avatar?.trim() ? meta.avatar.trim() : null
  const hashKeyValue = (meta.id || meta.name || folder).trim().toLowerCase()
  let avatar = resolveAvatarSource({ avatar: avatarRaw }, null)
  // Bot sem pasta local: mascote determinístico por hash estável de id/nome.
  if (avatar.kind === 'fallback') {
    avatar = {
      kind: 'asset',
      src: mascotAssetFor(hashKeyValue)
    }
  }
  const avatarColor =
    (meta.avatarColor?.trim() || null) ?? deterministicAccentFor(hashKeyValue)
  const agent = meta.agent?.trim() || 'other'
  return {
    folder,
    id: meta.id || folder,
    name,
    agent,
    rawAgent: agent,
    avatarRaw,
    avatarColor,
    generatedOverMascot: null,
    avatarRevision: null,
    avatarPngPath: null,
    avatarMtimeMs: null,
    avatarSize: null,
    avatar,
    ...(meta.specialty?.trim() ? { fullRoleLabel: fullRoleLabelFor(folder, meta.specialty) } : {}),
    ...(meta.hostKind ? { hostKind: meta.hostKind } : {}),
    ...(meta.paused !== undefined ? { paused: meta.paused } : {}),
    ...(Array.isArray(meta.linked) ? { linked: [...meta.linked] } : {})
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
  /**
   * `true` quando `orca bot list` respondeu com sucesso, mas o escopo `local` falhou neste
   * ciclo (ex.: timeout no CLI local com o remoto OK). Nesse caso, os bots locais de
   * `~/.orca/bots` que não vieram do CLI são preservados como `hostKind: 'local'` e os
   * homônimos remotos pausados de um bot local ativo são suprimidos.
   */
  localBotListFallback?: boolean
  /** Registros lidos de `~/.orca/bots` no host remoto (SSH), usados só por bots `ssh`. */
  remoteRecords?: BotFsRecord[]
}

/**
 * Junta bots lidos do disco com os que existem no CLI (inclusive bots de host pareado).
 *
 * - Com `botListOk`, os bots do CLI são a fonte da verdade: o disco só enriquece (avatar,
 *   pasta, papel) os bots que casam por id e depois por nome. Nenhum bot exclusivo do
 *   disco é adicionado, o que elimina zumbis como `unreviewed-agent-work`.
 * - Sem `botListOk` (CLI falhou por completo), usa o disco como fallback, ignorando os
 *   bots internos e sem inventar escopo remoto (quem monta o snapshot os marca `local`).
 * - Bots locais (`hostKind !== 'ssh'`) usam exclusivamente o disco local. Bots `ssh` usam
 *   exclusivamente `remoteRecords` (id e depois nome normalizado) e nunca consomem
 *   `diskRecords`; sem match remoto caem em `recordFromMeta(meta)`. O avatar real em
 *   `data:` URL vence os mascotes determinísticos e homônimos local×SSH preservam o
 *   avatar, a pasta e o launch do bot local.
 */
export function mergeBotRecords(
  records: BotFsRecord[],
  botMeta: BotMeta[],
  options: MergeBotRecordsOptions = {}
): BotFsRecord[] {
  const usableDisk = records.filter((record) => !isIgnoredBot(record))
  const usableRemote = (options.remoteRecords ?? []).filter((record) => !isIgnoredBot(record))
  let metas = botMeta.filter((meta) => !isIgnoredBot(meta))
  const botListOk = options.botListOk ?? metas.length > 0
  const localBotListFallback = options.localBotListFallback === true

  if (!botListOk) {
    const fallback = [...usableDisk]
    fallback.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    return fallback
  }

  if (localBotListFallback) {
    const activeLocalNames = new Set(
      usableDisk
        .filter((record) => record.hostKind !== 'ssh' && record.paused !== true)
        .map((record) => normalizeBotKey(record.name))
        .filter(Boolean)
    )
    metas = metas.filter((meta) => {
      if (meta.paused !== true || meta.hostKind === 'local') return true
      const nameKey = normalizeBotKey(meta.name)
      return !nameKey || !activeLocalNames.has(nameKey)
    })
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
    let source: BotFsRecord | undefined
    let fromRemote = false
    if (meta.hostKind === 'ssh') {
      // Bot SSH nunca pode consumir `diskRecords` local (nem por id, nem por nome):
      // homônimos local×SSH preservam avatar/pasta/launch do bot local.
      const remote = pick(remoteIndex, idKey, nameKey)
      if (remote && !usedRemote.has(remote)) {
        source = remote
        fromRemote = true
      }
    } else {
      const local = pick(diskIndex, idKey, nameKey)
      if (local && !usedDisk.has(local)) source = local
    }
    if (source) {
      if (fromRemote) usedRemote.add(source)
      else usedDisk.add(source)
      // Mesmo com o bot no disco, o motor vivo do CLI (`bot list --json`) vence um
      // `bot.json` antigo — é o que mantém papel/motor/avatar corretos para quem baixa o plugin.
      // Já `launch.model`/`launchEffort` vêm do `bot.json`: só são preservados quando o motor
      // do CLI continua o mesmo do disco (troca de motor nunca reaproveita modelo do anterior).
      const liveAgent = (meta.agent ?? '').trim()
      const liveAvatar = (meta.avatar ?? '').trim()
      const liveAvatarColor = (meta.avatarColor ?? '').trim()
      const {
        launchModel: sourceLaunchModel,
        launchEffort: sourceLaunchEffort,
        ...sourceRest
      } = source
      const sourceEngineKey = canonicalAgentKey(source.rawAgent ?? source.agent)
      const liveEngineKey = liveAgent ? canonicalAgentKey(liveAgent) : ''
      const keepLaunch =
        !liveAgent || (liveEngineKey !== '' && liveEngineKey === sourceEngineKey)
      // `SOUL.md` (lido do disco em `loadBotRecords`) vence o `specialty` truncado do CLI;
      // o CLI só preenche quando o disco não tem papel descritivo algum.
      const sourceFullRole = (source.fullRoleLabel ?? '').replace(/\s+/g, ' ').trim()
      const liveFullRole = meta.specialty?.trim()
        ? fullRoleLabelFor(source.folder || folder, meta.specialty)
        : ''
      const mergedFullRole = sourceFullRole || liveFullRole
      const enriched: BotFsRecord = {
        ...sourceRest,
        // Ao casar por nome, id/host/paused/linked do CLI são autoritativos (nunca o id antigo do disco).
        ...(meta.id?.trim() ? { id: meta.id.trim() } : {}),
        ...(liveAgent ? { agent: liveAgent } : {}),
        rawAgent: liveAgent || source.rawAgent || source.agent,
        ...(mergedFullRole ? { fullRoleLabel: mergedFullRole } : {}),
        ...(keepLaunch && sourceLaunchModel ? { launchModel: sourceLaunchModel } : {}),
        ...(keepLaunch && sourceLaunchEffort ? { launchEffort: sourceLaunchEffort } : {}),
        ...(meta.hostKind ? { hostKind: meta.hostKind } : {}),
        ...(meta.paused !== undefined ? { paused: meta.paused } : {}),
        ...(Array.isArray(meta.linked) ? { linked: [...meta.linked] } : {}),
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
  if (localBotListFallback) {
    for (const record of usableDisk) {
      if (record.hostKind === 'ssh' || usedDisk.has(record)) continue
      merged.push({ ...record, hostKind: 'local' })
    }
  }
  merged.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  return merged
}
