import { SNAPSHOT_BYTE_LIMIT } from '../ui-audit-fixtures.mjs'

export const BATTERY_IDS = ['anti-duplication', 'click-contract', 'css-geometry', 'i18n-payload']

export const BATTERY_LABELS = {
  'anti-duplication': 'Anti-duplicação',
  'click-contract': 'Contrato de clique real',
  'css-geometry': 'CSS & Geometria',
  'i18n-payload': 'i18n & Payload'
}

export const PRODUCTION_PT_LEAK_TERMS = [
  'Home limpa',
  'Último chat',
  'Executando',
  'rodadas',
  'Abrir chat'
]

export const SECONDARY_PT_TERMS = [
  'cache (reaproveitado)',
  'ativo agora',
  'worker ativo',
  'chat paralelo',
  'Última mensagem',
  'Progresso'
]

export const CLICKABLE_CURSOR_SELECTORS = [
  '.bot-home-name',
  '.thread-title-link',
  '.thread-chat-title',
  '.bot-secondary-chat-origin-link',
  '.bot-secondary-chat-link',
  '.thread-item-link',
  '.bots-host-btn',
  '[data-copy-dispatch-id]',
  '.bot-home-collapse-toggle',
  '.bot-recent-collapse-toggle',
  '.bot-delegation-toggle',
  '.bot-chat-parent-toggle',
  '.bot-chat-done-toggle',
  '[data-exec-graph-node]',
  '.exec-view-btn',
  'button.insights-reader-badge',
  '[data-open-done-item]'
]

export const STATIC_CONTROL_SELECTORS = ['.worker-icon', '.thread-worker-name']

export const DASHED_BORDER_SELECTORS = ['.bot-card', '.pa-row', '.thread', '.bot-secondary-chat-row', '.done-row']

export const HOST_FILTER_TOOLBAR_SELECTORS = ['.bots-toolbar', '.bots-host-filter']
export const HOST_FILTER_GEOMETRY_VIEWPORTS = ['420px', '560px', '920px']
export const TOPBAR_GEOMETRY_SELECTORS = ['.pa-top', '.pa-top-drawers', '.top-drawer-btn', '.pa-hud']
export const TOPBAR_GEOMETRY_VIEWPORTS = ['420px', '520px', '560px', '920px']
export const TOPBAR_SINGLE_LINE_MIN_VIEWPORT = 560
export const TOPBAR_SINGLE_LINE_MAX_HEIGHT_PX = 36
export const TOPBAR_SINGLE_LINE_TOP_TOLERANCE_PX = 10
export const TOPBAR_SINGLE_LINE_CENTER_TOLERANCE_PX = 6

export const S5_COMPACT_BYTE_LIMIT = 100 * 1024

export const BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS = [
  '.bot-activity-head',
  '.thread.is-worker-active',
  '.bot-home-collapse-toggle',
  '.bot-recent-collapse-toggle',
  '.bot-delegation-toggle',
  '.bot-delegation-count',
  '.bot-delegation-dropdown',
  '.bot-delegation-entry',
  '.bot-chat-parent',
  '.bot-chat-parent-main',
  '.bot-chat-parent-toggle',
  '.bot-chat-parent-workers',
  '.bot-chat-parent-tasks',
  '.bot-chat-parent-tasks-summary',
  '.bot-chat-done-toggle',
  '.bot-chat-children',
  '.bot-chat-child',
  '.bot-chat-dot',
  '.bot-chat-child .thread.is-worker-linked',
  '.bot-chat-node .chat-origin-avatar',
  '.thread-row-1 .thread-head-meta',
  '.tool-pill'
]
export const CLEAN_TREE_GEOMETRY_SELECTORS = [
  '.bot-chat-child',
  '.bot-chat-dot',
  '.bot-chat-child .thread.is-worker-linked',
  '.bot-chat-node .chat-origin-avatar'
]
export const BOT_CARD_VISIBILITY_GEOMETRY_VIEWPORTS = ['420px', '520px', '560px', '920px']
export const GANTT_INSPECTOR_GEOMETRY_VIEWPORTS = ['420px', '520px', '560px', '920px']
export const GANTT_NARROW_BAR_PCT = 14
export const PARTICIPANT_ARROW_GEOMETRY_MIN_COUNT = 3
export const INSIGHTS_TIME_SUM_TOLERANCE_PCT = 0.15

export const PRODUCTION_WARNING_CODES = {
  botHomeInheritsParallelChatId: 'known-prod-finding: bot-home-name-inherits-parallel-chat-id'
}

export const NAVIGATION_METHODS = ['action:open-bot', 'action:open-workspace', 'ui.drawer.open']
const BRT_FORMATTER = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
})

export function utf8ByteLength(text) {
  return new TextEncoder().encode(String(text ?? '')).length
}

export function evaluateSnapshotCompact(input = {}) {
  const limit = Number(input.limit ?? S5_COMPACT_BYTE_LIMIT)
  const wireBytes = Number(input.wireBytes)
  const originalBytes = Number(input.originalBytes)
  const issues = []
  const results = []

  const wireOk = Number.isFinite(wireBytes) && wireBytes >= 0 && Number.isFinite(limit) && wireBytes < limit
  if (!wireOk) {
    issues.push({
      rule: 's5-wire-below-100kib',
      message: `snapshot S5 compacto com ${Number.isFinite(wireBytes) ? wireBytes : '?'} B >= limite ${limit} B`
    })
  }
  results.push({
    id: 's5-wire-below-100kib',
    ok: wireOk,
    detail: `${Number.isFinite(wireBytes) ? wireBytes : '?'} B < ${limit} B`,
    wireBytes: Number.isFinite(wireBytes) ? wireBytes : null,
    limit
  })

  const compactedOk =
    !Number.isFinite(originalBytes) || originalBytes <= 0 || (Number.isFinite(wireBytes) && wireBytes < originalBytes)
  if (!compactedOk) {
    issues.push({
      rule: 's5-wire-compacted',
      message: `payload S5 (${wireBytes} B) não reduziu em relação ao snapshot original (${originalBytes} B)`
    })
  }
  results.push({
    id: 's5-wire-compacted',
    ok: compactedOk,
    detail:
      Number.isFinite(originalBytes) && originalBytes > 0
        ? `${originalBytes} B -> ${Number.isFinite(wireBytes) ? wireBytes : '?'} B`
        : 'sem baseline'
  })

  const avatars = Array.isArray(input.avatars) ? input.avatars : []
  const avatarIssues = avatars.filter(
    (entry) => !entry || !entry.actual || (entry.expected && entry.actual !== entry.expected)
  )
  for (const entry of avatarIssues) {
    issues.push({
      rule: 's5-rehydrate-avatar',
      message: `avatar de ${entry?.botId ?? '?'} não reidratou: esperado "${entry?.expected ?? '?'}", obtido "${entry?.actual ?? '?'}"`
    })
  }
  results.push({
    id: 's5-rehydrate-avatar',
    ok: avatars.length > 0 && avatarIssues.length === 0,
    detail: `${avatars.length - avatarIssues.length}/${avatars.length} avatar(es) reidratado(s)`
  })

  const baseDelta = input.baseDelta ?? {}
  const baseDeltaOk =
    baseDelta.ok === true &&
    Number(baseDelta.barCount ?? 0) > 0 &&
    baseDelta.sameAsOriginal !== false
  if (!baseDeltaOk) {
    issues.push({
      rule: 's5-rehydrate-base-delta',
      message: `Base + Δ não reidratou intacto (${baseDelta.detail ?? 'barras ausentes ou divergentes'})`
    })
  }
  results.push({
    id: 's5-rehydrate-base-delta',
    ok: baseDeltaOk,
    detail: baseDelta.detail ?? `${Number(baseDelta.barCount ?? 0)} barra(s) Base + Δ`
  })

  const integrity = input.integrity ?? {}
  const integrityOk = integrity.ok === true
  if (!integrityOk) {
    issues.push({
      rule: 's5-rehydrate-integrity',
      message: `reidratação S5 divergente: ${integrity.detail ?? 'integridade não comprovada'}`
    })
  }
  results.push({
    id: 's5-rehydrate-integrity',
    ok: integrityOk,
    detail: integrity.detail ?? 'snapshot reidratado'
  })

  return { ok: issues.length === 0, issues, results }
}

export function formatBrtDateTime(ms) {
  const date = new Date(Number.isFinite(ms) ? ms : Date.now())
  const parts = Object.fromEntries(BRT_FORMATTER.formatToParts(date).map((part) => [part.type, part.value]))
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}:${parts.second} BRT`
}

function escapeRegExp(term) {
  return String(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function findTermMatches(text, term) {
  const source = String(text ?? '').replace(/\s+/g, ' ')
  const pattern = `(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`
  const matches = source.match(new RegExp(pattern, 'giu'))
  return matches ? matches.length : 0
}

export function countOccurrences(text, term) {
  return findTermMatches(text, term)
}

export function normalizeNoteText(text) {
  return String(text ?? '')
    .replace(/\u2026/g, ' ')
    .replace(/\.{3,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

export function notesEquivalent(leftText, rightText) {
  const left = normalizeNoteText(leftText)
  const right = normalizeNoteText(rightText)
  if (!left || !right) return false
  return left === right || left.includes(right) || right.includes(left)
}

export function hasClassToken(classText, token) {
  return String(classText ?? '')
    .split(/\s+/)
    .includes(token)
}


function parseRgbColor(value) {
  const match = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(String(value ?? ''))
  if (!match) return null
  return { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]) }
}

export function isLavenderColor(value) {
  const rgb = parseRgbColor(value)
  if (!rgb) return false
  return rgb.b >= 200 && rgb.b - rgb.r >= 30 && rgb.b - rgb.g >= 40 && rgb.r >= 130 && rgb.r <= 215 && rgb.g >= 110 && rgb.g <= 190
}

function normalizeGroups(groups) {
  return (Array.isArray(groups) ? groups : []).map((group) => ({
    group: group?.group ?? '',
    viewport: group?.viewport ?? '',
    items: (Array.isArray(group?.items) ? group.items : [])
      .filter((item) => {
        const position = String(item?.position ?? '')
        if (position === 'absolute' || position === 'fixed') return false
        const rect = item?.rect ?? {}
        const width = Number(rect.width ?? Number(rect.right ?? 0) - Number(rect.left ?? 0))
        const height = Number(rect.height ?? Number(rect.bottom ?? 0) - Number(rect.top ?? 0))
        return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
      })
      .map((item) => {
        const rect = item.rect ?? {}
        const left = Number(rect.left ?? 0)
        const top = Number(rect.top ?? 0)
        const right = Number(rect.right ?? left + Number(rect.width ?? 0))
        const bottom = Number(rect.bottom ?? top + Number(rect.height ?? 0))
        return { label: item?.label ?? '', rect: { left, top, right, bottom } }
      })
  }))
}

export function findSiblingCollisions(groups) {
  const collisions = []
  for (const group of normalizeGroups(groups)) {
    const items = group.items
    for (let first = 0; first < items.length; first += 1) {
      for (let second = first + 1; second < items.length; second += 1) {
        const a = items[first]
        const b = items[second]
        const overlapX = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left)
        const overlapY = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top)
        if (overlapX > 1 && overlapY > 1) {
          collisions.push({
            group: group.group,
            viewport: group.viewport,
            pair: [a.label, b.label],
            overlapX: Math.round(overlapX * 100) / 100,
            overlapY: Math.round(overlapY * 100) / 100
          })
        }
      }
    }
  }
  return collisions
}

export function evaluateI18nPayload(input = {}) {
  const lang = String(input.lang ?? '')
  const visibleText = String(input.visibleText ?? '')
  const snapshotBytes = Number(input.snapshotBytes)
  const limit = Number(input.limit ?? SNAPSHOT_BYTE_LIMIT)
  const issues = []
  const warnings = []
  const results = []

  const payloadOk =
    Number.isFinite(snapshotBytes) && snapshotBytes >= 0 && Number.isFinite(limit) && snapshotBytes < limit
  if (!payloadOk) {
    issues.push({
      rule: 'payload-budget',
      message: `snapshot com ${Number.isFinite(snapshotBytes) ? snapshotBytes : '?'} B >= limite ${limit} B (256 KiB)`
    })
  }
  results.push({
    id: 'payload-budget',
    ok: payloadOk,
    detail: `${Number.isFinite(snapshotBytes) ? snapshotBytes : '?'} B < ${limit} B`,
    snapshotBytes: Number.isFinite(snapshotBytes) ? snapshotBytes : null,
    limit
  })

  const leakMatches = []
  if (lang === 'en') {
    for (const term of PRODUCTION_PT_LEAK_TERMS) {
      const count = findTermMatches(visibleText, term)
      if (count > 0) {
        leakMatches.push({ term, count })
        issues.push({
          rule: 'i18n-no-pt-leak',
          message: `texto visível em en contém "${term}" ${count}×`,
          term,
          count
        })
      }
    }
  }
  results.push({
    id: 'i18n-no-pt-leak',
    ok: leakMatches.length === 0,
    detail: lang === 'en' ? `${leakMatches.length} termo(s) PT bloqueado(s) encontrado(s)` : `não aplicável (lang=${lang || '?'})`,
    matches: leakMatches
  })

  const secondaryMatches = []
  if (lang === 'en') {
    for (const term of SECONDARY_PT_TERMS) {
      const count = findTermMatches(visibleText, term)
      if (count > 0) {
        secondaryMatches.push({ term, count })
        warnings.push({
          code: 'i18n-secondary-pt',
          term,
          count,
          message: `string PT secundária visível em en: "${term}" ${count}× (diagnóstico não bloqueante)`
        })
      }
    }
  }
  results.push({
    id: 'i18n-secondary-pt-diagnostic',
    ok: true,
    detail:
      lang === 'en'
        ? `${secondaryMatches.length} termo(s) PT secundário(s) encontrado(s)`
        : `não aplicável (lang=${lang || '?'})`,
    matches: secondaryMatches
  })

  return { ok: payloadOk && leakMatches.length === 0, issues, warnings, results }
}

export function summarizeBatteries(scenarios) {
  const summary = {}
  for (const batteryId of BATTERY_IDS) {
    const entries = (scenarios ?? []).map((scenario) => scenario?.batteries?.[batteryId]).filter(Boolean)
    const passed = entries.filter((entry) => entry.ok).length
    summary[batteryId] = {
      ok: entries.length > 0 && passed === entries.length,
      passed,
      total: entries.length,
      failed: entries.length - passed
    }
  }
  return summary
}
