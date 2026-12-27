import { NARROW_WIDTH, minutesAgo, hoursAgo, cleanHomeSeries, homeChatRef, recentChat, createBot, createSnapshot, scenarioBase } from './shared.mjs'

export function buildCleanHomeIdle() {
  const homeId = 'a1530001-0000-4000-8000-000000000001'
  const endedChatId = 'a1530001-0000-4000-8000-000000000002'
  const originSessionId = 'a1530001-0000-4000-8000-000000000009'
  const clearedAtMs = minutesAgo(30)
  const endedAtMs = minutesAgo(5)
  const chefe = createBot({
    id: 'bot-chefe-entrega',
    folder: 'chefe-entrega',
    name: 'Chefe-Entrega',
    roleLabel: 'Coordenação · Release',
    avatarSrc: 'assets/bot-mascots/A1.svg',
    accentHex: '#6d28d9',
    liveState: 'idle',
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(clearedAtMs),
    chatUsageId: homeId,
    telemetryChat: homeChatRef(homeId, clearedAtMs),
    latestChat: homeChatRef(homeId, clearedAtMs),
    recentNonHomeChat: recentChat({
      chatId: endedChatId,
      title: 'Auditor-Noturno: Revisar checklist de deploy',
      originSessionId,
      atMs: endedAtMs,
      roundsCount: 4,
      contextPct: 9
    }),
    lastActivityAtMs: endedAtMs
  })
  const auditor = createBot({
    id: 'bot-auditor-noturno',
    folder: 'auditor-noturno',
    name: 'Auditor-Noturno',
    roleLabel: 'Auditoria · Regressão',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#0f766e',
    liveState: 'idle',
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(hoursAgo(2)),
    chatUsageId: 'a1530001-0000-4000-8000-000000000003',
    telemetryChat: homeChatRef('a1530001-0000-4000-8000-000000000003', hoursAgo(2)),
    latestChat: homeChatRef('a1530001-0000-4000-8000-000000000003', hoursAgo(2)),
    lastActivityAtMs: hoursAgo(2)
  })
  return {
    ...scenarioBase(
      'clean-home-idle',
      'Home limpa + chat encerrado (Opção C)',
      'Bot com Home limpa pós-/clear e chat paralelo encerrado há 5m como barra-pai Handoff compacta (· há 5m, sem ○) + bot ocioso compacto sem chat paralelo elegível.',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots: [chefe, auditor],
      items: []
    }),
    setup: {},
    expectedBotIds: ['bot-chefe-entrega', 'bot-auditor-noturno'],
    checks: [
      {
        id: 'clean-home-label-absent',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-clean-home',
        maxCount: 0
      },
      {
        id: 'clean-home-scope-absent',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-chart-scope',
        maxCount: 0
      },
      {
        id: 'clean-home-collapse-toggle',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear', 'rodadas']
      },
      {
        id: 'clean-home-collapsed-by-default',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-ctx-ring, .bot-ctx-readout, .bot-chart-scope, .bot-row-foot, .bot-chart-toggle',
        maxCount: 0
      },
      {
        id: 'idle-compact-home-collapse-toggle',
        scopeBot: 'bot-auditor-noturno',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear', 'rodadas']
      },
      {
        id: 'ended-parallel-chat-state',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-row .bot-secondary-chat-state',
        count: 1,
        textIncludes: ['· há 5m'],
        textNotIncludes: ['○']
      },
      {
        id: 'ended-parallel-chat-title',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-title',
        count: 1,
        textIncludes: ['Revisar checklist de deploy'],
        textNotIncludes: ['Auditor-Noturno:', '💬']
      },
      {
        id: 'ended-parallel-chat-handoff-parent',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"]',
        count: 1,
        textIncludes: ['Revisar checklist de deploy', 'ctx 9% · 4r', '· há 5m'],
        textNotIncludes: ['○', 'Handoff ·']
      },
      {
        id: 'ended-parallel-chat-handoff-no-tag-pill',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"] .bot-secondary-chat-tag',
        maxCount: 0
      },
      {
        id: 'handoffs-bar-absent',
        selector: '.handoffs-bar, .handoff-item-badge',
        maxCount: 0
      },
      {
        id: 'bot-card-no-handoff-strip-text',
        selector: '.bot-card',
        textNotIncludes: ['Em handoff (', 'In handoff (']
      },
      {
        id: 'ended-parallel-chat-no-empty-connector',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-chat-children',
        maxCount: 0
      },
      {
        id: 'ended-parallel-chat-link',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-link',
        count: 1,
        attrIncludes: {
          title: 'Abrir chat do bot',
          'aria-label': 'Abrir chat do bot'
        },
        attrs: {
          'data-open-bot': 'bot-chefe-entrega',
          'data-chat-id': 'a1530001-0000-4000-8000-000000000002',
          'data-host-id': 'local'
        }
      },
      {
        id: 'ended-parallel-chat-origin-link',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-origin-link',
        count: 1,
        attrIncludes: {
          title: 'Abrir chat de origem: Auditor-Noturno',
          'aria-label': 'Abrir chat de origem: Auditor-Noturno'
        },
        attrs: {
          'data-open-bot': 'bot-auditor-noturno',
          'data-bot-name': 'Auditor-Noturno',
          'data-bot-folder': 'auditor-noturno',
          'data-chat-id': originSessionId,
          'data-host-id': 'local'
        }
      },
      {
        id: 'ended-parallel-chat-sender-avatar',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-origin .chat-origin-avatar',
        count: 1,
        attrs: {
          'data-chat-origin-bot': 'bot-auditor-noturno',
          title: 'Passado por Auditor-Noturno'
        }
      },
      {
        id: 'ended-parallel-chat-sender-avatar-src',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-origin .chat-origin-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/B1.svg' }
      },
      {
        id: 'ended-parallel-chat-no-nested-interactive',
        scopeBot: 'bot-chefe-entrega',
        selector: 'button button',
        maxCount: 0
      },
      {
        id: 'ended-parallel-chat-pill-inside-link',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-link .bot-secondary-chat-meta',
        count: 1,
        textIncludes: ['ctx 9% · 4r']
      },
      {
        id: 'no-redundant-open-button',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-open, .thread-chat-open',
        maxCount: 0
      },
      {
        id: 'clean-home-has-no-chart',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-chart-block',
        maxCount: 0
      },
      {
        id: 'idle-bot-is-compact',
        scopeBot: 'bot-auditor-noturno',
        selector: '[data-idle-compact="1"]',
        count: 1
      },
      {
        id: 'idle-bot-has-no-parallel-chat',
        scopeBot: 'bot-auditor-noturno',
        selector: '.bot-secondary-chat-row',
        maxCount: 0
      },
      {
        id: 'clean-home-has-no-task-checklist',
        scopeBot: 'bot-chefe-entrega',
        selector: '.task-checklist-card',
        maxCount: 0
      },
      {
        id: 'recent-collapse-toggle',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-recent-collapse-toggle',
        count: 1,
        textIncludes: ['Recente:', 'Revisar checklist de deploy', '5m'],
        textNotIncludes: ['Home limpa']
      },
      {
        id: 'clean-card-no-legacy-text',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      }
    ]
  }
}
