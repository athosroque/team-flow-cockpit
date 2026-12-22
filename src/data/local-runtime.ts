import { existsSync } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

export const MIN_VALID_TIMESTAMP_MS = Date.UTC(2020, 0, 1)

export interface LocalUsageDbPaths {
  orchestrationDb: string
  botItemsDb: string
  opencodeDb: string
  agentSessionDomainDb: string
}

export interface LocalRuntimeReadOptions {
  homedir?: string
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  paths?: Partial<LocalUsageDbPaths>
  orcaDataDir?: string
  opencodeDbPath?: string
}

/** Converte timestamps UTC heterogêneos (`YYYY-MM-DD HH:MM:SS` sem TZ e ISO `Z`) em ms UTC. */
export function parseUtcTimestampMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value >= MIN_VALID_TIMESTAMP_MS ? value : undefined
  }
  if (typeof value !== 'string') return undefined
  const raw = value.trim()
  if (!raw) return undefined
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(raw)) {
    const ms = Date.parse(`${raw.replace(' ', 'T')}Z`)
    return Number.isFinite(ms) && ms >= MIN_VALID_TIMESTAMP_MS ? ms : undefined
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(raw)) {
    const ms = Date.parse(`${raw}Z`)
    return Number.isFinite(ms) && ms >= MIN_VALID_TIMESTAMP_MS ? ms : undefined
  }
  const ms = Date.parse(raw)
  return Number.isFinite(ms) && ms >= MIN_VALID_TIMESTAMP_MS ? ms : undefined
}

function uniqueExistingDir(candidates: readonly string[]): string {
  for (const candidate of candidates) {
    if (!candidate) continue
    try {
      if (existsSync(path.join(candidate, 'orchestration.db'))) return candidate
    } catch {
      // diretório inacessível: segue para o próximo candidato
    }
  }
  return candidates.find(Boolean) ?? ''
}

function uniqueExistingFile(candidates: readonly string[]): string {
  for (const candidate of candidates) {
    if (!candidate) continue
    try {
      if (existsSync(candidate)) return candidate
    } catch {
      // arquivo inacessível: segue para o próximo candidato
    }
  }
  return candidates.find(Boolean) ?? ''
}

function orcaDataDirCandidates(
  homedir: string,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv
): string[] {
  const candidates: string[] = []
  if (platform === 'win32') {
    const appData = env.APPDATA?.trim() || path.join(homedir, 'AppData', 'Roaming')
    candidates.push(path.join(appData, 'orca'), path.join(appData, 'Orca'))
  } else if (platform === 'darwin') {
    candidates.push(
      path.join(homedir, 'Library', 'Application Support', 'orca'),
      path.join(homedir, 'Library', 'Application Support', 'Orca')
    )
  }
  const xdgConfig = env.XDG_CONFIG_HOME?.trim() || path.join(homedir, '.config')
  const xdgData = env.XDG_DATA_HOME?.trim() || path.join(homedir, '.local', 'share')
  candidates.push(
    path.join(xdgConfig, 'orca'),
    path.join(xdgConfig, 'Orca'),
    path.join(xdgData, 'orca'),
    path.join(homedir, '.orca')
  )
  return [...new Set(candidates)]
}

function opencodeDbCandidates(
  homedir: string,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv
): string[] {
  const candidates: string[] = []
  const xdgData = env.XDG_DATA_HOME?.trim() || path.join(homedir, '.local', 'share')
  const appData = env.APPDATA?.trim() || path.join(homedir, 'AppData', 'Roaming')
  candidates.push(
    path.join(xdgData, 'opencode', 'opencode.db'),
    path.join(homedir, '.local', 'share', 'opencode', 'opencode.db'),
    path.join(appData, 'opencode', 'opencode.db')
  )
  if (platform === 'darwin') {
    candidates.push(
      path.join(homedir, 'Library', 'Application Support', 'opencode', 'opencode.db')
    )
  }
  candidates.push(path.join(homedir, '.opencode', 'opencode.db'))
  return [...new Set(candidates)]
}

/** Resolve caminhos padrão cross-OS (sem caminho pessoal fixo); permite overrides para testes. */
export function resolveLocalUsagePaths(options: LocalRuntimeReadOptions = {}): LocalUsageDbPaths {
  const homedir = options.homedir?.trim() || os.homedir()
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const orcaDir =
    options.orcaDataDir?.trim() ||
    uniqueExistingDir(orcaDataDirCandidates(homedir, platform, env))
  const opencodeDb =
    options.opencodeDbPath?.trim() ||
    uniqueExistingFile(opencodeDbCandidates(homedir, platform, env))
  return {
    orchestrationDb: path.join(orcaDir, 'orchestration.db'),
    botItemsDb: path.join(orcaDir, 'bot-items.sqlite'),
    agentSessionDomainDb: path.join(orcaDir, 'agent-session-domain.db'),
    opencodeDb,
    ...options.paths
  }
}
