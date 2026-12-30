import {
  FOCUS_PENDING_BOT_IDS,
  FOCUS_RESTING_BOT_IDS,
  FOCUS_RUNNING_BOT_ID
} from '../ui-audit-fixtures/focus-mode/fixture-data.mjs'

function focusModeProbes({ withRunning, totalBots }) {
  const pendingBotId = FOCUS_PENDING_BOT_IDS[0]
  const runningIds = withRunning ? [FOCUS_RUNNING_BOT_ID] : []
  const summaryIncludes = withRunning
    ? ['1 rodando', `${FOCUS_PENDING_BOT_IDS.length} com pendência`, `${FOCUS_RESTING_BOT_IDS.length} em repouso`]
    : [`${FOCUS_PENDING_BOT_IDS.length} com pendência`, `${FOCUS_RESTING_BOT_IDS.length} em repouso`]
  return [
    {
      id: 'focus-pending-expand',
      kind: 'focus-pending-toggle',
      selector: `.bot-card[data-bot-card="${pendingBotId}"] [data-toggle-focus-pending="${pendingBotId}"]`,
      expected: { botId: pendingBotId, expanded: true }
    },
    {
      id: 'focus-pending-collapse',
      kind: 'focus-pending-toggle',
      selector: `.bot-card[data-bot-card="${pendingBotId}"] [data-toggle-focus-pending="${pendingBotId}"]`,
      expected: { botId: pendingBotId, expanded: false }
    },
    {
      id: 'focus-rest-drawer-open',
      kind: 'focus-rest-drawer-toggle',
      selector: '[data-toggle-focus-rest-drawer="1"]',
      expected: { open: true, restingIds: [...FOCUS_RESTING_BOT_IDS] }
    },
    {
      id: 'focus-rest-drawer-close',
      kind: 'focus-rest-drawer-toggle',
      selector: '[data-toggle-focus-rest-drawer="1"]',
      expected: { open: false }
    },
    {
      id: 'focus-mode-off',
      kind: 'focus-mode-toggle',
      selector: '[data-toggle-focus-mode="1"]',
      expected: {
        checked: false,
        totalBots,
        summaryIncludes: [`${totalBots} de ${totalBots} visíveis`],
        summaryNotIncludes: ['em repouso', 'com pendência', 'rodando']
      }
    },
    {
      id: 'focus-mode-on',
      kind: 'focus-mode-toggle',
      selector: '[data-toggle-focus-mode="1"]',
      expected: {
        checked: true,
        totalBots,
        runningIds,
        pendingIds: [...FOCUS_PENDING_BOT_IDS],
        restingIds: [...FOCUS_RESTING_BOT_IDS],
        summaryIncludes,
        summaryNotIncludes: ['visíveis', 'itens abertos', 'ocultos']
      }
    }
  ]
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
      id: 'exec-graph-click-handoff-again-closes',
      kind: 'exec-graph-node',
      selector: '.drawer [data-exec-graph-node="handoff:handoff-ui143"]',
      nodeId: 'handoff:handoff-ui143',
      expected: { nodeId: 'handoff:handoff-ui143', close: true }
    },
    {
      id: 'exec-graph-click-w2',
      kind: 'exec-graph-node',
      selector: '.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w2"]',
      nodeId: 'worker:ctx_ui143_orca_insights_w2',
      expected: { nodeId: 'worker:ctx_ui143_orca_insights_w2' }
    },
    {
      id: 'exec-inspector-close-button',
      kind: 'exec-inspector-close',
      selector: '.drawer [data-close-exec-inspector="1"]'
    },
    {
      id: 'exec-graph-click-validator-r1',
      kind: 'exec-graph-node',
      selector: '.drawer [data-exec-graph-node="validator:sess-ui143-val-r1"]',
      nodeId: 'validator:sess-ui143-val-r1',
      expected: { nodeId: 'validator:sess-ui143-val-r1' }
    },
    {
      id: 'audit-reader-handoff-orca-dev',
      kind: 'exec-audit-reader',
      selector:
        '.drawer [data-dom-key="drawer-insights-skills"] [data-audit-focus-node="bot-orca-dev"]',
      expected: { nodeId: 'handoff:handoff-ui143' }
    },
    {
      id: 'audit-reader-worker-w1',
      kind: 'exec-audit-reader',
      selector:
        '.drawer [data-dom-key="drawer-insights-skills"] [data-audit-focus-node="ctx_ui143_orca_insights_w1"]',
      expected: { nodeId: 'worker:ctx_ui143_orca_insights_w1' }
    },
    {
      id: 'audit-reader-worker-w2',
      kind: 'exec-audit-reader',
      selector:
        '.drawer [data-dom-key="drawer-insights-skills"] [data-audit-focus-node="ctx_ui143_orca_insights_w2"]',
      expected: { nodeId: 'worker:ctx_ui143_orca_insights_w2' }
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
  ],
  'focus-mode-idle': () =>
    focusModeProbes({
      withRunning: false,
      totalBots: FOCUS_PENDING_BOT_IDS.length + FOCUS_RESTING_BOT_IDS.length
    }),
  'focus-mode-running': () =>
    focusModeProbes({
      withRunning: true,
      totalBots: 1 + FOCUS_PENDING_BOT_IDS.length + FOCUS_RESTING_BOT_IDS.length
    })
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

export function diffDropdownStates(beforeDropdowns, afterDropdowns) {
  const before = normalizeDropdownStateMap(beforeDropdowns)
  const after = normalizeDropdownStateMap(afterDropdowns)
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).sort()
  const changed = []
  for (const key of keys) {
    if (JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null)) changed.push(key)
  }
  return { before, after, changed }
}
