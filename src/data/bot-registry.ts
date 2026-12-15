// Registro genérico de bots: sem lista fixa de nomes, ids ou pastas.
// A identidade vem da descoberta dinâmica (CLI `orca bot list --json` e `~/.orca/bots`);
// mascote e cor de destaque usam seleção determinística por hash estável de id/nome.

export interface KnownBot {
  id: string
  folder: string
  name: string
}

export function normalizeBotKey(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase()
}

/** Códigos de mascote oficiais em ordem estável (assets/bot-mascots/*.svg). */
export const MASCOT_CODES: readonly string[] = [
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
]

const MASCOT_SET = new Set(MASCOT_CODES)
const MASCOT_FALLBACK = 'E1'
const MASCOT_MAX_CODE_LENGTH = 8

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

/** Mascote determinístico para o mesmo id/nome (seleção por hash estável). */
export function deterministicMascotFor(key: string): string {
  if (MASCOT_CODES.length === 0) return MASCOT_FALLBACK
  return MASCOT_CODES[hashKey(key) % MASCOT_CODES.length]
}

/** Cor de destaque determinística para o mesmo id/nome (nunca cinza fixo). */
export function deterministicAccentFor(key: string): string {
  return ACCENT_PALETTE[hashKey(key) % ACCENT_PALETTE.length]
}

/** Normaliza um código `mascot:<CODE>` somente se existir em `assets/bot-mascots/`. */
export function sanitizeMascotCode(value: string): string {
  const code = value.replace(/^mascot:/i, '').trim().toUpperCase()
  if (/^[A-Z0-9]{1,8}$/.test(code) && code.length <= MASCOT_MAX_CODE_LENGTH && MASCOT_SET.has(code)) {
    return code
  }
  return MASCOT_FALLBACK
}

/** Asset relativo do mascote determinístico para id/nome. */
export function mascotAssetFor(key: string): string {
  return `assets/bot-mascots/${deterministicMascotFor(key)}.svg`
}

/** Asset relativo do mascote oficial por código (`mascot:L2` -> `assets/bot-mascots/L2.svg`). */
export function mascotAssetForCode(value: string): string {
  return `assets/bot-mascots/${sanitizeMascotCode(value)}.svg`
}

/** Slug estável de pasta/nome para bots sem pasta local. */
export function slugifyBotName(name: string | null | undefined): string {
  return normalizeBotKey(name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}
