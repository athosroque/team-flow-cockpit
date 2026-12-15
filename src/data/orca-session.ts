// Normalização de IDs de sessão do Orca (`orca_session_id:<uuid>` / `ORCA_SESSION_ID:<uuid>`).
// Módulo browser-safe: usado no parse de agent mail, no snapshot e no painel.

export const SESSION_UUID_SOURCE =
  '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const SESSION_UUID_RE = new RegExp(`^${SESSION_UUID_SOURCE}$`, 'i')
const PREFIXED_SESSION_ID_RE = new RegExp(
  `\\borca_session_id\\s*:\\s*(?:orca_session_id\\s*:\\s*)*(${SESSION_UUID_SOURCE})\\b`,
  'gi'
)
const MAX_SCAN_LENGTH = 4000

/** `true` quando o valor é um UUID de sessão do Orca (lowercase ou uppercase). */
export function isOrcaSessionUuid(value: unknown): boolean {
  return typeof value === 'string' && SESSION_UUID_RE.test(value.trim())
}

/** Extrai o primeiro sessionId de um texto que contenha `ORCA_SESSION_ID:<uuid>`. */
export function extractOrcaSessionId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.slice(0, MAX_SCAN_LENGTH)
  const match = PREFIXED_SESSION_ID_RE.exec(text)
  PREFIXED_SESSION_ID_RE.lastIndex = 0
  return match ? match[1].toLowerCase() : undefined
}

/** Extrai todos os sessionIds (lowercase, sem prefixo) encontrados num texto. */
export function extractOrcaSessionIds(value: unknown): string[] {
  if (typeof value !== 'string') return []
  const ids: string[] = []
  for (const match of value.slice(0, MAX_SCAN_LENGTH).matchAll(PREFIXED_SESSION_ID_RE)) {
    const id = match[1].toLowerCase()
    if (id && !ids.includes(id)) ids.push(id)
  }
  return ids
}

/**
 * Normaliza um valor que pode vir como `ORCA_SESSION_ID:<uuid>`, `orca_session_id:<uuid>`
 * ou apenas `<uuid>` (lowercase, sem prefixo). Devolve `undefined` quando não é um UUID válido.
 */
export function normalizeOrcaSessionId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const prefixed = extractOrcaSessionId(value)
  if (prefixed) return prefixed
  const trimmed = value
    .trim()
    .replace(/^[\s"'`([{<]+/g, '')
    .replace(/[\s"'`)\]}>.,;]+$/g, '')
  return SESSION_UUID_RE.test(trimmed) ? trimmed.toLowerCase() : undefined
}
