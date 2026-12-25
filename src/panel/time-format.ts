import { formatBrasiliaHourMinute } from '../data/view-helpers'

export function relativeAgo(atMs: number | undefined, now: number): string {
  if (!atMs) return ''
  const diff = Math.max(0, now - atMs)
  const seconds = Math.floor(diff / 1000)
  if (seconds < 60) return `há ${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `há ${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `há ${hours}h`
  return `há ${Math.floor(hours / 24)}d`
}

export function activeChatAgeLabel(atMs: number | undefined, now: number): string {
  if (typeof atMs !== 'number' || !Number.isFinite(atMs) || atMs <= 0) return ''
  const totalSeconds = Math.max(0, Math.floor((now - atMs) / 1000))
  if (totalSeconds < 60) return '< 1m'
  const totalMinutes = Math.floor(totalSeconds / 60)
  if (totalMinutes < 60) return `${totalMinutes}m`
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
}

/** Duração compacta decorrida desde `atMs` (`37s`, `5m`, `2h`, `3d`). */
export function elapsedCompact(atMs: number | undefined, now: number): string {
  if (!atMs) return ''
  const diff = Math.max(0, now - atMs)
  const seconds = Math.floor(diff / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

export function normalizeWorkerAlertText(value: string): string {
  return value.replace(/\b(?:in[_\s-]?progress)\b/gi, 'Executando')
}

/** Converte o rótulo do modelo (`OpenCode Go · deepseek-v4.1-flash`) em `provider/model`. */
export function compactModelLabel(label: string): string {
  const clean = (label ?? '').trim()
  if (!clean) return ''
  const sep = clean.indexOf(' · ')
  if (sep < 0) return clean
  const provider = clean.slice(0, sep).trim().toLowerCase().replace(/\s+/g, '-')
  const model = clean.slice(sep + 3).trim()
  return model ? `${provider}/${model}` : provider
}

export function shortBrtTime(ms: number | undefined): string {
  const formatted = formatBrasiliaHourMinute(ms)
  return formatted.endsWith(' BRT') ? formatted.slice(0, -4) : formatted
}
