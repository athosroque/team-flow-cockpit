import { SNAPSHOT_BYTE_LIMIT } from './ui-audit-fixtures.mjs'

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
  '[data-exec-graph-node]',
  '.exec-view-btn',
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
  '.bot-delegation-dropdown',
  '.bot-chat-parent',
  '.bot-chat-parent-main',
  '.bot-chat-parent-tasks',
  '.bot-chat-parent-tasks-summary',
  '.bot-chat-children',
  '.bot-chat-child',
  '.bot-chat-dot',
  '.bot-chat-child .thread.is-worker-linked',
  '.bot-chat-node .chat-origin-avatar',
  '.thread-row-1 .thread-head-meta'
]
export const CLEAN_TREE_GEOMETRY_SELECTORS = [
  '.bot-chat-child',
  '.bot-chat-dot',
  '.bot-chat-child .thread.is-worker-linked',
  '.bot-chat-node .chat-origin-avatar'
]
export const BOT_CARD_VISIBILITY_GEOMETRY_VIEWPORTS = ['420px', '520px', '560px', '920px']
export const GANTT_TOOLTIP_GEOMETRY_VIEWPORTS = ['420px', '520px', '560px', '920px']
export const GANTT_NARROW_BAR_PCT = 14
export const PARTICIPANT_ARROW_GEOMETRY_MIN_COUNT = 3
export const INSIGHTS_TIME_SUM_TOLERANCE_PCT = 0.15

export const PRODUCTION_WARNING_CODES = {
  botHomeInheritsParallelChatId: 'known-prod-finding: bot-home-name-inherits-parallel-chat-id'
}

const NAVIGATION_METHODS = ['action:open-bot', 'action:open-workspace', 'ui.drawer.open']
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

function hasClassToken(classText, token) {
  return String(classText ?? '')
    .split(/\s+/)
    .includes(token)
}

export function evaluateAntiDuplication(input = {}) {
  const cards = Array.isArray(input.cards) ? input.cards : []
  const dropdowns = Array.isArray(input.dropdowns) ? input.dropdowns : []
  const issues = []
  const ruleResults = []

  const cleanHomeIssues = []
  for (const card of cards) {
    const botId = card?.botId ?? ''
    const text = card?.text ?? ''
    const textCount = countOccurrences(text, 'Home limpa') + countOccurrences(text, 'Clean Home')
    const classCount = Number(card?.cleanHomeClassCount ?? 0)
    const tooltipCount = Number(card?.cleanHomeTooltipCount ?? 0)
    const legacyHintCount = Number(card?.legacyClearHintCount ?? 0)
    const count = textCount + classCount + tooltipCount + legacyHintCount
    if (count > 0) {
      cleanHomeIssues.push({ botId, count })
      issues.push({
        rule: 'clean-home-absent',
        message: `card ${botId}: marcador legado de Home limpa/pós-/clear aparece ${count}×`,
        botId,
        count
      })
    }
  }
  ruleResults.push({
    id: 'clean-home-absent',
    ok: cleanHomeIssues.length === 0,
    detail: `${cards.length} card(s) verificado(s)`
  })

  const idleChannelIssues = []
  for (const card of cards) {
    const botId = card?.botId ?? ''
    const idleTone = card?.activityTone === 'idle'
    const hasDelegationPill = card?.hasDelegationPill === true
    const workerLines = Number(card?.workerLines ?? 0)
    const delegationSlots = Number(card?.delegationSlots ?? 0)
    const invalidWorkerLines = idleTone && workerLines > 0
    const invalidDelegation = idleTone && !hasDelegationPill && delegationSlots > 0
    if (invalidWorkerLines || invalidDelegation) {
      idleChannelIssues.push({ botId })
      issues.push({
        rule: 'idle-card-no-live-channels',
        message: `card ocioso ${botId}: worker-lines=${workerLines}, delegation-slots=${delegationSlots} (esperado 0)`,
        botId,
        workerLines,
        delegationSlots
      })
    }
  }
  ruleResults.push({
    id: 'idle-card-no-live-channels',
    ok: idleChannelIssues.length === 0,
    detail: `${cards.filter((card) => card?.activityTone === 'idle').length} card(s) ocioso(s) verificado(s)`
  })

  const duplicateIssues = []
  for (const card of cards) {
    const botId = card?.botId ?? ''
    const active = Array.from(new Set((card?.activeChatIds ?? []).filter(Boolean)))
    const secondary = Array.from(new Set((card?.secondaryChatIds ?? []).filter(Boolean)))
    const overlap = active.filter((chatId) => secondary.includes(chatId))
    if (overlap.length > 0) {
      duplicateIssues.push({ botId, chatIds: overlap })
      issues.push({
        rule: 'parallel-chat-not-duplicated',
        message: `card ${botId}: chat paralelo duplicado em .threads e .bot-secondary-chat-row (${overlap.join(', ')})`,
        botId,
        chatIds: overlap
      })
    }
  }
  ruleResults.push({
    id: 'parallel-chat-not-duplicated',
    ok: duplicateIssues.length === 0,
    detail: `${cards.length} card(s) verificado(s)`
  })

  const workerDuplicateIssues = []
  for (const card of cards) {
    const botId = card?.botId ?? ''
    const threadIds = new Set(
      (Array.isArray(card?.workerThreadDispatchIds) ? card.workerThreadDispatchIds : [])
        .map((id) => String(id).trim().toLowerCase())
        .filter(Boolean)
    )
    const subLineIds = new Set(
      (Array.isArray(card?.workerSubLineDispatchIds) ? card.workerSubLineDispatchIds : [])
        .map((id) => String(id).trim().toLowerCase())
        .filter(Boolean)
    )
    const overlap = Array.from(threadIds).filter((id) => subLineIds.has(id))
    if (overlap.length > 0) {
      workerDuplicateIssues.push({ botId, dispatchIds: overlap })
      issues.push({
        rule: 'worker-not-duplicated',
        message: `card ${botId}: worker ativo duplicado em .thread e .bot-worker-sub-line (${overlap.join(', ')})`,
        botId,
        dispatchIds: overlap
      })
    }
  }
  ruleResults.push({
    id: 'worker-not-duplicated',
    ok: workerDuplicateIssues.length === 0,
    detail: `${cards.length} card(s) verificado(s)`
  })

  const taskToggleDuplicateIssues = []
  for (const card of cards) {
    const botId = card?.botId ?? ''
    const duplicates = Array.isArray(card?.taskToggleDuplicates) ? card.taskToggleDuplicates : []
    if (duplicates.length > 0) {
      taskToggleDuplicateIssues.push({ botId, threadKeys: duplicates })
      issues.push({
        rule: 'task-toggle-not-duplicated',
        message: `card ${botId}: toggle de tarefas L3 duplicado com .task-checklist-card.is-collapsed em ${duplicates.join(', ')}`,
        botId,
        threadKeys: duplicates
      })
    }
  }
  ruleResults.push({
    id: 'task-toggle-not-duplicated',
    ok: taskToggleDuplicateIssues.length === 0,
    detail: `${cards.length} card(s) verificado(s)`
  })

  const parentTasksDuplicateIssues = []
  for (const card of cards) {
    const botId = card?.botId ?? ''
    const duplicates = Array.isArray(card?.parentTasksDuplicates) ? card.parentTasksDuplicates : []
    if (duplicates.length > 0) {
      parentTasksDuplicateIssues.push({ botId, nodes: duplicates })
      issues.push({
        rule: 'parent-tasks-not-duplicated',
        message: `card ${botId}: Tarefas do chat-pai duplicadas abaixo dos workers ou fora da barra-pai em ${duplicates.join(', ')}`,
        botId,
        nodes: duplicates
      })
    }
  }
  ruleResults.push({
    id: 'parent-tasks-not-duplicated',
    ok: parentTasksDuplicateIssues.length === 0,
    detail: `${cards.length} card(s) verificado(s)`
  })

  const threadToneIssues = []
  const discreteChatTime = /(?:^|\s)·\s*(?:agora|now|há\s+\d+[smhd]|\d+[smhd]\s+ago|sem atividade|no activity)\b/i
  for (const card of cards) {
    const botId = card?.botId ?? ''
    for (const session of Array.isArray(card?.sessionThreads) ? card.sessionThreads : []) {
      const threadClass = String(session?.threadClass ?? '')
      const stateClass = String(session?.stateClass ?? '')
      const stateText = String(session?.stateText ?? '')
      const active =
        hasClassToken(threadClass, 'is-chat-active') ||
        hasClassToken(threadClass, 'st-chat-active') ||
        hasClassToken(stateClass, 'st-chat-active') ||
        hasClassToken(stateClass, 'st-work') ||
        hasClassToken(stateClass, 'is-chat-active') ||
        /●\s*(?:ativo|active|Executando|Working)\b/i.test(stateText) ||
        discreteChatTime.test(stateText)
      if (!active) continue
      const problems = []
      if (!hasClassToken(threadClass, 'is-chat-active')) problems.push('thread sem is-chat-active')
      if (!hasClassToken(threadClass, 'st-chat-active') && !hasClassToken(stateClass, 'st-chat-active')) {
        problems.push('sem st-chat-active')
      }
      if (hasClassToken(threadClass, 'st-work') || hasClassToken(stateClass, 'st-work')) {
        problems.push('usa st-work verde')
      }
      if (!discreteChatTime.test(stateText)) problems.push('sem tempo discreto · agora/· agora/· há Nm')
      if (/○/.test(stateText)) problems.push('○ solto no tempo do chat')
      if (/Executando|Working/.test(stateText)) problems.push('rótulo legado Executando/Working')
      if (problems.length > 0) {
        threadToneIssues.push({ botId, threadKey: session?.threadKey ?? '', problems })
        issues.push({
          rule: 'active-chat-thread-tone',
          message: `card ${botId}: chat filho ativo (${session?.threadKey ?? '?'}) com tom incorreto: ${problems.join('; ')}`,
          botId,
          problems
        })
      }
    }
    for (const workerThread of Array.isArray(card?.workerThreads) ? card.workerThreads : []) {
      const threadClass = String(workerThread?.threadClass ?? '')
      const stateClass = String(workerThread?.stateClass ?? '')
      const stateText = String(workerThread?.stateText ?? '')
      const tagText = String(workerThread?.tagText ?? '')
      const active =
        hasClassToken(threadClass, 'is-worker-active') ||
        hasClassToken(threadClass, 'st-worker-active') ||
        hasClassToken(stateClass, 'st-worker-active') ||
        hasClassToken(stateClass, 'st-work') ||
        /●\s*(?:rodando|running|Executando|Working)\b/i.test(stateText)
      if (!active) continue
      const problems = []
      if (!hasClassToken(threadClass, 'is-worker-active')) problems.push('thread sem is-worker-active')
      if (!hasClassToken(threadClass, 'st-worker-active') && !hasClassToken(stateClass, 'st-worker-active')) {
        problems.push('sem st-worker-active')
      }
      if (hasClassToken(threadClass, 'st-work') || hasClassToken(stateClass, 'st-work')) {
        problems.push('usa st-work verde')
      }
      if (!/●\s*(?:rodando|running)\b/i.test(stateText)) problems.push('sem rótulo ● rodando/● running')
      if (/Executando|Working/.test(stateText)) problems.push('rótulo legado Executando/Working')
      if (!/⚡\s*WORKER/.test(tagText)) problems.push('sem tag ⚡ WORKER')
      if (problems.length > 0) {
        threadToneIssues.push({ botId, dispatchId: workerThread?.dispatchId ?? '', problems })
        issues.push({
          rule: 'active-worker-thread-tone',
          message: `card ${botId}: worker ativo (${workerThread?.dispatchId ?? '?'}) com tom incorreto: ${problems.join('; ')}`,
          botId,
          problems
        })
      }
    }
  }
  ruleResults.push({
    id: 'active-thread-tone',
    ok: threadToneIssues.length === 0,
    detail: `${cards.length} card(s) verificado(s)`
  })

  const headerScopeIssues = []
  for (const card of cards) {
    const botId = card?.botId ?? ''
    const tone = String(card?.activityTone ?? '')
    const activityPillCount = Number(card?.activityPillCount ?? 0)
    const scopePillCount = Number(card?.scopePillCount ?? 0)
    const activityHeadText = String(card?.activityHeadText ?? '')
    const text = String(card?.text ?? '')
    const problems = []
    if (activityPillCount > 0) {
      if (scopePillCount > 0) problems.push('botScopePill duplicado ao lado das pílulas de atividade')
      if (/ativo agora|active now/i.test(activityHeadText)) {
        problems.push('ativo agora/active now redundante no cabeçalho ativo')
      }
      const workerLabelCount =
        countOccurrences(text, '1 worker ativo') + countOccurrences(text, '1 active worker')
      if (workerLabelCount > 1) problems.push(`pílula de worker ativo repetida ${workerLabelCount}×`)
      const chatLabelCount =
        countOccurrences(text, '1 chat paralelo') + countOccurrences(text, '1 parallel chat')
      if (chatLabelCount > 1) problems.push(`pílula de chat paralelo repetida ${chatLabelCount}×`)
    }
    if (tone === 'idle') {
      if (scopePillCount > 0) problems.push('botScopePill em card ocioso')
      const contradictoryTerms = [
        'worker ativo',
        'workers ativos',
        'active worker',
        'active workers',
        'chat paralelo',
        'chats paralelos',
        'parallel chat',
        'parallel chats'
      ]
      const contradiction = contradictoryTerms.find((term) => countOccurrences(text, term) > 0)
      if (contradiction) {
        problems.push(`card ocioso contradiz Home inativa com "${contradiction}"`)
      }
    }
    if (problems.length > 0) {
      headerScopeIssues.push({ botId, problems })
      issues.push({
        rule: 'header-scope-not-duplicated',
        message: `card ${botId}: ${problems.join('; ')}`,
        botId,
        problems
      })
    }
  }
  ruleResults.push({
    id: 'header-scope-not-duplicated',
    ok: headerScopeIssues.length === 0,
    detail: `${cards.length} card(s) verificado(s)`
  })

  const noteIssues = []
  const openDropdowns = dropdowns.filter((dropdown) => dropdown && dropdown.open !== false)
  for (const dropdown of openDropdowns) {
    const dispatchId = dropdown.dispatchId ?? ''
    const { messageText, progressText } = dropdown
    const hasMessage = typeof messageText === 'string' && messageText.trim().length > 0
    const hasProgress = typeof progressText === 'string' && progressText.trim().length > 0
    if (hasMessage && hasProgress && notesEquivalent(messageText, progressText)) {
      noteIssues.push({ dispatchId })
      issues.push({
        rule: 'worker-notes-deduplicated',
        message: `dropdown ${dispatchId}: Última mensagem e Progresso com texto equivalente/contido`,
        dispatchId
      })
    }
  }
  ruleResults.push({
    id: 'worker-notes-deduplicated',
    ok: noteIssues.length === 0,
    detail: `${openDropdowns.length} dropdown(s) aberto(s) verificado(s)`
  })

  const drawers = Array.isArray(input.drawer)
    ? input.drawer
    : input.drawer && typeof input.drawer === 'object'
      ? [input.drawer]
      : []
  const drawerDoneIssues = []
  const drawerTelemetryIssues = []
  for (const drawer of drawers) {
    if (!drawer || drawer.open !== true) continue
    const doneText = String(drawer.doneText ?? '')
    const previewCount = Number(drawer.previewCount ?? 0)
    if (drawer.doneExpanded === true && previewCount > 0) {
      drawerDoneIssues.push({ problems: ['preview truncado visível com Pronto quando expandido'] })
    }
    if (drawer.doneExpanded === true && /Próximo passo|Next step/i.test(doneText)) {
      drawerDoneIssues.push({ problems: ['Próximo passo dentro de Pronto quando'] })
    }
    if (drawer.nextBannerPresent === true && drawer.nextBannerInsideDone === true) {
      drawerDoneIssues.push({ problems: ['banner Próximo passo dentro de Pronto quando'] })
    }
    if (drawer.runningStatus === true && Number(drawer.liveTelemetryCount ?? 0) > 0) {
      const partialCount = Number(drawer.partialTelemetryCount ?? 0)
      const hasPartialPill = drawer.metaHasPartialUsage === true
      if (partialCount > 0 || hasPartialPill) {
        drawerTelemetryIssues.push({
          problems: ['alerta âmbar parcial em item em andamento com telemetria ao vivo']
        })
      }
    }
  }
  for (const entry of drawerDoneIssues) {
    issues.push({
      rule: 'drawer-done-no-duplicate',
      message: `Pronto quando: ${entry.problems.join('; ')}`
    })
  }
  ruleResults.push({
    id: 'drawer-done-no-duplicate',
    ok: drawerDoneIssues.length === 0,
    detail: `${drawers.filter((drawer) => drawer?.open === true).length} Drawer(s) verificado(s)`
  })
  for (const entry of drawerTelemetryIssues) {
    issues.push({
      rule: 'drawer-running-no-false-partial',
      message: `Drawer em andamento: ${entry.problems.join('; ')}`
    })
  }
  ruleResults.push({
    id: 'drawer-running-no-false-partial',
    ok: drawerTelemetryIssues.length === 0,
    detail: `${drawers.filter((drawer) => drawer?.open === true).length} Drawer(s) verificado(s)`
  })

  const tokenEntries = drawers.flatMap((drawer) =>
    Array.isArray(drawer?.inspectorTokens) ? drawer.inspectorTokens : []
  )
  const tokenSpacingIssues = []
  const gluedTokenPattern = /[\d.,kKmM][↻↓↑]|[↻↓↑][\d.,]/u
  for (const entry of tokenEntries) {
    const segments = Array.isArray(entry?.segments) ? entry.segments.map((segment) => String(segment ?? '')) : []
    const text = String(entry?.text ?? segments.join(' '))
    const problems = []
    if (gluedTokenPattern.test(text)) problems.push(`tokens colados: "${text}"`)
    for (const segment of segments) {
      if (/[↻↓↑]/.test(segment) && !/^[↻↓↑]\s+\S/.test(segment)) {
        problems.push(`segmento sem espaço após seta: "${segment}"`)
      }
    }
    if (problems.length > 0) tokenSpacingIssues.push({ text, problems })
  }
  for (const entry of tokenSpacingIssues) {
    issues.push({
      rule: 'inspector-token-spacing',
      message: `Inspetor: ${entry.problems.join('; ')}`
    })
  }
  ruleResults.push({
    id: 'inspector-token-spacing',
    ok: tokenSpacingIssues.length === 0,
    detail: `${tokenEntries.length} bloco(s) de tokens no Inspetor verificado(s)`
  })

  const baseDeltaEntries = Array.isArray(input.baseDelta) ? input.baseDelta : []
  const baseDeltaIssues = []
  for (const entry of baseDeltaEntries) {
    const color = String(entry?.backgroundColor ?? '')
    if (isLavenderColor(color)) {
      baseDeltaIssues.push({ selector: entry?.selector ?? '', color })
    }
  }
  for (const entry of baseDeltaIssues) {
    issues.push({
      rule: 'base-delta-no-lavender',
      message: `Base + Δ com preenchimento roxo lavanda em ${entry.selector || 'barra'} (${entry.color})`
    })
  }
  ruleResults.push({
    id: 'base-delta-no-lavender',
    ok: baseDeltaIssues.length === 0,
    detail: `${baseDeltaEntries.length} elemento(s) Base + Δ verificado(s)`
  })

  const graphEdges = drawers.flatMap((drawer) =>
    Array.isArray(drawer?.graphEdges) ? drawer.graphEdges : []
  )
  const graphValidatorNodes = drawers.flatMap((drawer) =>
    Array.isArray(drawer?.graphNodes)
      ? drawer.graphNodes.filter((node) => node?.kind === 'validator')
      : []
  )
  const graphChainIssues = []
  const validationEdges = graphEdges.filter((edge) => edge?.kind === 'validation')
  if (graphValidatorNodes.length > 0 && validationEdges.length === 0) {
    graphChainIssues.push('nós Validador sem arestas de validação')
  }
  for (const node of graphValidatorNodes) {
    const nodeId = String(node?.id ?? '')
    if (nodeId && !graphEdges.some((edge) => String(edge?.id ?? '').includes(nodeId))) {
      graphChainIssues.push(`Validador ${nodeId} fora da cadeia real do Grafo`)
    }
  }
  for (const problem of graphChainIssues) {
    issues.push({ rule: 'exec-graph-real-chain', message: `Grafo: ${problem}` })
  }
  ruleResults.push({
    id: 'exec-graph-real-chain',
    ok: graphChainIssues.length === 0,
    detail: `${graphValidatorNodes.length} Validador(es) e ${graphEdges.length} aresta(s) verificadas`
  })

  return { ok: issues.length === 0, issues, results: ruleResults }
}

function parseRgbColor(value) {
  const match = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(String(value ?? ''))
  if (!match) return null
  return { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]) }
}

function isLavenderColor(value) {
  const rgb = parseRgbColor(value)
  if (!rgb) return false
  return rgb.b >= 200 && rgb.b - rgb.r >= 30 && rgb.b - rgb.g >= 40 && rgb.r >= 130 && rgb.r <= 215 && rgb.g >= 110 && rgb.g <= 190
}

function toggleProbe(id, dispatchId, selectorSuffix, open, extra = {}) {
  return {
    id,
    kind: 'toggle',
    selector: `.thread[data-thread-key="${dispatchId}"] ${selectorSuffix}`,
    threadKey: dispatchId,
    expected: { open },
    ...extra
  }
}

const CLICK_PROBES = {
  'clean-home-idle': () => [
    {
      id: 'expand-recent-collapse',
      kind: 'static',
      selector:
        '.bot-card[data-bot-card="bot-chefe-entrega"] [data-bot-recent-collapse-toggle="bot-chefe-entrega"]'
    },
    {
      id: 'ended-chat-title-open-bot',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-chefe-entrega"] .bot-secondary-chat-link',
      expected: {
        botId: 'bot-chefe-entrega',
        chatId: 'a1530001-0000-4000-8000-000000000002',
        exclusive: true
      }
    },
    {
      id: 'ended-chat-origin-open-bot',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-chefe-entrega"] .bot-secondary-chat-origin-link',
      expected: {
        botId: 'bot-auditor-noturno',
        chatId: 'a1530001-0000-4000-8000-000000000009',
        exclusive: true
      }
    },
    {
      id: 'ended-chat-origin-avatar-open-bot',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-chefe-entrega"] .bot-secondary-chat-origin-link .chat-origin-avatar',
      expected: {
        botId: 'bot-auditor-noturno',
        chatId: 'a1530001-0000-4000-8000-000000000009',
        exclusive: true
      }
    },
    {
      id: 'ended-chat-origin-avatar-ring-open-bot',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-chefe-entrega"] .bot-secondary-chat-origin-link',
      expected: {
        botId: 'bot-auditor-noturno',
        chatId: 'a1530001-0000-4000-8000-000000000009',
        exclusive: true
      }
    },
    {
      id: 'ended-chat-clean-title-open-bot',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-chefe-entrega"] .bot-secondary-chat-link .bot-secondary-chat-title',
      expected: {
        botId: 'bot-chefe-entrega',
        chatId: 'a1530001-0000-4000-8000-000000000002',
        exclusive: true
      }
    },
    {
      id: 'ended-chat-pill-open-bot',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-chefe-entrega"] .bot-secondary-chat-link .bot-secondary-chat-meta',
      expected: {
        botId: 'bot-chefe-entrega',
        chatId: 'a1530001-0000-4000-8000-000000000002',
        exclusive: true
      }
    },
    {
      id: 'bot-home-name',
      kind: 'bot-home-name',
      selector: '.bot-card[data-bot-card="bot-chefe-entrega"] .bot-home-name',
      expected: { botId: 'bot-chefe-entrega', forbiddenChatId: 'a1530001-0000-4000-8000-000000000002' }
    }
  ],
  'worker-plus-chat-running': () => [
    {
      id: 'worker2-title-closed',
      kind: 'open-workspace',
      selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-title-link',
      expected: { workspaceId: 'ws-ui153-team-flow' }
    },
    {
      id: 'worker2-copy-dispatch',
      kind: 'copy',
      selector:
        '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-legend [data-copy-dispatch-id="ctx_ui153_orca_dev_w2"]',
      expected: { dispatchId: 'ctx_ui153_orca_dev_w2' }
    },
    {
      id: 'worker2-static-icon-no-action',
      kind: 'static',
      selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-row-1 > .worker-icon'
    },
    {
      id: 'worker2-static-worker-label-no-action',
      kind: 'static',
      selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-legend .thread-worker-name'
    },
    {
      ...toggleProbe('worker2-tools-open', 'ctx_ui153_orca_dev_w2', '.thread-tool-log-toggle', true, {
        target: 'toolLog'
      }),
      kind: 'tool-log-toggle'
    },
    {
      ...toggleProbe('worker2-tools-close', 'ctx_ui153_orca_dev_w2', '.thread-tool-log-toggle', false, {
        target: 'toolLog'
      }),
      kind: 'tool-log-toggle'
    },
    toggleProbe('worker2-metrics-open', 'ctx_ui153_orca_dev_w2', '.metrics-dd-btn', true, {
      target: 'chart'
    }),
    toggleProbe('worker2-metrics-close', 'ctx_ui153_orca_dev_w2', '.metrics-dd-btn', false, {
      target: 'chart'
    }),
    {
      id: 'session-title-open-bot',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-orca-dev"] .thread.session .thread-chat-title',
      expected: { botId: 'bot-orca-dev', chatId: 'a1530002-0000-4000-8000-000000000002' }
    },
    {
      id: 'bot-home-name',
      kind: 'bot-home-name',
      selector: '.bot-card[data-bot-card="bot-orca-dev"] .bot-home-name',
      expected: { botId: 'bot-orca-dev', parallelChatId: 'a1530002-0000-4000-8000-000000000002' }
    }
  ],
  'parallel-chat-running': () => [
    {
      id: 'session-title-open-bot',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-validador-entregas"] .thread.session .thread-chat-title',
      expected: { botId: 'bot-validador-entregas', chatId: 'a1530003-0000-4000-8000-000000000002' }
    },
    {
      id: 'bot-home-name',
      kind: 'bot-home-name',
      selector: '.bot-card[data-bot-card="bot-validador-entregas"] .bot-home-name',
      expected: { botId: 'bot-validador-entregas', parallelChatId: 'a1530003-0000-4000-8000-000000000002' }
    },
    {
      id: 'expand-idle-home',
      kind: 'static',
      selector:
        '.bot-card[data-bot-card="bot-validador-entregas"] [data-bot-home-collapse-toggle="bot-validador-entregas"]'
    }
  ],
  'home-active-with-chart': () => [
    {
      id: 'expand-recent-collapse',
      kind: 'static',
      selector:
        '.bot-card[data-bot-card="bot-team-lead-3d"] [data-bot-recent-collapse-toggle="bot-team-lead-3d"]'
    },
    {
      id: 'ended-chat-title-open-bot',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-team-lead-3d"] .bot-secondary-chat-link',
      expected: { botId: 'bot-team-lead-3d', chatId: 'a1530004-0000-4000-8000-000000000002' }
    },
    {
      id: 'bot-home-name',
      kind: 'bot-home-name',
      selector: '.bot-card[data-bot-card="bot-team-lead-3d"] .bot-home-name',
      expected: { botId: 'bot-team-lead-3d', forbiddenChatId: 'a1530004-0000-4000-8000-000000000002' }
    }
  ],
  'narrow-vs-wide': () => [
    {
      id: 'arquiteto-expand-recent-collapse',
      kind: 'static',
      selector:
        '.bot-card[data-bot-card="bot-arquiteto-cloud"] [data-bot-recent-collapse-toggle="bot-arquiteto-cloud"]'
    },
    {
      id: 'arquiteto-expand-idle-home',
      kind: 'static',
      selector:
        '.bot-card[data-bot-card="bot-arquiteto-cloud"] [data-bot-home-collapse-toggle="bot-arquiteto-cloud"]'
    },
    {
      id: 'arquiteto-worker-title-closed',
      kind: 'open-workspace',
      selector: '.thread[data-thread-key="ctx_ui153_arquiteto_w1"] .thread-title-link',
      expected: {
        workspaceId: 'ws-ui153-infra',
        sessionId: 'a1530005-0000-4000-8000-0000000000aa'
      }
    },
    {
      id: 'arquiteto-copy-dispatch',
      kind: 'copy',
      selector:
        '.thread[data-thread-key="ctx_ui153_arquiteto_w1"] .thread-legend [data-copy-dispatch-id="ctx_ui153_arquiteto_w1"]',
      expected: { dispatchId: 'ctx_ui153_arquiteto_w1' }
    },
    toggleProbe('arquiteto-metrics-open', 'ctx_ui153_arquiteto_w1', '.metrics-dd-btn', true, {
      target: 'chart'
    }),
    toggleProbe('arquiteto-metrics-close', 'ctx_ui153_arquiteto_w1', '.metrics-dd-btn', false, {
      target: 'chart'
    }),
    {
      id: 'arquiteto-ended-chat',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-arquiteto-cloud"] .bot-secondary-chat-link',
      expected: { botId: 'bot-arquiteto-cloud', chatId: 'a1530005-0000-4000-8000-000000000002' }
    },
    {
      id: 'arquiteto-static-icon-no-action',
      kind: 'static',
      selector: '.thread[data-thread-key="ctx_ui153_arquiteto_w1"] .thread-row-1 > .worker-icon'
    },
    {
      id: 'arquiteto-static-worker-label-no-action',
      kind: 'static',
      selector: '.thread[data-thread-key="ctx_ui153_arquiteto_w1"] .thread-legend .thread-worker-name'
    },
    {
      id: 'integrador-running-chat',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-integrador-api"] .thread.session .thread-chat-title',
      expected: { botId: 'bot-integrador-api', chatId: 'a1530005-0000-4000-8000-000000000005' }
    },
    {
      id: 'analista-bot-home-name',
      kind: 'bot-home-name',
      selector: '.bot-card[data-bot-card="bot-analista-qa"] .bot-home-name',
      expected: { botId: 'bot-analista-qa' }
    },
    {
      id: 'integrador-bot-home-name',
      kind: 'bot-home-name',
      selector: '.bot-card[data-bot-card="bot-integrador-api"] .bot-home-name',
      expected: { botId: 'bot-integrador-api', parallelChatId: 'a1530005-0000-4000-8000-000000000005' }
    }
  ],
  'light-theme-and-en': () => [
    {
      id: 'release-expand-recent-collapse',
      kind: 'static',
      selector:
        '.bot-card[data-bot-card="bot-release-captain"] [data-bot-recent-collapse-toggle="bot-release-captain"]'
    },
    {
      id: 'release-origin-open-bot-en',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-release-captain"] .bot-secondary-chat-origin-link',
      expected: {
        botId: 'bot-platform-dev',
        chatId: 'a1530006-0000-4000-8000-000000000009',
        exclusive: true
      }
    },
    {
      id: 'release-title-open-bot-en',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-release-captain"] .bot-secondary-chat-link',
      expected: {
        botId: 'bot-release-captain',
        chatId: 'a1530006-0000-4000-8000-000000000002',
        exclusive: true
      }
    },
    {
      id: 'platform-expand-recent-collapse',
      kind: 'static',
      selector:
        '.bot-card[data-bot-card="bot-platform-dev"] [data-bot-recent-collapse-toggle="bot-platform-dev"]'
    },
    {
      id: 'platform-expand-idle-home',
      kind: 'static',
      selector:
        '.bot-card[data-bot-card="bot-platform-dev"] [data-bot-home-collapse-toggle="bot-platform-dev"]'
    },
    {
      id: 'validator-expand-idle-home',
      kind: 'static',
      selector:
        '.bot-card[data-bot-card="bot-delivery-validator"] [data-bot-home-collapse-toggle="bot-delivery-validator"]'
    },
    {
      id: 'platform-worker-title-closed',
      kind: 'open-workspace',
      selector: '.thread[data-thread-key="ctx_ui153_platform_w1"] .thread-title-link',
      expected: { workspaceId: 'ws-ui153-telemetry' }
    },
    {
      id: 'platform-copy-dispatch',
      kind: 'copy',
      selector:
        '.thread[data-thread-key="ctx_ui153_platform_w1"] .thread-legend [data-copy-dispatch-id="ctx_ui153_platform_w1"]',
      expected: { dispatchId: 'ctx_ui153_platform_w1' }
    },
    toggleProbe('platform-metrics-open', 'ctx_ui153_platform_w1', '.metrics-dd-btn', true, {
      target: 'chart'
    }),
    toggleProbe('platform-metrics-close', 'ctx_ui153_platform_w1', '.metrics-dd-btn', false, {
      target: 'chart'
    }),
    {
      id: 'platform-ended-chat',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-platform-dev"] .bot-secondary-chat-link',
      expected: { botId: 'bot-platform-dev', chatId: 'a1530006-0000-4000-8000-000000000004' }
    },
    {
      id: 'validator-running-chat',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-delivery-validator"] .thread.session .thread-chat-title',
      expected: { botId: 'bot-delivery-validator', chatId: 'a1530006-0000-4000-8000-000000000006' }
    },
    {
      id: 'release-bot-home-name',
      kind: 'bot-home-name',
      selector: '.bot-card[data-bot-card="bot-release-captain"] .bot-home-name',
      expected: { botId: 'bot-release-captain', forbiddenChatId: 'a1530006-0000-4000-8000-000000000002' }
    },
    {
      id: 'validator-bot-home-name',
      kind: 'bot-home-name',
      selector: '.bot-card[data-bot-card="bot-delivery-validator"] .bot-home-name',
      expected: { botId: 'bot-delivery-validator', parallelChatId: 'a1530006-0000-4000-8000-000000000006' }
    }
  ],
  'drawer-item-insights': () => [
    {
      id: 'open-item-143-drawer',
      kind: 'open-item-drawer',
      selector: '.pipe-row[data-open-item="local:bot-orca-insights:143"]',
      waitFor:
        '.drawer:not([hidden]):has([data-exec-graph-node="handoff:handoff-ui143"]) .insights-section[data-dom-key="drawer-insights"]',
      expected: { itemNumber: 143, itemTitleIncludes: 'Drawer com insights' }
    },
    {
      id: 'exec-graph-toggle-list',
      kind: 'exec-view-toggle',
      selector: '.drawer [data-exec-view="list"]',
      expected: { view: 'list' }
    },
    {
      id: 'exec-graph-toggle-graph',
      kind: 'exec-view-toggle',
      selector: '.drawer [data-exec-view="graph"]',
      expected: { view: 'graph' }
    },
    {
      id: 'exec-graph-click-handoff',
      kind: 'exec-graph-node',
      selector: '.drawer [data-exec-graph-node="handoff:handoff-ui143"]',
      nodeId: 'handoff:handoff-ui143',
      expected: { nodeId: 'handoff:handoff-ui143' }
    },
    {
      id: 'exec-graph-click-w2',
      kind: 'exec-graph-node',
      selector: '.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w2"]',
      nodeId: 'worker:ctx_ui143_orca_insights_w2',
      expected: { nodeId: 'worker:ctx_ui143_orca_insights_w2' }
    },
    {
      id: 'exec-graph-click-validator-r1',
      kind: 'exec-graph-node',
      selector: '.drawer [data-exec-graph-node="validator:sess-ui143-val-r1"]',
      nodeId: 'validator:sess-ui143-val-r1',
      expected: { nodeId: 'validator:sess-ui143-val-r1' }
    },
    {
      id: 'exec-graph-click-w3',
      kind: 'exec-graph-node',
      selector: '.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w3"]',
      nodeId: 'worker:ctx_ui143_orca_insights_w3',
      expected: { nodeId: 'worker:ctx_ui143_orca_insights_w3' }
    }
  ],
  'bot-card-visibility': () => [
    {
      id: 'active-chat-open-bot',
      kind: 'open-bot',
      selector: '.bot-card[data-bot-card="bot-vis-chat"] .bot-secondary-chat-link',
      expected: { botId: 'bot-vis-chat', chatId: 'a1600001-0000-4000-8000-000000000002' }
    },
    {
      id: 'recent-idle-bot-home-name',
      kind: 'bot-home-name',
      selector: '.bot-card[data-bot-card="bot-vis-recent"] .bot-home-name',
      expected: { botId: 'bot-vis-recent', forbiddenChatId: 'a1600000-0000-4000-8000-000000000002' }
    },
    {
      id: 'activity-head-no-action',
      kind: 'static',
      selector: '.bot-card[data-bot-card="bot-vis-recent"] [data-bot-activity-head="bot-vis-recent"]'
    },
    {
      id: 'recent-idle-home-expand',
      kind: 'static',
      selector:
        '.bot-card[data-bot-card="bot-vis-recent"] [data-bot-home-collapse-toggle="bot-vis-recent"]'
    }
  ]
}

export function getClickProbes(scenarioId) {
  const factory = CLICK_PROBES[scenarioId]
  if (!factory) return []
  return factory().map((probe) => ({
    ...probe,
    expected: { ...(probe.expected ?? {}) }
  }))
}

const ROUND_DETAIL_PROBES = {
  'home-active-with-chart': () => [
    {
      id: 'chart-rn-bar-rounds-details',
      kind: 'round-detail',
      selector: '.bot-card[data-bot-card="bot-team-lead-3d"] .bot-chart-area .bot-bar-col.is-last',
      waitFor: '.bot-card[data-bot-card="bot-team-lead-3d"] .round-tools-popover .round-tool-row',
      expected: {
        provider: 'antigravity',
        sessionId: 'a1530004-0000-4000-8000-000000000001',
        minRows: 4,
        tools: ['read_file', 'run_command', 'grep', 'bash'],
        statuses: ['completed', 'error', 'running'],
        targets: ['src/panel/charts.ts', 'npm run test:file -- src/ui-audit.test.ts', 'rounds:details lazy RPC', 'src/panel/actions.ts'],
        durations: ['~2s', '~5s', '~1s']
      }
    }
  ]
}

export function getRoundDetailProbes(scenarioId) {
  const factory = ROUND_DETAIL_PROBES[scenarioId]
  if (!factory) return []
  return factory().map((probe) => ({
    ...probe,
    expected: { ...(probe.expected ?? {}) }
  }))
}

function normalizeDropdownStateMap(dropdowns) {
  const source = dropdowns && typeof dropdowns === 'object' ? dropdowns : {}
  const normalized = {}
  for (const key of Object.keys(source).sort()) {
    const item = source[key] ?? {}
    normalized[key] = {
      body: Boolean(item.body),
      chartOpen: Boolean(item.chartOpen),
      toggleAria: item.toggleAria === null || item.toggleAria === undefined ? null : Boolean(item.toggleAria),
      pillAria: item.pillAria === null || item.pillAria === undefined ? null : Boolean(item.pillAria),
      toolLogOpen: Boolean(item.toolLogOpen),
      toolLogAria: item.toolLogAria === null || item.toolLogAria === undefined ? null : Boolean(item.toolLogAria),
      toolToggleText: String(item.toolToggleText ?? ''),
      looseTelemetry: Number(item.looseTelemetry ?? 0),
      toolLogOverflow: Boolean(item.toolLogOverflow),
      toolLogCollisions: Number(item.toolLogCollisions ?? 0)
    }
  }
  return normalized
}

function diffDropdownStates(beforeDropdowns, afterDropdowns) {
  const before = normalizeDropdownStateMap(beforeDropdowns)
  const after = normalizeDropdownStateMap(afterDropdowns)
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).sort()
  const changed = []
  for (const key of keys) {
    if (JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null)) changed.push(key)
  }
  return { before, after, changed }
}

export function evaluateClickContract(input = {}) {
  const scenarioId = input.scenarioId ?? ''
  const probes = Array.isArray(input.probes) ? input.probes : []
  const issues = []
  const warnings = []
  const results = []

  for (const probe of probes) {
    const probeIssues = []
    const id = probe?.id ?? probe?.selector ?? 'probe'
    const kind = probe?.kind ?? ''
    if (probe?.clickError) {
      const message = `${id}: clique real falhou (${probe.clickError})`
      issues.push({ probeId: id, message })
      results.push({
        id,
        kind,
        selector: probe?.selector ?? '',
        ok: false,
        issues: [message],
        actions: []
      })
      continue
    }
    const expected = probe?.expected ?? {}
    const actions = Array.isArray(probe?.actions) ? probe.actions : []
    const beforeDropdowns = probe?.before?.dropdowns ?? probe?.before ?? {}
    const afterDropdowns = probe?.after?.dropdowns ?? probe?.after ?? {}
    const beforeGraph = probe?.before?.execGraph ?? probe?.beforeGraph ?? null
    const afterGraph = probe?.after?.execGraph ?? probe?.afterGraph ?? null
    const { before, after, changed } = diffDropdownStates(beforeDropdowns, afterDropdowns)
    const addIssue = (message) => probeIssues.push(`${id}: ${message}`)
    const openBotActions = actions.filter((action) => action?.method === 'action:open-bot')
    const openWorkspaceActions = actions.filter((action) => action?.method === 'action:open-workspace')
    const navigationActions = actions.filter((action) => NAVIGATION_METHODS.includes(action?.method))
    const clipboardActions = actions.filter(
      (action) =>
        action?.type === 'clipboard.writeText' || action?.method === 'navigator.clipboard.writeText'
    )
    const requireDropdownUnchanged = () => {
      if (changed.length > 0) {
        addIssue(`dropdown alterado sem permissão (${changed.join(', ')})`)
      }
    }
    const requireNoNavigation = () => {
      if (navigationActions.length > 0) {
        addIssue(`ação de navegação inesperada: ${navigationActions.map((action) => action.method).join(', ')}`)
      }
    }

    switch (kind) {
      case 'bot-home-name': {
        if (openBotActions.length === 0) addIssue('ação action:open-bot ausente')
        const wrongBot = openBotActions.filter((action) => (action.payload?.botId ?? '') !== (expected.botId ?? ''))
        if (wrongBot.length > 0) {
          addIssue(`action:open-bot com botId diferente do esperado (${expected.botId ?? ''})`)
        }
        requireDropdownUnchanged()
        const chatIds = openBotActions.map((action) => action.payload?.chatId ?? null)
        if (expected.forbiddenChatId && chatIds.includes(expected.forbiddenChatId)) {
          addIssue(`payload.chatId herdou o chat encerrado ${expected.forbiddenChatId}`)
        }
        if (expected.parallelChatId && chatIds.includes(expected.parallelChatId)) {
          warnings.push({
            code: PRODUCTION_WARNING_CODES.botHomeInheritsParallelChatId,
            scenarioId,
            probeId: id,
            selector: probe.selector ?? '',
            chatId: expected.parallelChatId,
            message:
              'bot-home-name herdou o chatId do chat paralelo (achado #1 do Estágio 1; lock de src/)'
          })
        }
        break
      }
      case 'open-bot': {
        if (openBotActions.length === 0) {
          addIssue('ação action:open-bot ausente')
        } else {
          for (const action of openBotActions) {
            if ((action.payload?.chatId ?? null) !== (expected.chatId ?? null)) {
              addIssue(`action:open-bot com chatId ${action.payload?.chatId ?? null}, esperado ${expected.chatId ?? null}`)
            }
            if (expected.botId && (action.payload?.botId ?? '') !== expected.botId) {
              addIssue(`action:open-bot com botId ${action.payload?.botId ?? ''}, esperado ${expected.botId}`)
            }
          }
          if (expected.exclusive === true) {
            if (openBotActions.length !== 1) {
              addIssue(`esperado exatamente 1 action:open-bot, recebido ${openBotActions.length}`)
            }
            if (openWorkspaceActions.length > 0) {
              addIssue('ação action:open-workspace inesperada junto com action:open-bot')
            }
          }
        }
        requireDropdownUnchanged()
        break
      }
      case 'open-workspace': {
        if (openWorkspaceActions.length === 0) {
          addIssue('ação action:open-workspace ausente')
        } else {
          for (const action of openWorkspaceActions) {
            if ((action.payload?.workspaceId ?? '') !== (expected.workspaceId ?? '')) {
              addIssue(
                `action:open-workspace com workspaceId ${action.payload?.workspaceId ?? ''}, esperado ${expected.workspaceId ?? ''}`
              )
            }
            if (expected.sessionId && (action.payload?.sessionId ?? '') !== expected.sessionId) {
              addIssue(
                `action:open-workspace com sessionId ${action.payload?.sessionId ?? ''}, esperado ${expected.sessionId}`
              )
            }
          }
        }
        requireDropdownUnchanged()
        break
      }
      case 'toggle': {
        const threadKey = probe?.threadKey ?? ''
        if (!threadKey) addIssue('threadKey ausente no probe de toggle')
        const expectedOpen = Boolean(expected.open)
        const targetChart = probe?.target === 'chart'
        const beforeState = before[threadKey] ?? null
        const afterState = after[threadKey] ?? null
        if (!beforeState || !afterState) {
          addIssue(`thread ${threadKey} não encontrado no estado de dropdowns`)
        } else {
          const beforeField = targetChart ? beforeState.chartOpen : beforeState.body
          const afterField = targetChart ? afterState.chartOpen : afterState.body
          if (beforeField === expectedOpen) {
            addIssue(
              `${targetChart ? 'gráfico' : 'dropdown'} já estava ${expectedOpen ? 'aberto' : 'fechado'} antes do clique`
            )
          }
          if (afterField !== expectedOpen) {
            addIssue(
              `${targetChart ? 'gráfico' : 'dropdown'} deveria ficar ${expectedOpen ? 'aberto' : 'fechado'} após o clique`
            )
          }
          if (targetChart) {
            if (afterState.pillAria !== null && afterState.pillAria !== expectedOpen) {
              addIssue(`aria-expanded do .metrics-dd-btn=${afterState.pillAria}, esperado ${expectedOpen}`)
            }
          } else {
            if (afterState.toggleAria !== null && afterState.toggleAria !== expectedOpen) {
              addIssue(`aria-expanded do .thread-toggle=${afterState.toggleAria}, esperado ${expectedOpen}`)
            }
          }
        }
        if (changed.length !== 1 || changed[0] !== threadKey) {
          addIssue(`dropdowns alterados deveriam ser só ${threadKey}, mas foram: ${changed.join(', ') || 'nenhum'}`)
        }
        requireNoNavigation()
        break
      }
      case 'tool-log-toggle': {
        const threadKey = probe?.threadKey ?? ''
        if (!threadKey) addIssue('threadKey ausente no probe de tool log')
        const expectedOpen = Boolean(expected.open)
        const beforeState = before[threadKey] ?? null
        const afterState = after[threadKey] ?? null
        if (!beforeState || !afterState) {
          addIssue(`thread ${threadKey} não encontrado no estado de dropdowns`)
        } else {
          if (beforeState.toolLogOpen === expectedOpen) {
            addIssue(`log de tools já estava ${expectedOpen ? 'aberto' : 'fechado'} antes do clique`)
          }
          if (afterState.toolLogOpen !== expectedOpen) {
            addIssue(`log de tools deveria ficar ${expectedOpen ? 'aberto' : 'fechado'} após o clique`)
          }
          if (afterState.toolLogAria !== expectedOpen) {
            addIssue(`aria-expanded do .thread-tool-log-toggle=${afterState.toolLogAria}, esperado ${expectedOpen}`)
          }
          const arrow = expectedOpen ? '▾ Tools' : '▸ Tools'
          if (!afterState.toolToggleText.includes(arrow)) {
            addIssue(`texto do toggle de tools "${afterState.toolToggleText}" não contém "${arrow}"`)
          }
          if (beforeState.body !== afterState.body || beforeState.chartOpen !== afterState.chartOpen) {
            addIssue('abertura de tools alterou corpo/gráfico do subcard')
          }
          if (expectedOpen) {
            if (afterState.looseTelemetry > 0) {
              addIssue(`.worker-telemetry solta presente (${afterState.looseTelemetry}×)`)
            }
            if (afterState.toolLogOverflow) {
              addIssue('overflow horizontal detectado com o log de tools aberto')
            }
            if (afterState.toolLogCollisions > 0) {
              addIssue(`colisão de geometria com o log de tools aberto (${afterState.toolLogCollisions}×)`)
            }
          }
        }
        if (changed.length !== 1 || changed[0] !== threadKey) {
          addIssue(`dropdowns alterados deveriam ser só ${threadKey}, mas foram: ${changed.join(', ') || 'nenhum'}`)
        }
        requireNoNavigation()
        break
      }
      case 'open-item-drawer': {
        const drawerOpens = actions.filter((action) => action?.method === 'ui.drawer.open')
        if (drawerOpens.length === 0) {
          addIssue('ação ui.drawer.open ausente (Drawer não abriu)')
        } else {
          for (const action of drawerOpens) {
            if (action.payload?.open === false) addIssue('ui.drawer.open com payload.open=false')
            if (
              expected.itemTitleIncludes &&
              !String(action.payload?.itemTitle ?? '').includes(expected.itemTitleIncludes)
            ) {
              addIssue(`itemTitle do Drawer não contém "${expected.itemTitleIncludes}"`)
            }
          }
        }
        const insightsRequests = actions.filter((action) => action?.method === 'action:item-insights')
        if (insightsRequests.length === 0) {
          addIssue('RPC action:item-insights ausente ao abrir o Drawer')
        } else {
          for (const action of insightsRequests) {
            if (
              expected.itemNumber !== undefined &&
              Number(action.payload?.itemNumber) !== Number(expected.itemNumber)
            ) {
              addIssue(
                `action:item-insights com itemNumber ${action.payload?.itemNumber}, esperado ${expected.itemNumber}`
              )
            }
          }
        }
        if (openBotActions.length > 0) {
          addIssue(`ação de navegação inesperada: ${openBotActions.map((action) => action.method).join(', ')}`)
        }
        if (openWorkspaceActions.length > 0) {
          addIssue(
            `ação de navegação inesperada: ${openWorkspaceActions.map((action) => action.method).join(', ')}`
          )
        }
        requireDropdownUnchanged()
        break
      }
      case 'exec-graph-node': {
        const nodeId = String(probe?.nodeId ?? expected.nodeId ?? '')
        if (!nodeId) addIssue('nodeId ausente no probe do grafo')
        if (!afterGraph) {
          addIssue('estado do grafo ausente após o clique')
        } else {
          if (afterGraph.view && afterGraph.view !== 'graph') {
            addIssue(`visão após clique em nó deveria ser graph, mas foi ${afterGraph.view}`)
          }
          if (afterGraph.selectedNodeId !== nodeId) {
            addIssue(`nó selecionado ${afterGraph.selectedNodeId ?? 'nenhum'}, esperado ${nodeId}`)
          }
          if (afterGraph.inspectorNodeId !== nodeId) {
            addIssue(`inspetor ${afterGraph.inspectorNodeId ?? 'ausente'}, esperado ${nodeId}`)
          }
          if (afterGraph.inspectorHasContent === false) {
            addIssue('inspetor vazio após clique em nó do grafo')
          }
          if (Number(afterGraph.graphNodeCount ?? 0) < 1) {
            addIssue('grafo sem nós após clique')
          }
          if (beforeGraph && beforeGraph.selectedNodeId === nodeId) {
            addIssue('nó já estava selecionado antes do clique')
          }
        }
        requireNoNavigation()
        requireDropdownUnchanged()
        break
      }
      case 'round-detail': {
        requireNoNavigation()
        requireDropdownUnchanged()
        const trigger = probe?.trigger ?? {}
        const roundRequests = actions.filter((entry) => entry?.method === 'rounds:details')
        if (roundRequests.length === 0) {
          addIssue('RPC lazy rounds:details ausente após clique na barra RN')
        } else {
          for (const request of roundRequests) {
            const payload = request?.payload ?? {}
            const expectedProvider = expected.provider ?? trigger.provider ?? ''
            if (expectedProvider && payload.provider !== expectedProvider) {
              addIssue(`rounds:details provider ${payload.provider ?? '?'}, esperado ${expectedProvider}`)
            }
            if (trigger.provider && payload.provider !== trigger.provider) {
              addIssue(`rounds:details provider ${payload.provider ?? '?'} diverge da barra (${trigger.provider})`)
            }
            const expectedSession = expected.sessionId ?? trigger.sessionId ?? ''
            if (expectedSession && payload.sessionId !== expectedSession) {
              addIssue(`rounds:details sessionId ${payload.sessionId ?? '?'}, esperado ${expectedSession}`)
            }
            const expectedRound = expected.roundIndex ?? trigger.roundIndex
            if (
              expectedRound !== undefined &&
              Number.isFinite(Number(expectedRound)) &&
              Number(payload.roundIndex) !== Number(expectedRound)
            ) {
              addIssue(`rounds:details roundIndex ${payload.roundIndex ?? '?'}, esperado ${expectedRound}`)
            }
          }
        }
        const popover = probe?.after?.roundPopover ?? probe?.roundPopover ?? null
        if (!popover || popover.open !== true) {
          addIssue('popover de tools paralelas da rodada não abriu')
        } else {
          const rows = Array.isArray(popover.rows) ? popover.rows : []
          const minRows = Number(expected.minRows ?? 1)
          if (rows.length < minRows) {
            addIssue(`popover aberto com ${rows.length} tool(s), esperado >= ${minRows}`)
          }
          rows.forEach((row, index) => {
            const position = index + 1
            if (!String(row?.tool ?? '').trim()) addIssue(`tool #${position} sem nome`)
            if (!String(row?.status ?? '').trim()) addIssue(`tool #${position} sem status`)
            if (!String(row?.target ?? '').trim()) addIssue(`tool #${position} sem target`)
            if (!String(row?.duration ?? '').trim()) addIssue(`tool #${position} sem duração`)
          })
          for (const tool of expected.tools ?? []) {
            if (!rows.some((row) => String(row?.tool ?? '') === tool)) {
              addIssue(`tool "${tool}" ausente no popover`)
            }
          }
          for (const status of expected.statuses ?? []) {
            if (!rows.some((row) => String(row?.status ?? '') === status)) {
              addIssue(`status "${status}" ausente no popover`)
            }
          }
          for (const target of expected.targets ?? []) {
            if (!rows.some((row) => String(row?.target ?? '').includes(target))) {
              addIssue(`target "${target}" ausente no popover`)
            }
          }
          for (const duration of expected.durations ?? []) {
            if (!rows.some((row) => String(row?.duration ?? '') === duration)) {
              addIssue(`duração "${duration}" ausente no popover`)
            }
          }
          const overlaps = Array.isArray(popover.overlaps) ? popover.overlaps : []
          if (overlaps.length > 0) {
            addIssue(
              `sobreposição geométrica do popover: ${overlaps
                .map((entry) => entry?.label ?? entry?.selector ?? '?')
                .join(', ')}`
            )
          }
          if (popover.withinViewport === false || popover.withinCard === false) {
            addIssue('popover fora da viewport/card')
          }
          if (popover.horizontalOverflow === true) {
            addIssue('popover com overflow horizontal')
          }
          const consoleErrorCount = Number(
            popover.consoleErrors ?? probe?.consoleErrors ?? 0
          )
          if (consoleErrorCount > 0) {
            addIssue(`console errors durante o clique na barra RN: ${consoleErrorCount}`)
          }
        }
        break
      }
      case 'exec-view-toggle': {
        const expectedView = expected.view === 'list' ? 'list' : 'graph'
        if (!afterGraph) {
          addIssue('estado do grafo ausente após o clique no toggle')
        } else {
          if (beforeGraph && beforeGraph.view === expectedView) {
            addIssue(`visão já estava ${expectedView} antes do clique`)
          }
          if (afterGraph.view !== expectedView) {
            addIssue(`visão após clique ${afterGraph.view ?? 'ausente'}, esperado ${expectedView}`)
          }
          if (
            afterGraph.pressed !== null &&
            afterGraph.pressed !== undefined &&
            afterGraph.pressed !== expectedView
          ) {
            addIssue(`toggle aria-pressed=${afterGraph.pressed}, esperado ${expectedView}`)
          }
          if (expectedView === 'list') {
            if (Number(afterGraph.listRowCount ?? 0) < 1) {
              addIssue('lista clássica sem linhas após alternar para Lista')
            }
            if (afterGraph.inspectorNodeId) addIssue('inspetor deveria sumir na visão Lista')
            if (Number(afterGraph.graphNodeCount ?? 0) > 0) {
              addIssue('grafo deveria sumir na visão Lista')
            }
          } else {
            if (Number(afterGraph.graphNodeCount ?? 0) < 1) {
              addIssue('grafo sem nós após alternar para Grafo')
            }
            if (!afterGraph.inspectorNodeId) addIssue('inspetor ausente na visão Grafo')
            if (Number(afterGraph.listRowCount ?? 0) > 0) {
              addIssue('lista deveria sumir na visão Grafo')
            }
          }
        }
        requireNoNavigation()
        requireDropdownUnchanged()
        break
      }
      case 'copy': {
        if (clipboardActions.length === 0) {
          addIssue('clipboard.writeText ausente')
        } else {
          for (const action of clipboardActions) {
            if ((action.payload?.text ?? '') !== (expected.dispatchId ?? '')) {
              addIssue(
                `clipboard.writeText copiou "${action.payload?.text ?? ''}", esperado "${expected.dispatchId ?? ''}"`
              )
            }
          }
        }
        requireNoNavigation()
        requireDropdownUnchanged()
        break
      }
      case 'static': {
        requireNoNavigation()
        requireDropdownUnchanged()
        break
      }
      default:
        addIssue(`kind de probe desconhecido: ${kind}`)
    }

    for (const message of probeIssues) issues.push({ probeId: id, message })
    results.push({
      id,
      kind,
      selector: probe?.selector ?? '',
      ok: probeIssues.length === 0,
      issues: probeIssues,
      actions: actions.map((action) => action?.method ?? '')
    })
  }

  if (probes.length === 0) {
    issues.push({ probeId: '', message: 'nenhum clique real executado neste cenário' })
  }
  return { ok: probes.length > 0 && issues.length === 0, issues, warnings, results }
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

export function evaluateCssGeometry(input = {}) {
  const clickableCursors = Array.isArray(input.clickableCursors) ? input.clickableCursors : []
  const staticControls = Array.isArray(input.staticControls) ? input.staticControls : []
  const dashedBorders = Array.isArray(input.dashedBorders) ? input.dashedBorders : []
  const overflow = Array.isArray(input.overflow) ? input.overflow : []
  const siblingGroups = Array.isArray(input.siblingGroups) ? input.siblingGroups : []
  const execGraphNodes = Array.isArray(input.execGraphNodes) ? input.execGraphNodes : []
  const issues = []
  const results = []

  const staticIssues = []
  for (const entry of staticControls) {
    const cursor = String(entry?.cursor ?? '')
    const tagName = String(entry?.tagName ?? '').toLowerCase()
    const interactive = entry?.interactive === true || cursor === 'pointer' || tagName === 'button'
    if (interactive) {
      staticIssues.push(entry)
      issues.push({
        rule: 'static-not-clickable',
        message: `${entry?.viewport ? `[${entry.viewport}] ` : ''}${entry?.selector ?? ''} (${entry?.label ?? ''}) deveria ser estático, mas tem cursor "${cursor}"${tagName ? ` e tag <${tagName}>` : ''}${entry?.interactive === true ? ' e atributo/handler clicável' : ''}`,
        selector: entry?.selector ?? '',
        cursor
      })
    }
  }
  results.push({
    id: 'static-not-clickable',
    ok: staticIssues.length === 0,
    detail: `${staticControls.length} controle(s) estático(s) verificado(s)`
  })

  const cursorIssues = []
  for (const entry of clickableCursors) {
    const cursor = String(entry?.cursor ?? '')
    if (cursor !== 'pointer') {
      cursorIssues.push(entry)
      issues.push({
        rule: 'clickable-cursor',
        message: `${entry?.viewport ? `[${entry.viewport}] ` : ''}cursor "${cursor}" em ${entry?.selector ?? ''} (${entry?.label ?? ''}); exigido pointer`,
        selector: entry?.selector ?? '',
        cursor
      })
    }
  }
  results.push({
    id: 'clickable-cursor',
    ok: cursorIssues.length === 0,
    detail: `${clickableCursors.length} elemento(s) clicável(is) verificado(s)`
  })

  const dashedIssues = []
  for (const entry of dashedBorders) {
    const sides = entry?.sides ?? {}
    const dashedSides = ['top', 'right', 'bottom', 'left'].filter((side) => sides[side] === 'dashed')
    if (dashedSides.length > 0) {
      dashedIssues.push({ entry, dashedSides })
      issues.push({
        rule: 'no-dashed-borders',
        message: `${entry?.viewport ? `[${entry.viewport}] ` : ''}border-style dashed em ${dashedSides.join('/')} de ${entry?.selector ?? ''} (${entry?.label ?? ''})`,
        selector: entry?.selector ?? '',
        sides: dashedSides
      })
    }
  }
  results.push({
    id: 'no-dashed-borders',
    ok: dashedIssues.length === 0,
    detail: `${dashedBorders.length} elemento(s) de card/chat verificado(s)`
  })

  const overflowIssues = []
  for (const entry of overflow) {
    const clientWidth = Number(entry?.clientWidth ?? 0)
    const scrollWidth = Number(entry?.scrollWidth ?? 0)
    if (!Number.isFinite(clientWidth) || !Number.isFinite(scrollWidth) || scrollWidth > clientWidth + 2) {
      overflowIssues.push(entry)
      const target = entry?.selector ? ` em ${entry.selector}` : ''
      issues.push({
        rule: 'no-horizontal-overflow',
        message: `[${entry?.viewport ?? ''}] overflow horizontal${target}: scrollWidth ${scrollWidth} > clientWidth ${clientWidth} + 2`
      })
    }
  }
  results.push({
    id: 'no-horizontal-overflow',
    ok: overflowIssues.length === 0,
    detail: `${overflow.length} viewport(s) verificado(s)`
  })

  const collisions = findSiblingCollisions(siblingGroups)
  for (const collision of collisions) {
    issues.push({
      rule: 'no-sibling-collision',
      message: `[${collision.viewport || 'viewport'}] colisão em ${collision.group}: ${collision.pair[0]} × ${collision.pair[1]} (${collision.overlapX}×${collision.overlapY}px)`
    })
  }
  results.push({
    id: 'no-sibling-collision',
    ok: collisions.length === 0,
    detail: `${siblingGroups.length} grupo(s) de irmãos verificado(s)`
  })

  if (Array.isArray(input.pipeRows)) {
    const pipeRows = input.pipeRows
    const pipeRowIssues = []
    for (const entry of pipeRows) {
      const badge = entry?.badge ?? {}
      const item = entry?.item ?? {}
      const badgeRight = Number(badge.right)
      const itemLeft = Number(item.left)
      const badgeTop = Number(badge.top)
      const badgeBottom = Number(badge.bottom)
      const itemTop = Number(item.top)
      const itemBottom = Number(item.bottom)
      const overlapX = badgeRight - itemLeft
      const overlapY = Math.min(badgeBottom, itemBottom) - Math.max(badgeTop, itemTop)
      const invalidRect =
        !Number.isFinite(badgeRight) ||
        !Number.isFinite(itemLeft) ||
        !Number.isFinite(overlapY)
      if (invalidRect || (overlapX > 0.5 && overlapY > 0.5)) {
        pipeRowIssues.push(entry)
        issues.push({
          rule: 'pipe-row-status-item-overlap',
          message: `[${entry?.viewport ?? ''}] colisão STATUS × ITEM em .pipe-row${entry?.rowKey ? ` (${entry.rowKey})` : ''}: right=${Number.isFinite(badgeRight) ? badgeRight.toFixed(1) : '?'} > item.left=${Number.isFinite(itemLeft) ? itemLeft.toFixed(1) : '?'} (${Number.isFinite(overlapX) ? overlapX.toFixed(1) : '?'}px)`
        })
      }
    }
    results.push({
      id: 'pipe-row-status-item-no-overlap',
      ok: pipeRowIssues.length === 0,
      detail: `${pipeRows.length} linha(s) .pipe-row verificada(s)`
    })
  }

  const graphNodeIssues = []
  for (const entry of execGraphNodes) {
    const rect = entry?.rect ?? {}
    const left = Number(rect.left ?? 0)
    const right = Number(rect.right ?? left + Number(rect.width ?? 0))
    const top = Number(rect.top ?? 0)
    const bottom = Number(rect.bottom ?? top + Number(rect.height ?? 0))
    const invalidRect =
      !Number.isFinite(left) ||
      !Number.isFinite(right) ||
      right - left <= 0 ||
      !Number.isFinite(top) ||
      !Number.isFinite(bottom) ||
      bottom - top <= 0
    const container = entry?.containerRect ?? null
    const containerLeft = container ? Number(container.left ?? 0) : null
    const containerRight = container ? Number(container.right ?? 0) : null
    const containerTop = container ? Number(container.top ?? 0) : null
    const containerBottom = container ? Number(container.bottom ?? 0) : null
    const outsideContainer =
      Boolean(container) &&
      Number.isFinite(containerLeft) &&
      Number.isFinite(containerRight) &&
      Number.isFinite(containerTop) &&
      Number.isFinite(containerBottom) &&
      (left < containerLeft - 1 ||
        right > containerRight + 1 ||
        top < containerTop - 1 ||
        bottom > containerBottom + 1)
    const viewportWidth = Number(entry?.viewportWidth ?? 0)
    const outsideViewport =
      Number.isFinite(viewportWidth) && viewportWidth > 0 && (left < -1 || right > viewportWidth + 1)
    if (invalidRect || outsideContainer || outsideViewport) {
      graphNodeIssues.push(entry)
      issues.push({
        rule: 'exec-graph-node-in-bounds',
        message: `[${entry?.viewport ?? ''}] nó do grafo fora dos limites em ${entry?.nodeId ?? entry?.selector ?? ''} (${entry?.label ?? ''}): left=${left.toFixed(1)} right=${right.toFixed(1)} top=${top.toFixed(1)} bottom=${bottom.toFixed(1)}${container ? ` container=${containerLeft?.toFixed(1)}..${containerRight?.toFixed(1)}/${containerTop?.toFixed(1)}..${containerBottom?.toFixed(1)}` : ''} viewport=${viewportWidth}`
      })
    }
  }
  if (Array.isArray(input.execGraphNodes)) {
    results.push({
      id: 'exec-graph-node-in-bounds',
      ok: graphNodeIssues.length === 0,
      detail: `${execGraphNodes.length} nó(s) do grafo verificado(s)`
    })
  }

  const treeElements = Array.isArray(input.visibilityElements) ? input.visibilityElements : []
  const treeByViewport = new Map()
  let treeChecked = 0
  for (const entry of treeElements) {
    const selector = String(entry?.selector ?? '')
    if (!CLEAN_TREE_GEOMETRY_SELECTORS.includes(selector)) continue
    const viewport = String(entry?.viewport ?? '')
    const list = treeByViewport.get(viewport) ?? []
    list.push(entry)
    treeByViewport.set(viewport, list)
  }
  const treeIssues = []
  const treeBox = (entry) => {
    const rect = entry?.rect ?? {}
    const left = Number(rect.left ?? 0)
    const top = Number(rect.top ?? 0)
    const right = Number(rect.right ?? left + Number(rect.width ?? 0))
    const bottom = Number(rect.bottom ?? top + Number(rect.height ?? 0))
    return { left, top, right, bottom }
  }
  const treeOverlaps = (a, b) => {
    const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
    return overlapX > 0.5 && overlapY > 0.5
  }
  const treeContains = (outer, inner) =>
    inner.left >= outer.left - 1 &&
    inner.right <= outer.right + 1 &&
    inner.top >= outer.top - 1 &&
    inner.bottom <= outer.bottom + 1
  const treeIdOf = (entry) => {
    const match = /\[(?:chat-child:|chat-dot:)?([^\]]+)\]/.exec(String(entry?.label ?? ''))
    return match ? match[1].trim() : ''
  }
  for (const [viewport, entries] of treeByViewport) {
    const wrappers = new Map()
    const dots = new Map()
    const cards = new Map()
    const avatars = []
    for (const entry of entries) {
      const selector = String(entry?.selector ?? '')
      const id = treeIdOf(entry)
      if (selector === '.bot-chat-child' && id) wrappers.set(id, treeBox(entry))
      else if (selector === '.bot-chat-dot' && id) dots.set(id, treeBox(entry))
      else if (selector === '.bot-chat-child .thread.is-worker-linked' && id) cards.set(id, treeBox(entry))
      else if (selector === '.bot-chat-node .chat-origin-avatar') avatars.push(treeBox(entry))
    }
    for (const [id, dot] of dots) {
      treeChecked += 1
      const wrapper = wrappers.get(id)
      if (wrapper && !treeContains(wrapper, dot)) {
        treeIssues.push({ id, viewport })
        issues.push({
          rule: 'clean-tree-dot-in-child',
          message: `[${viewport}] dot ${id} fora do wrapper .bot-chat-child`
        })
      }
      const card = cards.get(id)
      if (card && treeOverlaps(dot, card)) {
        treeIssues.push({ id, viewport })
        issues.push({
          rule: 'clean-tree-dot-overlap',
          message: `[${viewport}] dot ${id} colide/sobrepõe o subcard do worker`
        })
      }
    }
    for (const avatar of avatars) {
      treeChecked += 1
      for (const [id, dot] of dots) {
        if (treeOverlaps(avatar, dot)) {
          treeIssues.push({ id, viewport })
          issues.push({
            rule: 'clean-tree-avatar-overlap',
            message: `[${viewport}] avatar da barra-pai colide/sobrepõe o dot ${id}`
          })
        }
      }
      for (const [id, card] of cards) {
        if (treeOverlaps(avatar, card)) {
          treeIssues.push({ id, viewport })
          issues.push({
            rule: 'clean-tree-avatar-overlap',
            message: `[${viewport}] avatar da barra-pai colide/sobrepõe o subcard ${id}`
          })
        }
      }
    }
  }
  results.push({
    id: 'clean-tree-no-overlap',
    ok: treeIssues.length === 0,
    detail: `${treeChecked} elemento(s) da árvore verificados`
  })

  const chatChildDots = Array.isArray(input.chatChildDots) ? input.chatChildDots : []
  const chatDotIssues = []
  for (const entry of chatChildDots) {
    const viewport = String(entry?.viewport ?? '')
    const childKey = String(entry?.childKey ?? '')
    const problems = []
    if (Number(entry?.dotCount ?? 0) !== 1) {
      problems.push(`dots visíveis=${Number(entry?.dotCount ?? 0)} (esperado 1)`)
    }
    if (entry?.workerLinked !== true) problems.push('thread sem is-worker-linked')
    const pseudoDisplay = String(entry?.pseudoBeforeDisplay ?? '')
    if (pseudoDisplay !== 'none') {
      problems.push(`thread::before display=${pseudoDisplay || '?'} (esperado none)`)
    }
    if (problems.length > 0) {
      chatDotIssues.push({ childKey, viewport, problems })
      issues.push({
        rule: 'clean-tree-single-dot',
        message: `[${viewport}] ${childKey || 'filho'} da árvore limpa: ${problems.join('; ')}`
      })
    }
  }
  results.push({
    id: 'clean-tree-single-dot',
    ok: chatDotIssues.length === 0,
    detail: `${chatChildDots.length} filho(s) da árvore verificados`
  })

  const tasksAlignments = Array.isArray(input.tasksAlignments) ? input.tasksAlignments : []
  const tasksAlignmentIssues = []
  for (const entry of tasksAlignments) {
    const viewport = String(entry?.viewport ?? '')
    const scope = String(entry?.scope ?? 'parent-bar')
    const slot = entry?.slot ?? {}
    const bar = entry?.bar ?? {}
    const slotLeft = Number(slot.left)
    const barLeft = Number(bar.left)
    const slotRight = Number(slot.right)
    const barRight = Number(bar.right)
    const slotTop = Number(slot.top)
    const barTop = Number(bar.top)
    const slotBottom = Number(slot.bottom)
    const barBottom = Number(bar.bottom)
    const delta = Math.abs(slotLeft - barLeft)
    const problems = []
    if (!Number.isFinite(slotLeft) || !Number.isFinite(barLeft) || delta > 2) {
      problems.push(
        `left=${Number.isFinite(slotLeft) ? slotLeft.toFixed(1) : '?'} bar=${Number.isFinite(barLeft) ? barLeft.toFixed(1) : '?'} delta=${Number.isFinite(delta) ? delta.toFixed(1) : '?'}px (máx 2px)`
      )
    }
    if (
      !Number.isFinite(slotRight) ||
      !Number.isFinite(barRight) ||
      !Number.isFinite(slotTop) ||
      !Number.isFinite(barTop) ||
      !Number.isFinite(slotBottom) ||
      !Number.isFinite(barBottom) ||
      slotRight > barRight + 1 ||
      slotTop < barTop - 1 ||
      slotBottom > barBottom + 1
    ) {
      problems.push('Tarefas fora da 2ª linha interna da barra-pai')
    }
    const childrenTop = entry?.childrenTop
    if (
      typeof childrenTop === 'number' &&
      Number.isFinite(childrenTop) &&
      Number.isFinite(slotBottom) &&
      slotBottom > childrenTop + 1
    ) {
      problems.push(`Tarefas abaixo/invadindo workers (bottom=${slotBottom.toFixed(1)} children.top=${childrenTop.toFixed(1)})`)
    }
    if (problems.length > 0) {
      tasksAlignmentIssues.push(entry)
      issues.push({
        rule: 'parent-tasks-in-bar',
        message: `[${viewport}] Tarefas do chat-pai (${scope}) fora da 2ª linha da barra-pai em ${entry?.parentKey || '?'}: ${problems.join('; ')}`
      })
    }
  }
  results.push({
    id: 'parent-tasks-in-bar',
    ok: tasksAlignmentIssues.length === 0,
    detail: `${tasksAlignments.length} bloco(s) Tarefas do chat-pai verificado(s)`
  })

  const treeContinuity = Array.isArray(input.treeContinuity) ? input.treeContinuity : []
  const continuityIssues = []
  for (const entry of treeContinuity) {
    const viewport = String(entry?.viewport ?? '')
    const nodeKey = String(entry?.chatNode ?? '')
    const barRect = entry?.parentBarRect ?? {}
    const childrenRect = entry?.childrenRect ?? {}
    const barTop = Number(barRect.top)
    const barBottom = Number(barRect.bottom)
    const childrenTop = Number(childrenRect.top)
    const childrenBottom = Number(childrenRect.bottom)
    const invalidRect =
      !Number.isFinite(barTop) ||
      !Number.isFinite(barBottom) ||
      !Number.isFinite(childrenTop) ||
      !Number.isFinite(childrenBottom) ||
      barBottom - barTop <= 0 ||
      childrenBottom - childrenTop <= 0
    if (invalidRect || childrenTop < barBottom - 1) {
      continuityIssues.push(entry)
      issues.push({
        rule: 'tree-continuity-order',
        message: `[${viewport}] ${nodeKey || 'chat-node'}: .bot-chat-children top=${Number.isFinite(childrenTop) ? childrenTop.toFixed(1) : '?'} deveria ficar abaixo da barra-pai bottom=${Number.isFinite(barBottom) ? barBottom.toFixed(1) : '?'} (folga máx -1px)`
      })
    }
    const wireGap = Number.isFinite(childrenTop) && Number.isFinite(barBottom) ? childrenTop - barBottom : NaN
    if (Number.isFinite(wireGap) && wireGap > 12) {
      continuityIssues.push(entry)
      issues.push({
        rule: 'tree-continuity-order',
        message: `[${viewport}] ${nodeKey || 'chat-node'}: fio vertical contínuo quebrado entre barra-pai bottom=${barBottom.toFixed(1)} e .bot-chat-children top=${childrenTop.toFixed(1)} (gap ${wireGap.toFixed(1)}px > 12px)`
      })
    }
  }
  results.push({
    id: 'tree-continuity-order',
    ok: continuityIssues.length === 0,
    detail: `${treeContinuity.length} chat-node(s) da árvore verificado(s)`
  })

  const workerTreeStatus = Array.isArray(input.workerTreeStatus) ? input.workerTreeStatus : []
  const workerDoneIssues = []
  for (const entry of workerTreeStatus) {
    const viewport = String(entry?.viewport ?? '')
    const threadClass = String(entry?.threadClass ?? '')
    const row1Text = String(entry?.row1Text ?? '')
    const row2Wait = entry?.row2Wait === true
    const hasDoneClass = hasClassToken(threadClass, 'st-done')
    const hasDoneWord = /\b(?:Conclu[ií]do|Done)\b/i.test(row1Text)
    const nonSuccessTone =
      hasClassToken(threadClass, 'st-error') ||
      hasClassToken(threadClass, 'st-wait') ||
      hasClassToken(threadClass, 'st-idle')
    const expectsDone = hasDoneClass || hasDoneWord || (row2Wait && !nonSuccessTone)
    if (!expectsDone) continue
    const problems = []
    if (hasClassToken(threadClass, 'st-worker-active') || hasClassToken(threadClass, 'is-worker-active')) {
      problems.push('classe ativa (st-worker-active/is-worker-active)')
    }
    if (/(?:⏳|\bAguardando\b|\bWaiting\b)/i.test(row1Text)) {
      problems.push('status de item (Aguardando/Waiting) na L1')
    }
    if (!hasDoneClass && !hasDoneWord) problems.push('L1 sem Concluído/Done')
    if (problems.length > 0) {
      workerDoneIssues.push(entry)
      issues.push({
        rule: 'worker-done-status-hygiene',
        message: `[${viewport}] worker concluído pós-worker_done em ${entry?.childKey || entry?.threadKey || '?'}: ${problems.join('; ')}`
      })
    }
  }
  results.push({
    id: 'worker-done-status-hygiene',
    ok: workerDoneIssues.length === 0,
    detail: `${workerTreeStatus.length} worker(s) filho(s) da árvore verificado(s)`
  })

  if (Array.isArray(input.ganttBlocks)) {
    const ganttBlocks = input.ganttBlocks
    const cspIssues = []
    const boundsIssues = []
    const titleIssues = []
    const barIssues = []
    const labelIssues = []
    const ganttBox = (rect) => {
      const r = rect ?? {}
      const left = Number(r.left ?? 0)
      const top = Number(r.top ?? 0)
      const right = Number(r.right ?? left + Number(r.width ?? 0))
      const bottom = Number(r.bottom ?? top + Number(r.height ?? 0))
      return { left, top, right, bottom }
    }
    const isValidBox = (box) =>
      [box.left, box.top, box.right, box.bottom].every(Number.isFinite) &&
      box.right - box.left > 0 &&
      box.bottom - box.top > 0
    const boxesOverlap = (a, b) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1

    for (const block of ganttBlocks) {
      const viewport = String(block?.viewport ?? '')
      const theme = String(block?.theme ?? '')
      const tag = `[${viewport}${theme ? `/${theme}` : ''}]`
      const container = ganttBox(block?.rect)
      const tooltipCount = Number(block?.tooltipCount ?? 0)
      const tooltip = block?.tooltip ?? null
      if (tooltipCount !== 1 || !tooltip) {
        cspIssues.push(block)
        issues.push({
          rule: 'gantt-tooltip-csp-safe',
          message: `${tag} tooltip Gantt presente=${tooltipCount} (esperado 1 dentro de .exec-graph-gantt)`
        })
      } else {
        const cspProblems = []
        if (tooltip.role !== 'status') cspProblems.push(`role=${tooltip.role || 'ausente'}`)
        if (tooltip.ariaLive !== 'polite') {
          cspProblems.push(`aria-live=${tooltip.ariaLive || 'ausente'}`)
        }
        if (!String(tooltip.nodeId ?? '').trim()) cspProblems.push('data-tooltip-node ausente')
        if (tooltip.hasInlineHandler === true) cspProblems.push('handler inline on*')
        if (tooltip.nativeTitle === true) cspProblems.push('title nativo no tooltip')
        if (Number(block.templateCount ?? 0) < 1) cspProblems.push('template inerte ausente')
        const templateKeys = Array.isArray(block.templateKeys) ? block.templateKeys : []
        if (
          tooltip.nodeId &&
          templateKeys.length > 0 &&
          !templateKeys.includes(tooltip.nodeId)
        ) {
          cspProblems.push(`template de ${tooltip.nodeId} ausente`)
        }
        if (cspProblems.length > 0) {
          cspIssues.push(block)
          issues.push({
            rule: 'gantt-tooltip-csp-safe',
            message: `${tag} tooltip Gantt CSP/estado: ${cspProblems.join('; ')}`
          })
        }

        const boundsProblems = []
        const tip = ganttBox(tooltip.rect)
        if (!isValidBox(tip)) {
          boundsProblems.push('rect do tooltip inválido')
        } else {
          if (!isValidBox(container)) {
            boundsProblems.push('rect do container inválido')
          } else if (
            tip.left < container.left - 1 ||
            tip.right > container.right + 1 ||
            tip.top < container.top - 1 ||
            tip.bottom > container.bottom + 1
          ) {
            boundsProblems.push(
              `tooltip fora do .exec-graph-gantt (${tip.left.toFixed(1)}..${tip.right.toFixed(1)} vs ${container.left.toFixed(1)}..${container.right.toFixed(1)})`
            )
          }
          const viewportWidth = Number(block.viewportWidth ?? 0)
          if (
            Number.isFinite(viewportWidth) &&
            viewportWidth > 0 &&
            (tip.left < -1 || tip.right > viewportWidth + 1)
          ) {
            boundsProblems.push(`tooltip fora da viewport ${viewportWidth}px`)
          }
        }
        if (Number(tooltip.scrollWidth ?? 0) > Number(tooltip.clientWidth ?? 0) + 2) {
          boundsProblems.push(
            `overflow horizontal scrollWidth=${tooltip.scrollWidth} > clientWidth=${tooltip.clientWidth}+2`
          )
        }
        for (const occupied of Array.isArray(tooltip.occupiedRects) ? tooltip.occupiedRects : []) {
          if (boxesOverlap(tip, ganttBox(occupied?.rect))) {
            boundsProblems.push(`colisão com ${occupied?.label || 'irmão'}`)
          }
        }
        const lines = Array.isArray(tooltip.lines) ? tooltip.lines : []
        for (let index = 0; index < lines.length; index += 1) {
          const lineBox = ganttBox(lines[index]?.rect)
          if (!isValidBox(lineBox)) {
            boundsProblems.push(`linha #${index + 1} sem rect válido`)
          } else if (
            isValidBox(tip) &&
            (lineBox.left < tip.left - 1 ||
              lineBox.right > tip.right + 1 ||
              lineBox.top < tip.top - 1 ||
              lineBox.bottom > tip.bottom + 1)
          ) {
            boundsProblems.push(`linha #${index + 1} fora do tooltip`)
          }
          for (let other = index + 1; other < lines.length; other += 1) {
            if (boxesOverlap(lineBox, ganttBox(lines[other]?.rect))) {
              boundsProblems.push(`colisão entre linhas #${index + 1} e #${other + 1}`)
            }
          }
        }
        if (boundsProblems.length > 0) {
          boundsIssues.push(block)
          issues.push({
            rule: 'gantt-tooltip-in-bounds',
            message: `${tag} tooltip Gantt geometria: ${boundsProblems.join('; ')}`
          })
        }
      }

      for (const titled of Array.isArray(block?.nativeTitles) ? block.nativeTitles : []) {
        titleIssues.push(titled)
        issues.push({
          rule: 'gantt-no-native-title',
          message: `${tag} title nativo no Gantt em ${titled?.selector || '?'}: "${titled?.title || ''}"`
        })
      }

      for (const bar of Array.isArray(block?.bars) ? block.bars : []) {
        const widthPct = Number(bar?.widthPct)
        const barText = String(bar?.text ?? '')
        const problems = []
        if (Number.isFinite(widthPct) && widthPct < GANTT_NARROW_BAR_PCT) {
          if (bar?.hasTextEl === true || barText.trim().length > 0) {
            problems.push(
              `barra estreita ${widthPct.toFixed(1)}% < ${GANTT_NARROW_BAR_PCT}% com texto "${barText}"`
            )
          }
        }
        if (/\d+\.\./.test(barText)) problems.push(`texto truncado "${barText}"`)
        if (bar?.overflow === true) problems.push('texto da barra com overflow')
        if (problems.length > 0) {
          barIssues.push(bar)
          issues.push({
            rule: 'gantt-bars-no-truncated-text',
            message: `${tag} barra do Gantt ${bar?.nodeId || '?'}: ${problems.join('; ')}`
          })
        }
      }

      for (const label of Array.isArray(block?.labels) ? block.labels : []) {
        const labelText = String(label?.text ?? '').trim()
        const problems = []
        if (!labelText) problems.push('rótulo vazio')
        if (label?.truncatedAscii === true || /\d+\.\./.test(labelText)) {
          problems.push(`rótulo truncado "${labelText}"`)
        }
        if (problems.length > 0) {
          labelIssues.push(label)
          issues.push({
            rule: 'gantt-labels-short',
            message: `${tag} rótulo do Gantt ${label?.nodeId || '?'}: ${problems.join('; ')}`
          })
        }
      }
    }

    const tooltipViewports = [
      ...new Set(
        ganttBlocks
          .filter((block) => block?.tooltip)
          .map((block) => String(block?.viewport ?? ''))
          .filter(Boolean)
      )
    ]
    const missingViewports =
      ganttBlocks.length > 0
        ? GANTT_TOOLTIP_GEOMETRY_VIEWPORTS.filter((viewport) => !tooltipViewports.includes(viewport))
        : []
    if (missingViewports.length > 0) {
      issues.push({
        rule: 'gantt-tooltip-viewport-coverage',
        message: `cobertura do tooltip Gantt ausente em: ${missingViewports.join(', ')} (coletado: ${tooltipViewports.join(', ') || 'nenhum'})`
      })
    }
    const ganttThemes = [
      ...new Set(ganttBlocks.map((block) => String(block?.theme ?? '')).filter(Boolean))
    ]
    results.push({
      id: 'gantt-tooltip-csp-safe',
      ok: cspIssues.length === 0,
      detail: `${ganttBlocks.length} bloco(s) Gantt verificado(s)`
    })
    results.push({
      id: 'gantt-tooltip-in-bounds',
      ok: boundsIssues.length === 0,
      detail: `${ganttBlocks.length} bloco(s) Gantt sem overflow/colisão`
    })
    results.push({
      id: 'gantt-no-native-title',
      ok: titleIssues.length === 0,
      detail: `${titleIssues.length} title(s) nativo(s) no Gantt`
    })
    results.push({
      id: 'gantt-bars-no-truncated-text',
      ok: barIssues.length === 0,
      detail: `${ganttBlocks.reduce(
        (sum, block) => sum + (Array.isArray(block?.bars) ? block.bars.length : 0),
        0
      )} barra(s) do Gantt verificada(s)`
    })
    results.push({
      id: 'gantt-labels-short',
      ok: labelIssues.length === 0,
      detail: `${ganttBlocks.reduce(
        (sum, block) => sum + (Array.isArray(block?.labels) ? block.labels.length : 0),
        0
      )} rótulo(s) do Gantt verificado(s)`
    })
    results.push({
      id: 'gantt-tooltip-viewport-coverage',
      ok: missingViewports.length === 0,
      detail:
        ganttBlocks.length > 0
          ? `viewports=${tooltipViewports.join(', ') || 'nenhum'} temas=${ganttThemes.join(', ') || 'nenhum'}`
          : 'sem Gantt'
    })
  }

  const drawerGrids = Array.isArray(input.drawerGrids) ? input.drawerGrids : []
  const drawerGridIssues = []
  let sawTwoByTwo = false
  const gridBox = (rect) => {
    const r = rect ?? {}
    const left = Number(r.left ?? 0)
    const top = Number(r.top ?? 0)
    const right = Number(r.right ?? left + Number(r.width ?? 0))
    const bottom = Number(r.bottom ?? top + Number(r.height ?? 0))
    return { left, top, right, bottom }
  }
  const gridOverlap = (a, b) => {
    const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
    return overlapX > 0.5 && overlapY > 0.5
  }
  for (const entry of drawerGrids) {
    const viewport = String(entry?.viewport ?? '')
    const cards = (Array.isArray(entry?.cards) ? entry.cards : []).map((card) => ({
      label: String(card?.label ?? ''),
      box: gridBox(card?.rect)
    }))
    const container = gridBox(entry?.containerRect)
    const problems = []
    if (cards.length !== 4) problems.push(`cards=${cards.length} (esperado 4)`)
    const clientWidth = Number(entry?.clientWidth ?? 0)
    const scrollWidth = Number(entry?.scrollWidth ?? 0)
    if (!Number.isFinite(clientWidth) || !Number.isFinite(scrollWidth) || scrollWidth > clientWidth + 2) {
      problems.push(`overflow horizontal scrollWidth ${scrollWidth} > clientWidth ${clientWidth} + 2`)
    }
    for (const card of cards) {
      if (
        card.box.left < container.left - 1 ||
        card.box.right > container.right + 1 ||
        card.box.top < container.top - 1 ||
        card.box.bottom > container.bottom + 1
      ) {
        problems.push(`card fora da grade: ${card.label}`)
      }
    }
    for (let i = 0; i < cards.length; i += 1) {
      for (let j = i + 1; j < cards.length; j += 1) {
        if (gridOverlap(cards[i].box, cards[j].box)) {
          problems.push(`colisão entre ${cards[i].label || i} e ${cards[j].label || j}`)
        }
      }
    }
    const columns = Number(entry?.columns ?? 0)
    const lefts = new Set(cards.map((card) => Math.round(card.box.left)))
    const tops = new Set(cards.map((card) => Math.round(card.box.top)))
    if (columns === 2) {
      if (lefts.size !== 2 || tops.size !== 2) {
        problems.push(`grade 2×2 esperada, obtido ${lefts.size} coluna(s) × ${tops.size} linha(s)`)
      } else {
        sawTwoByTwo = true
      }
    } else if (columns === 1 && tops.size !== cards.length) {
      problems.push(`grade 1 coluna com ${tops.size} linha(s) para ${cards.length} cards`)
    }
    if (problems.length > 0) {
      drawerGridIssues.push({ viewport, problems })
      issues.push({
        rule: 'drawer-grid-2x2',
        message: `[${viewport}] grade do Drawer: ${problems.join('; ')}`
      })
    }
  }
  if (drawerGrids.length > 0 && !sawTwoByTwo && !drawerGrids.some((entry) => Number(entry?.columns ?? 0) === 2)) {
    drawerGridIssues.push({ viewport: 'all', problems: ['nenhum viewport em grade 2×2'] })
    issues.push({
      rule: 'drawer-grid-2x2',
      message: 'grade do Drawer: nenhum viewport em 2×2'
    })
  }
  results.push({
    id: 'drawer-grid-2x2',
    ok: drawerGridIssues.length === 0,
    detail: `${drawerGrids.length} grade(s) do Drawer verificada(s)`
  })

  const participantSteps = Array.isArray(input.participantSteps) ? input.participantSteps : []
  const participantIssues = []
  let participantChecked = 0
  const geoBox = (rect) => {
    const r = rect ?? {}
    const left = Number(r.left ?? 0)
    const top = Number(r.top ?? 0)
    const right = Number(r.right ?? left + Number(r.width ?? 0))
    const bottom = Number(r.bottom ?? top + Number(r.height ?? 0))
    return { left, top, right, bottom }
  }
  const geoValid = (box) =>
    [box.left, box.top, box.right, box.bottom].every(Number.isFinite) &&
    box.right - box.left > 0 &&
    box.bottom - box.top > 0
  const geoContains = (outer, inner, tolerance = 1) =>
    inner.left >= outer.left - tolerance &&
    inner.right <= outer.right + tolerance &&
    inner.top >= outer.top - tolerance &&
    inner.bottom <= outer.bottom + tolerance
  const participantGroups = new Map()
  const participantEntries = []
  for (const entry of participantSteps) {
    const participantCount = Number(entry?.participantCount ?? 0)
    if (!(participantCount >= PARTICIPANT_ARROW_GEOMETRY_MIN_COUNT)) continue
    const clean = { entry, participantCount }
    participantEntries.push(clean)
    const key = `${String(entry?.viewport ?? '')}|${String(entry?.container ?? '')}`
    const group = participantGroups.get(key) ?? []
    group.push(clean)
    participantGroups.set(key, group)
  }
  const chipLineLeftFor = (entry, arrowBox) => {
    const key = `${String(entry?.viewport ?? '')}|${String(entry?.container ?? '')}`
    const peers = participantGroups.get(key) ?? []
    const arrowCenterY = (arrowBox.top + arrowBox.bottom) / 2
    let lineLeft = Number.POSITIVE_INFINITY
    for (const peer of peers) {
      const peerEntry = peer.entry
      const peerChip = peerEntry?.chipRect ? geoBox(peerEntry.chipRect) : null
      const peerStep = geoBox(peerEntry?.stepRect)
      const box = peerChip && geoValid(peerChip) ? peerChip : peerStep
      if (!geoValid(box)) continue
      const boxCenterY = (box.top + box.bottom) / 2
      if (Math.abs(boxCenterY - arrowCenterY) > 8) continue
      lineLeft = Math.min(lineLeft, box.left)
    }
    return Number.isFinite(lineLeft) ? lineLeft : null
  }
  for (const { entry, participantCount } of participantEntries) {
    const viewport = String(entry?.viewport ?? '')
    participantChecked += 1
    const index = Number(entry?.index ?? 0)
    const stepCountRaw = Number(entry?.stepCount ?? 0)
    const stepCount = Number.isFinite(stepCountRaw) && stepCountRaw > 0 ? stepCountRaw : participantCount
    const step = geoBox(entry?.stepRect)
    const container = geoBox(entry?.containerRect)
    const chip = entry?.chipRect ? geoBox(entry.chipRect) : null
    const arrow = entry?.arrowRect ? geoBox(entry.arrowRect) : null
    const hasArrow = entry?.hasArrow === true
    const expectedArrow = index < stepCount - 1
    const problems = []
    if (!geoValid(step)) problems.push('wrapper com geometria inválida')
    if (participantCount >= PARTICIPANT_ARROW_GEOMETRY_MIN_COUNT && stepCount < participantCount) {
      problems.push(`wrappers insuficientes para ${participantCount} participantes (${stepCount})`)
    }
    if (hasArrow !== expectedArrow) {
      problems.push(`seta ${hasArrow ? 'presente' : 'ausente'} no passo ${index + 1}`)
    }
    if (hasArrow) {
      if (entry?.arrowBeforeChip === true) {
        problems.push('seta precede o chip no DOM (pode iniciar a linha)')
      }
      if (entry?.arrowAfterChip !== true) {
        problems.push('seta não sucede o chip no DOM (deve ficar acoplada ao chip anterior)')
      }
      if (entry?.arrowIsLastChild !== true) {
        problems.push('seta não é o último elemento do wrapper (deve ficar acoplada ao chip anterior)')
      }
    }
    if (!chip || !geoValid(chip)) {
      problems.push('chip do participante ausente/geométrico inválido')
    } else if (geoValid(step) && !geoContains(step, chip)) {
      problems.push('chip fora do wrapper indivisível')
    }
    if (hasArrow) {
      if (!arrow || !geoValid(arrow)) {
        problems.push('seta com geometria inválida')
      } else if (geoValid(step) && !geoContains(step, arrow)) {
        problems.push('seta fora do wrapper indivisível')
      } else if (chip && geoValid(chip)) {
        if (arrow.left < chip.right - 1) {
          problems.push(
            `seta não acoplada após o chip (arrow.left=${arrow.left.toFixed(1)} < chip.right=${chip.right.toFixed(1)})`
          )
        } else if (arrow.left - chip.right > 16) {
          problems.push(`seta descolada do chip (gap=${(arrow.left - chip.right).toFixed(1)}px)`)
        }
        const overlapX = Math.min(arrow.right, chip.right) - Math.max(arrow.left, chip.left)
        if (overlapX > 1) problems.push(`seta sobrepõe o chip em ${overlapX.toFixed(1)}px`)
        const overlapY = Math.min(arrow.bottom, chip.bottom) - Math.max(arrow.top, chip.top)
        if (overlapY <= 0.5) {
          problems.push('seta e chip em linhas diferentes (quebra de linha no meio da unidade)')
        }
        const lineLeft = chipLineLeftFor(entry, arrow)
        if (lineLeft !== null && arrow.left < lineLeft - 1) {
          problems.push(
            `seta inicia a linha (arrow.left=${arrow.left.toFixed(1)} é o primeiro elemento da linha)`
          )
        }
      }
    }
    if (geoValid(step) && geoValid(container) && !geoContains(container, step)) {
      problems.push('wrapper do participante estoura o container .drawer-participants')
    }
    if (problems.length > 0) {
      participantIssues.push({ viewport, index, problems })
      issues.push({
        rule: 'participant-arrow-coupled',
        message: `[${viewport}] Bots participantes (${participantCount}) passo ${index + 1}: ${problems.join('; ')}`
      })
    }
  }
  results.push({
    id: 'participant-arrow-coupled',
    ok: participantIssues.length === 0,
    detail: `${participantChecked} passo(s) de participantes (3+) verificado(s) (${participantSteps.length} coletado(s))`
  })

  const insightsTimeBars = Array.isArray(input.insightsTimeBars) ? input.insightsTimeBars : []
  const insightsTimeIssues = []
  for (const block of insightsTimeBars) {
    const viewport = String(block?.viewport ?? '')
    const segments = Array.isArray(block?.segments) ? block.segments : []
    const rows = Array.isArray(block?.rows) ? block.rows : []
    const problems = []
    let widthSum = 0
    for (const segment of segments) {
      const rendered = Number(segment?.renderedWidthPct)
      const declared = Number(segment?.styleWidthPct)
      if (!Number.isFinite(rendered) || !Number.isFinite(declared)) {
        problems.push('largura de fatia inválida')
        continue
      }
      if (rendered < -0.01 || rendered > 100.5) {
        problems.push(`fatia ${segment?.bucket || '?'} com largura ${rendered.toFixed(2)}%`)
      }
      if (Math.abs(rendered - declared) > 1.5) {
        problems.push(
          `fatia ${segment?.bucket || '?'} renderizada=${rendered.toFixed(1)}% difere da declarada=${declared.toFixed(1)}%`
        )
      }
      widthSum += rendered
    }
    if (segments.length > 0 && (widthSum > 100.5 || widthSum <= 0)) {
      problems.push(`soma das larguras das fatias=${widthSum.toFixed(2)}% (máx 100% do tempo efetivo)`)
    }
    let pctSum = 0
    let pctCount = 0
    for (const row of rows) {
      const text = String(row?.text ?? '')
      const match = /(\d+(?:[.,]\d+)?)\s*%/.exec(text)
      if (!match) continue
      const pct = Number(match[1].replace(',', '.'))
      if (!Number.isFinite(pct) || pct < 0) {
        problems.push(`percentual inválido em ${row?.bucket || '?'}: "${text}"`)
        continue
      }
      pctSum += pct
      pctCount += 1
    }
    if (pctCount > 0 && pctSum > 100 + INSIGHTS_TIME_SUM_TOLERANCE_PCT) {
      problems.push(`soma dos percentuais=${pctSum.toFixed(2)}% > 100%`)
    }
    if (
      segments.length > 0 &&
      pctCount > 0 &&
      pctSum >= 99.5 &&
      Math.abs(widthSum - 100) > 1
    ) {
      problems.push(
        `barra não fecha 100% (larguras=${widthSum.toFixed(2)}%, percentuais=${pctSum.toFixed(2)}%)`
      )
    }
    if (problems.length > 0) {
      insightsTimeIssues.push({ viewport, problems })
      issues.push({
        rule: 'insights-time-sum-100',
        message: `[${viewport}] Distribuição de tempo: ${problems.join('; ')}`
      })
    }
  }
  results.push({
    id: 'insights-time-sum-100',
    ok: insightsTimeIssues.length === 0,
    detail: `${insightsTimeBars.length} bloco(s) de Distribuição de tempo verificado(s)`
  })

  return { ok: issues.length === 0, issues, results, collisions }
}

export function evaluateHostFilterGeometry(input = {}) {
  const overflow = (Array.isArray(input.overflow) ? input.overflow : []).filter((entry) =>
    HOST_FILTER_TOOLBAR_SELECTORS.includes(entry?.selector)
  )
  const siblingGroups = (Array.isArray(input.siblingGroups) ? input.siblingGroups : []).filter(
    (group) => group?.group === 'bots-toolbar' || group?.group === 'bots-host-filter'
  )
  const issues = []
  const checked = new Set()
  const overflowIssues = []
  for (const entry of overflow) {
    const viewport = String(entry?.viewport ?? '')
    checked.add(`${entry?.selector ?? ''}@${viewport}`)
    const clientWidth = Number(entry?.clientWidth ?? 0)
    const scrollWidth = Number(entry?.scrollWidth ?? 0)
    if (!Number.isFinite(clientWidth) || !Number.isFinite(scrollWidth) || scrollWidth > clientWidth + 2) {
      overflowIssues.push(entry)
      issues.push({
        rule: 'host-filter-no-overflow',
        message: `[${viewport}] overflow horizontal em ${entry?.selector ?? ''}: scrollWidth ${scrollWidth} > clientWidth ${clientWidth} + 2`
      })
    }
  }
  const collisions = findSiblingCollisions(siblingGroups)
  for (const collision of collisions) {
    issues.push({
      rule: 'host-filter-no-collision',
      message: `[${collision.viewport || 'viewport'}] colisão em ${collision.group}: ${collision.pair[0]} × ${collision.pair[1]} (${collision.overlapX}×${collision.overlapY}px)`
    })
  }
  const requiredViewports = (Array.isArray(input.viewports) ? input.viewports : [])
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0)
    .map((value) => `${Math.round(value)}px`)
  const missing = []
  for (const viewport of requiredViewports) {
    for (const selector of HOST_FILTER_TOOLBAR_SELECTORS) {
      if (!checked.has(`${selector}@${viewport}`)) missing.push(`${selector}@${viewport}`)
    }
  }
  if (missing.length > 0) {
    issues.push({
      rule: 'host-filter-geometry-coverage',
      message: `cobertura ausente na bots-toolbar: ${missing.join(', ')}`
    })
  }
  return {
    ok: issues.length === 0,
    issues,
    overflow,
    siblingGroups,
    viewports: [...new Set(overflow.map((entry) => String(entry?.viewport ?? '')).filter(Boolean))],
    results: [
      {
        id: 'host-filter-no-overflow',
        ok: overflowIssues.length === 0,
        detail: `${overflow.length} entrada(s) da bots-toolbar verificada(s)`
      },
      {
        id: 'host-filter-no-collision',
        ok: collisions.length === 0,
        detail: `${siblingGroups.length} grupo(s) da bots-toolbar verificado(s)`
      },
      {
        id: 'host-filter-geometry-coverage',
        ok: missing.length === 0,
        detail: requiredViewports.length > 0 ? requiredViewports.join(', ') : 'viewports coletados'
      }
    ]
  }
}

export function evaluateTopBarGeometry(input = {}) {
  const overflow = (Array.isArray(input.overflow) ? input.overflow : []).filter((entry) =>
    TOPBAR_GEOMETRY_SELECTORS.includes(entry?.selector)
  )
  const siblingGroups = (Array.isArray(input.siblingGroups) ? input.siblingGroups : []).filter(
    (group) => typeof group?.group === 'string' && group.group.startsWith('topbar:')
  )
  const issues = []
  const checked = new Set()
  const overflowIssues = []
  for (const entry of overflow) {
    const viewport = String(entry?.viewport ?? '')
    checked.add(`${entry?.selector ?? ''}@${viewport}`)
    const clientWidth = Number(entry?.clientWidth ?? 0)
    const scrollWidth = Number(entry?.scrollWidth ?? 0)
    if (!Number.isFinite(clientWidth) || !Number.isFinite(scrollWidth) || scrollWidth > clientWidth + 2) {
      overflowIssues.push(entry)
      issues.push({
        rule: 'topbar-no-overflow',
        message: `[${viewport}] overflow horizontal em ${entry?.selector ?? ''}: scrollWidth ${scrollWidth} > clientWidth ${clientWidth} + 2`
      })
    }
  }
  const collisions = findSiblingCollisions(siblingGroups)
  for (const collision of collisions) {
    issues.push({
      rule: 'topbar-no-collision',
      message: `[${collision.viewport || 'viewport'}] colisão em ${collision.group}: ${collision.pair[0]} × ${collision.pair[1]} (${collision.overlapX}×${collision.overlapY}px)`
    })
  }
  const requiredViewports = (Array.isArray(input.viewports) ? input.viewports : [])
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0)
    .map((value) => `${Math.round(value)}px`)
  const missing = []
  for (const viewport of requiredViewports) {
    for (const selector of TOPBAR_GEOMETRY_SELECTORS) {
      if (!checked.has(`${selector}@${viewport}`)) missing.push(`${selector}@${viewport}`)
    }
  }
  if (missing.length > 0) {
    issues.push({
      rule: 'topbar-geometry-coverage',
      message: `cobertura ausente na topbar: ${missing.join(', ')}`
    })
  }

  const topBarLines = (Array.isArray(input.topBarLines) ? input.topBarLines : []).filter(
    (entry) => entry && typeof entry === 'object'
  )
  const singleLineIssues = []
  const singleLineViewports = new Set()
  let singleLineChecked = 0
  const evaluateSingleLine = (entry) => {
    const viewport = String(entry?.viewport ?? '')
    const width = Number.parseFloat(viewport)
    if (!Number.isFinite(width) || width < TOPBAR_SINGLE_LINE_MIN_VIEWPORT) return
    singleLineChecked += 1
    singleLineViewports.add(viewport)
    const problems = []
    const elements = Array.isArray(entry?.elements) ? entry.elements : []
    if (elements.length < 4) problems.push(`elementos visíveis insuficientes (${elements.length})`)
    const root = entry?.rootRect ?? {}
    const rootLeft = Number(root.left ?? 0)
    const rootRight = Number(root.right ?? rootLeft + Number(root.width ?? 0))
    const rects = []
    for (const element of elements) {
      const rect = element?.rect ?? {}
      const left = Number(rect.left ?? 0)
      const top = Number(rect.top ?? 0)
      const right = Number(rect.right ?? left + Number(rect.width ?? 0))
      const bottom = Number(rect.bottom ?? top + Number(rect.height ?? 0))
      const label = String(element?.label ?? element?.selector ?? '?')
      if (
        ![left, top, right, bottom].every(Number.isFinite) ||
        right - left <= 0 ||
        bottom - top <= 0
      ) {
        problems.push(`geometria inválida em ${label}`)
        continue
      }
      if (left < rootLeft - 2 || right > rootRight + 2) {
        problems.push(
          `${label} fora da largura da topbar (${left.toFixed(1)}..${right.toFixed(1)} vs ${rootLeft.toFixed(1)}..${rootRight.toFixed(1)})`
        )
      }
      rects.push({ label, left, top, right, bottom, centerY: (top + bottom) / 2 })
    }
    if (rects.length > 0) {
      const minTop = Math.min(...rects.map((rect) => rect.top))
      const maxTop = Math.max(...rects.map((rect) => rect.top))
      const minBottom = Math.min(...rects.map((rect) => rect.bottom))
      const maxBottom = Math.max(...rects.map((rect) => rect.bottom))
      const minCenter = Math.min(...rects.map((rect) => rect.centerY))
      const maxCenter = Math.max(...rects.map((rect) => rect.centerY))
      const height = maxBottom - minTop
      if (
        maxTop - minTop > TOPBAR_SINGLE_LINE_TOP_TOLERANCE_PX ||
        maxBottom - minBottom > TOPBAR_SINGLE_LINE_TOP_TOLERANCE_PX ||
        maxCenter - minCenter > TOPBAR_SINGLE_LINE_CENTER_TOLERANCE_PX ||
        height > TOPBAR_SINGLE_LINE_MAX_HEIGHT_PX
      ) {
        problems.push(
          `topbar em mais de uma linha: altura=${height.toFixed(1)}px top=${minTop.toFixed(1)}..${maxTop.toFixed(1)} centroY=${minCenter.toFixed(1)}..${maxCenter.toFixed(1)}`
        )
      }
    }
    if (problems.length > 0) {
      singleLineIssues.push({ viewport, problems })
      issues.push({
        rule: 'topbar-single-line',
        message: `[${viewport}] topbar deve caber em 1 linha: ${problems.join('; ')}`
      })
    }
  }
  for (const entry of topBarLines) evaluateSingleLine(entry)
  for (const viewport of requiredViewports) {
    const width = Number.parseFloat(viewport)
    if (!Number.isFinite(width) || width < TOPBAR_SINGLE_LINE_MIN_VIEWPORT) continue
    if (!singleLineViewports.has(viewport)) {
      singleLineIssues.push({ viewport, problems: ['dados de geometria da topbar ausentes'] })
      issues.push({
        rule: 'topbar-single-line',
        message: `[${viewport}] dados de geometria da topbar em 1 linha ausentes`
      })
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    overflow,
    siblingGroups,
    collisions,
    topBarLines,
    viewports: [...new Set(overflow.map((entry) => String(entry?.viewport ?? '')).filter(Boolean))],
    results: [
      {
        id: 'topbar-no-overflow',
        ok: overflowIssues.length === 0,
        detail: `${overflow.length} entrada(s) da topbar verificada(s)`
      },
      {
        id: 'topbar-no-collision',
        ok: collisions.length === 0,
        detail: `${siblingGroups.length} grupo(s) da topbar verificado(s)`
      },
      {
        id: 'topbar-geometry-coverage',
        ok: missing.length === 0,
        detail: requiredViewports.length > 0 ? requiredViewports.join(', ') : 'viewports coletados'
      },
      {
        id: 'topbar-single-line',
        ok: singleLineIssues.length === 0,
        detail: `${singleLineChecked} entrada(s) de topbar em >=${TOPBAR_SINGLE_LINE_MIN_VIEWPORT}px verificada(s) em 1 linha`
      }
    ]
  }
}

export function evaluateBotCardVisibilityGeometry(input = {}) {
  const elements = Array.isArray(input.elements) ? input.elements : []
  const siblingGroups = (Array.isArray(input.siblingGroups) ? input.siblingGroups : []).filter(
    (group) => typeof group?.group === 'string' && group.group.startsWith('bot-card-visibility:')
  )
  const selectors = (Array.isArray(input.selectors) ? input.selectors : []).map(String).filter(Boolean)
  const viewports = (Array.isArray(input.viewports) ? input.viewports : [])
    .map((value) => String(value))
    .filter(Boolean)

  const issues = []
  const overflowIssues = []
  for (const entry of elements) {
    const rect = entry?.rect ?? {}
    const left = Number(rect.left ?? 0)
    const right = Number(rect.right ?? left + Number(rect.width ?? 0))
    const top = Number(rect.top ?? 0)
    const bottom = Number(rect.bottom ?? top + Number(rect.height ?? 0))
    const viewportWidth = Number(entry?.viewportWidth ?? 0)
    const cardRect = entry?.cardRect ?? null
    const cardLeft = cardRect ? Number(cardRect.left ?? 0) : null
    const cardRight = cardRect ? Number(cardRect.right ?? 0) : null
    const invalidRect =
      !Number.isFinite(left) ||
      !Number.isFinite(right) ||
      right - left <= 0 ||
      !Number.isFinite(top) ||
      !Number.isFinite(bottom) ||
      bottom - top <= 0
    const overflowViewport =
      Number.isFinite(viewportWidth) && viewportWidth > 0 && (left < -1 || right > viewportWidth + 1)
    const overflowCard =
      Boolean(cardRect) &&
      Number.isFinite(cardLeft) &&
      Number.isFinite(cardRight) &&
      (left < cardLeft - 1 || right > cardRight + 1)
    if (invalidRect || overflowViewport || overflowCard) {
      overflowIssues.push(entry)
      issues.push({
        rule: 'bot-card-visibility-no-overflow',
        message: `[${entry?.viewport ?? ''}] overflow geométrico em ${entry?.selector ?? ''} (${entry?.label ?? ''}): left=${left.toFixed(1)} right=${right.toFixed(1)} viewport=${viewportWidth}${cardRect ? ` card=${cardLeft?.toFixed(1)}..${cardRight?.toFixed(1)}` : ''}`
      })
    }
  }

  const collisions = findSiblingCollisions(siblingGroups)
  for (const collision of collisions) {
    issues.push({
      rule: 'bot-card-visibility-no-collision',
      message: `[${collision.viewport || 'viewport'}] colisão em ${collision.group}: ${collision.pair[0]} × ${collision.pair[1]} (${collision.overlapX}×${collision.overlapY}px)`
    })
  }

  const checked = new Set(elements.map((entry) => `${entry?.selector ?? ''}@${entry?.viewport ?? ''}`))
  const missing = []
  for (const viewport of viewports) {
    for (const selector of selectors) {
      if (!checked.has(`${selector}@${viewport}`)) missing.push(`${selector}@${viewport}`)
    }
  }
  if (missing.length > 0) {
    issues.push({
      rule: 'bot-card-visibility-geometry-coverage',
      message: `cobertura geométrica ausente dos novos elementos: ${missing.join(', ')}`
    })
  }

  return {
    ok: issues.length === 0,
    issues,
    elements,
    siblingGroups,
    collisions,
    viewports: [...new Set(elements.map((entry) => String(entry?.viewport ?? '')).filter(Boolean))],
    results: [
      {
        id: 'bot-card-visibility-no-overflow',
        ok: overflowIssues.length === 0,
        detail: `${elements.length} elemento(s) verificado(s)`
      },
      {
        id: 'bot-card-visibility-no-collision',
        ok: collisions.length === 0,
        detail: `${siblingGroups.length} grupo(s) de irmãos verificado(s)`
      },
      {
        id: 'bot-card-visibility-geometry-coverage',
        ok: missing.length === 0,
        detail:
          selectors.length > 0 && viewports.length > 0
            ? `${selectors.length} seletor(es) × ${viewports.length} viewport(s)`
            : 'cobertura não exigida'
      }
    ]
  }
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
