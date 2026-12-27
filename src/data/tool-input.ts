const EMPTY_TOOL_INPUT_VALUES = new Set([
  '',
  '{}',
  '[]',
  '""',
  "''",
  'null',
  'undefined',
  '{ }',
  '[ ]'
])

/**
 * `true` quando o argumento/alvo é vazio ou placeholder (`{}`, `[]`, `""`, `null`,
 * `undefined`, `{ }`, `[ ]`, objeto vazio, array vazio ou `null`/`undefined`).
 */
export function isEmptyToolInputValue(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (Array.isArray(value)) {
    if (value.length === 0) return true
  } else if (typeof value === 'object') {
    if (Object.keys(value as Record<string, unknown>).length === 0) return true
  }
  return EMPTY_TOOL_INPUT_VALUES.has(String(value).replace(/\s+/g, ' ').trim())
}
