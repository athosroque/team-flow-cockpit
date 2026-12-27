export function buildBotCardVisibilitySpec() {
  return {
    setup: {
      expandCharts: ['bot-vis-home-active'],
      clickAfterProbes: [
        '.bot-card[data-bot-card="bot-vis-delegation"] [data-bot-delegation-toggle]',
        '.bot-card[data-bot-card="bot-vis-multi-sender"] [data-bot-delegation-toggle]',
        '.bot-card[data-bot-card="bot-vis-retorno"] .thread.session .bot-chat-parent-tasks > summary'
      ]
    },
    geometryViewports: [420, 520, 560, 920],
    visibilityGeometrySelectors: [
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
    ],
    expectedBotIds: [
      'bot-vis-recent',
      'bot-vis-chat',
      'bot-vis-worker',
      'bot-vis-home-active',
      'bot-vis-delegation',
      'bot-vis-target',
      'bot-vis-multi-sender',
      'bot-vis-multi-target',
      'bot-vis-multi-target-b',
      'bot-vis-deleg-local',
      'bot-vis-local-target',
      'bot-vis-clean-tree',
      'bot-vis-retorno'
    ],
    checks: [
      {
        id: 'global-no-clean-home-class',
        selector: '.bot-clean-home',
        maxCount: 0
      },
      {
        id: 'recent-idle-toggle',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-recent-collapse-toggle',
        count: 1,
        textIncludes: ['Recente:', 'Revisar histórico recolhido', '16h'],
        textNotIncludes: ['Home limpa', 'Clean Home']
      },
      {
        id: 'recent-idle-header',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['Home · há 30m (inativa)']
      },
      {
        id: 'recent-idle-home-zero',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'recent-idle-home-expanded-ring',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-home-collapse-body .bot-ctx-ring-val',
        count: 1,
        textIncludes: ['0%']
      },
      {
        id: 'recent-idle-readout-zero',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-home-collapse-body [data-ctx-readout]',
        count: 1,
        textIncludes: ['Home · ctx 0 / 1M']
      },
      {
        id: 'recent-idle-no-worker-or-delegation',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-worker-lines, .bot-worker-sub-line, .bot-delegation-pill-slot, .bot-delegation-toggle, .bot-delegation-dropdown-slot',
        maxCount: 0
      },
      {
        id: 'recent-idle-no-scope-pill',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'recent-idle-no-live-contradiction',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-card',
        count: 1,
        textIncludes: ['Home · há 30m (inativa)'],
        textNotIncludes: ['worker ativo', 'chat paralelo', 'ativo agora']
      },
      {
        id: 'recent-idle-no-main-chat-row',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-recent-chat-slot .bot-secondary-chat-row',
        maxCount: 0
      },
      {
        id: 'recent-pedido-long-ellipsis',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-home-prompt-text',
        count: 1,
        textIncludes: ['Revisar com calma', '…'],
        textNotIncludes: ['FIM-PEDIDO-LONGO']
      },
      {
        id: 'recent-pedido-tooltip-full',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-home-prompt',
        count: 1,
        attrIncludes: { title: 'FIM-PEDIDO-LONGO' }
      },
      {
        id: 'recent-idle-no-clean-legacy',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'chat-active-tone',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-card',
        count: 1,
        attrs: { 'data-activity-tone': 'chat' }
      },
      {
        id: 'chat-active-pill',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-activity-pill-chat',
        count: 1,
        textIncludes: ['● Novo chat ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'chat-no-scope-pill',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'chat-active-row-blue',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-secondary-chat-row.is-chat-active[data-chat-kind="chat"]',
        count: 1,
        textIncludes: ['Chat', '· há 2m', 'ctx 14% · 3r', 'Tarefa em chat paralelo'],
        textNotIncludes: ['○']
      },
      {
        id: 'chat-active-no-empty-connector',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-chat-children',
        maxCount: 0
      },
      {
        id: 'chat-home-collapsed-zero',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'chat-no-worker-lines',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-worker-lines, .bot-delegation-pill-slot, .bot-delegation-toggle, .bot-delegation-dropdown-slot',
        maxCount: 0
      },
      {
        id: 'chat-no-clean-legacy',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'worker-tone',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-card',
        count: 1,
        attrs: { 'data-activity-tone': 'worker' }
      },
      {
        id: 'handoff-worker-precedence-tone',
        scopeBot: 'bot-vis-target',
        selector: '.bot-card',
        count: 1,
        attrs: { 'data-activity-tone': 'worker' }
      },
      {
        id: 'handoff-worker-precedence-pill',
        scopeBot: 'bot-vis-target',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['⚡ 1 worker ativo'],
        textNotIncludes: ['Handoff ativo', 'Novo chat ativo']
      },
      {
        id: 'worker-pill',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-activity-pill-worker',
        count: 1,
        textIncludes: ['⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'worker-header-no-ativo-agora',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'worker-no-scope-pill',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'worker-home-collapsed-zero',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1,05M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'worker-sub-line',
        scopeBot: 'bot-vis-worker',
        selector: '.thread[data-thread-key="ctx_ui160_vis_worker"].is-worker-active.st-worker-active',
        count: 1,
        textIncludes: ['⚡ WORKER #1', 'Entregar sub-linha compacta de worker', '● rodando'],
        textNotIncludes: ['Executando', '⚙ Worker']
      },
      {
        id: 'worker-sub-line-no-duplicate',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-worker-sub-line',
        maxCount: 0
      },
      {
        id: 'worker-sub-line-no-green-st-work',
        scopeBot: 'bot-vis-worker',
        selector: '.thread.st-work',
        maxCount: 0
      },
      {
        id: 'worker-sub-tag',
        scopeBot: 'bot-vis-worker',
        selector: '.thread .bot-worker-sub-tag',
        count: 1,
        textIncludes: ['⚡ WORKER #1'],
        textNotIncludes: ['⚙ Worker']
      },
      {
        id: 'worker-thread-chart-collapsed',
        scopeBot: 'bot-vis-worker',
        selector: '.thread[data-thread-key="ctx_ui160_vis_worker"] .metrics-dd-btn[aria-expanded="false"]',
        count: 1,
        textIncludes: ['ctx'],
        textNotIncludes: ['▸ Gráfico']
      },
      {
        id: 'worker-thread-chart-no-area',
        scopeBot: 'bot-vis-worker',
        selector: '.thread[data-thread-key="ctx_ui160_vis_worker"] .thread-chart-panel .bot-chart-area',
        maxCount: 0
      },
      {
        id: 'worker-no-loose-telemetry',
        scopeBot: 'bot-vis-worker',
        selector: '.worker-telemetry, [data-thread-chart-toggle]',
        maxCount: 0
      },
      {
        id: 'worker-miss-suppressed',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-miss-slot .miss-alert, .bot-clean-home',
        maxCount: 0
      },
      {
        id: 'worker-no-delegation',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-delegation-slot, .bot-delegation-pill-slot, .bot-delegation-toggle, .bot-delegation-dropdown-slot',
        maxCount: 0
      },
      {
        id: 'worker-no-clean-legacy',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'worker-without-chat-parent-no-fake-bar',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-secondary-chat-row, .bot-chat-children',
        maxCount: 0
      },
      {
        id: 'home-active-pills',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-activity-pill',
        count: 2,
        textIncludes: ['● Home ativa', '⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'home-active-no-scope-pill',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'home-active-expanded',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-home-collapse-toggle, .bot-home-collapse-body',
        maxCount: 0
      },
      {
        id: 'home-active-readout',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-ctx-readout',
        count: 1,
        textIncludes: ['Home · ctx 160,0k / 1M']
      },
      {
        id: 'home-active-chart',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-chart-block .bot-bar-col',
        minCount: 1
      },
      {
        id: 'home-active-worker-sub-line',
        scopeBot: 'bot-vis-home-active',
        selector: '.thread[data-thread-key="ctx_ui160_vis_home_w1"].is-worker-active.st-worker-active',
        count: 1,
        textIncludes: ['⚡ WORKER #1', 'Worker paralelo na Home ativa', '● rodando'],
        textNotIncludes: ['Executando', '⚙ Worker']
      },
      {
        id: 'home-active-pedido-short-no-ellipsis',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-home-prompt-text',
        count: 1,
        textIncludes: ['Ajustar o card do bot'],
        textNotIncludes: ['…']
      },
      {
        id: 'home-active-worker-no-duplicate-sub-line',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-worker-sub-line',
        maxCount: 0
      },
      {
        id: 'home-active-worker-no-green-st-work',
        scopeBot: 'bot-vis-home-active',
        selector: '.thread.st-work',
        maxCount: 0
      },
      {
        id: 'home-active-no-clean-legacy',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'delegation-pill',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-name-line .bot-delegation-toggle',
        count: 1,
        textIncludes: ['↗', 'Alvo-Entrega', '⚡ 1w'],
        textNotIncludes: ['Em execução via', 'Running via', 'Home limpa', 'Clean Home'],
        attrs: { 'aria-expanded': 'true' },
        attrIncludes: {
          'aria-label': 'Delegação ativa: Alvo-Entrega',
          title: 'Delegação ativa: Alvo-Entrega'
        }
      },
      {
        id: 'delegation-arrow',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-arrow',
        count: 1,
        textIncludes: ['↗']
      },
      {
        id: 'delegation-target',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-target',
        count: 1,
        attrs: { 'data-delegation-target': 'bot-vis-target' }
      },
      {
        id: 'delegation-live-short',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-live-short',
        count: 1,
        textIncludes: ['⚡ 1w'],
        attrs: { class: 'bot-delegation-live-short bot-delegation-live-short-worker' }
      },
      {
        id: 'delegation-chevron',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-chevron',
        count: 1,
        textIncludes: ['▴']
      },
      {
        id: 'delegation-dropdown-below-head',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-dropdown-slot',
        count: 1,
        attrs: { 'data-bot-delegation-dropdown-slot': 'bot-vis-delegation' }
      },
      {
        id: 'delegation-no-legacy-banner',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-slot, .bot-delegation-prefix, .bot-delegation-pill, .bot-delegation-overflow',
        maxCount: 0
      },
      {
        id: 'delegation-avatar-neutral-dot',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-status-dot.st-idle',
        count: 1
      },
      {
        id: 'delegation-avatar-no-colored-dot',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-status-dot.st-work, .bot-status-dot.st-rev, .bot-status-dot.st-wait, .bot-status-dot.st-needs, .bot-status-dot.st-error',
        maxCount: 0
      },
      {
        id: 'delegation-avatar-hit-idle',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-avatar-hit',
        count: 1,
        attrs: { 'data-activity-tone': 'idle' }
      },
      {
        id: 'delegation-avatar',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/D1.svg' }
      },
      {
        id: 'delegation-dedup-single-entry',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-dropdown .bot-delegation-entry',
        count: 1,
        textIncludes: ['Item #160 · Visibilidade do card de bot ↗'],
        textNotIncludes: ['⚙ Worker']
      },
      {
        id: 'delegation-live-status-worker',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-live-status.bot-delegation-live-status-worker',
        count: 1,
        textIncludes: ['● rodando']
      },
      {
        id: 'delegation-dedup-single-live-line',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-live-line',
        count: 1,
        textIncludes: ['↳ Alvo-Entrega · Worker #1 · Executar item 160 no alvo · ● rodando'],
        attrs: { 'data-delegation-live-tone': 'worker' }
      },
      {
        id: 'multi-delegation-pill',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-name-line .bot-delegation-toggle, .bot-compact-row .bot-delegation-toggle',
        count: 1,
        textIncludes: ['↗', '2 bots', '⚡ 2w'],
        textNotIncludes: ['Em execução via', 'Running via'],
        attrs: { 'aria-expanded': 'true' },
        attrIncludes: {
          'aria-label': 'Delegação ativa: Alvo-Multi (⚡ 2 workers) · Alvo-Multi-B (💬 chat ativo)'
        }
      },
      {
        id: 'multi-delegation-avatars',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-avatars .bot-delegation-avatar',
        count: 2
      },
      {
        id: 'multi-delegation-entries',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-dropdown .bot-delegation-entry',
        count: 3,
        textIncludes: [
          'Item #101 · Item cento e um ↗',
          'Item #102 · Item cento e dois ↗',
          'Handoff paralelo'
        ]
      },
      {
        id: 'multi-delegation-handoff-chat-line',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-live-line',
        count: 3,
        textIncludes: ['↳ Alvo-Multi-B · Chat de handoff · ● ativo']
      },
      {
        id: 'multi-delegation-handoff-chat-status',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-live-status.bot-delegation-live-status-chat',
        count: 1,
        textIncludes: ['● ativo']
      },
      {
        id: 'multi-delegation-worker-status',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-live-status.bot-delegation-live-status-worker',
        minCount: 1,
        textIncludes: ['● rodando']
      },
      {
        id: 'multi-delegation-live-line-tone-chat',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-live-line.bot-delegation-live-line-chat',
        count: 1,
        attrs: { 'data-delegation-live-tone': 'chat' }
      },
      {
        id: 'local-delegation-dot-active',
        scopeBot: 'bot-vis-deleg-local',
        selector: '.bot-status-dot.st-work',
        count: 1
      },
      {
        id: 'local-delegation-avatar-tone',
        scopeBot: 'bot-vis-deleg-local',
        selector: '.bot-avatar-hit',
        count: 1,
        attrs: { 'data-activity-tone': 'worker' }
      },
      {
        id: 'local-delegation-pill',
        scopeBot: 'bot-vis-deleg-local',
        selector: '.bot-name-line .bot-delegation-toggle',
        count: 1,
        textIncludes: ['↗', 'Alvo-Local', '⚡ 1w'],
        textNotIncludes: ['Em execução via', 'Running via'],
        attrs: { 'aria-expanded': 'false' }
      },
      {
        id: 'local-delegation-dropdown-closed',
        scopeBot: 'bot-vis-deleg-local',
        selector: '.bot-delegation-dropdown-slot, .bot-delegation-dropdown',
        maxCount: 0
      },
      {
        id: 'delegation-target-no-slot',
        scopeBot: 'bot-vis-target',
        selector: '[data-bot-delegation-slot="bot-vis-target"], .bot-delegation-pill-slot, .bot-delegation-toggle',
        maxCount: 0
      },
      {
        id: 'handoff-parent-bar-above-child-worker',
        scopeBot: 'bot-vis-target',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"][data-chat-source="recent"]',
        count: 1,
        textIncludes: ['Handoff do item 160', 'ctx 8% · 1r', '· há 4m'],
        textNotIncludes: ['○', 'Passado por', 'Handoff ·']
      },
      {
        id: 'handoff-parent-avatar-purple-ring',
        scopeBot: 'bot-vis-target',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"] .chat-origin-avatar',
        count: 1,
        attrs: { 'data-chat-origin-bot': 'bot-vis-delegation' }
      },
      {
        id: 'handoff-parent-vertical-connector-purple',
        scopeBot: 'bot-vis-target',
        selector: '.bot-chat-node[data-chat-source="recent"] .bot-chat-children[data-chat-kind="handoff"] .thread.is-worker-linked[data-thread-key="ctx_ui160_vis_160"]',
        count: 1,
        textIncludes: ['⚡ WORKER', 'Executar item 160 no alvo', '● rodando']
      },
      {
        id: 'clean-tree-two-children',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-node[data-chat-source="recent"] .bot-chat-children[data-chat-kind="handoff"] .bot-chat-child',
        count: 2
      },
      {
        id: 'clean-tree-healthy-child-green-dot',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child[data-chat-child="ctx_ui173_tree_healthy"][data-tree-tone="healthy"] .bot-chat-dot[data-tree-dot="healthy"]',
        count: 1
      },
      {
        id: 'clean-tree-healthy-child-completed',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child[data-chat-child="ctx_ui173_tree_healthy"] .thread.is-worker-linked.st-done[data-thread-key="ctx_ui173_tree_healthy"]',
        count: 1,
        textIncludes: ['Montar trilha da árvore limpa']
      },
      {
        id: 'clean-tree-healthy-child-single-dot',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child[data-chat-child="ctx_ui173_tree_healthy"] .bot-chat-dot',
        count: 1
      },
      {
        id: 'clean-tree-healthy-child-l1-worker-status',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child[data-chat-child="ctx_ui173_tree_healthy"] .thread-row-1 .thread-head-meta .thread-state.st-done',
        count: 1,
        textIncludes: ['Concluído']
      },
      {
        id: 'clean-tree-healthy-child-no-waiting-badge',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child[data-chat-child="ctx_ui173_tree_healthy"] .thread-row-2-meta .thread-review-status.st-wait',
        maxCount: 0
      },
      {
        id: 'worker-l1-no-item-status-or-legacy-badges',
        selector: '.thread .thread-row-1 .thread-review-status, .thread-head-badges',
        maxCount: 0
      },
      {
        id: 'handoff-parent-tasks-slot',
        scopeBot: 'bot-vis-target',
        selector: '.bot-secondary-chat-row.bot-chat-parent > .bot-chat-parent-tasks',
        count: 1,
        textIncludes: ['Tarefas', 'Validar handoff da árvore limpa', '1/3'],
        attrs: {
          'data-chat-parent-tasks-kind': 'handoff',
          'data-task-checklist-progress': '1/3'
        }
      },
      {
        id: 'handoff-parent-tasks-not-below-workers',
        scopeBot: 'bot-vis-target',
        selector:
          '.bot-chat-children .bot-chat-parent-tasks, .bot-chat-child .bot-chat-parent-tasks, .thread.session .thread-tasks-toggle',
        maxCount: 0
      },
      {
        id: 'clean-tree-alert-child-amber-dot',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child.is-last[data-chat-child="ctx_ui173_tree_alert"][data-tree-tone="alert"] .bot-chat-dot[data-tree-dot="alert"]',
        count: 1
      },
      {
        id: 'clean-tree-single-last-child',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child.is-last',
        count: 1,
        attrs: { 'data-chat-child': 'ctx_ui173_tree_alert' }
      },
      {
        id: 'clean-tree-alert-subcard',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child[data-tree-tone="alert"] .thread.is-worker-linked[data-thread-key="ctx_ui173_tree_alert"]',
        count: 1,
        textIncludes: ['⚡ WORKER', 'Validar evidência da árvore limpa']
      },
      {
        id: 'handoff-parent-title-link',
        scopeBot: 'bot-vis-target',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"] .bot-secondary-chat-link[data-open-bot="bot-vis-target"]',
        count: 1,
        attrIncludes: { title: 'Abrir chat do bot', 'aria-label': 'Abrir chat do bot' },
        attrs: { 'data-chat-id': 'a1600005-0000-4000-8000-000000000001' }
      },
      {
        id: 'handoff-parent-origin-static-without-session',
        scopeBot: 'bot-vis-target',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"] .bot-secondary-chat-origin-static .chat-origin-avatar',
        count: 1,
        attrs: { 'data-chat-origin-bot': 'bot-vis-delegation' }
      },
      {
        id: 'handoff-parent-origin-no-click-without-session',
        scopeBot: 'bot-vis-target',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"] .bot-secondary-chat-origin-link, .bot-secondary-chat-origin-static[data-open-bot]',
        maxCount: 0
      },
      {
        id: 'multi-target-b-no-delegation',
        scopeBot: 'bot-vis-multi-target-b',
        selector: '.bot-delegation-pill-slot, .bot-delegation-toggle, .bot-delegation-dropdown-slot',
        maxCount: 0
      },
      {
        id: 'multi-target-b-handoff-bar-no-children',
        scopeBot: 'bot-vis-multi-target-b',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"]',
        count: 1,
        textIncludes: ['Handoff paralelo', 'ctx 6% · 1r', '· há 3m'],
        textNotIncludes: ['○', 'Handoff ·']
      },
      {
        id: 'multi-target-b-no-empty-connector',
        scopeBot: 'bot-vis-multi-target-b',
        selector: '.bot-chat-children',
        maxCount: 0
      },
      {
        id: 'delegation-no-clean-legacy',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'retorno-handoff-parent-bar',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-node[data-chat-source="session"][data-chat-kind="handoff"] > .thread.session .bot-secondary-chat-row[data-chat-kind="handoff"]',
        count: 1,
        textIncludes: ['Handoff do item 177', 'ctx 8% · 2r']
      },
      {
        id: 'retorno-children-below-bar-in-dom',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-node[data-chat-source="session"] > .bot-chat-children[data-chat-kind="handoff"] .bot-chat-child[data-chat-child="ctx_ui177_done"] .thread.is-worker-linked[data-thread-key="ctx_ui177_done"]',
        count: 1,
        textIncludes: ['Finalizar retorno do handoff 177', '● Concluído']
      },
      {
        id: 'retorno-worker-concluded-l1',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui177_done"] .thread-row-1 .thread-head-meta .thread-state.st-done',
        count: 1,
        textIncludes: ['● Concluído'],
        textNotIncludes: ['Aguardando', 'rodando']
      },
      {
        id: 'retorno-worker-concluded-no-waiting-badge',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui177_done"] .thread-row-2-meta .thread-review-status',
        maxCount: 0
      },
      {
        id: 'retorno-session-tasks-below-children',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-node > .thread.session > .bot-secondary-chat-row.bot-chat-parent > .bot-chat-parent-tasks',
        count: 1,
        textIncludes: [
          'Tarefas',
          '1/3',
          'Confirmar barra-pai antes dos workers',
          'Validar continuidade da árvore e Retorno'
        ],
        attrs: {
          'data-chat-parent-tasks-kind': 'handoff',
          'data-task-checklist-progress': '1/3'
        }
      },
      {
        id: 'retorno-parent-tasks-not-below-workers',
        scopeBot: 'bot-vis-retorno',
        selector:
          '.bot-chat-children .bot-chat-parent-tasks, .bot-chat-child .bot-chat-parent-tasks, .thread.session .thread-tasks-toggle',
        maxCount: 0
      },
      {
        id: 'retorno-children-below-parent-bar',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-node > .bot-chat-children',
        minCount: 1
      },
      {
        id: 'retorno-no-session-toggle-or-chat-body',
        scopeBot: 'bot-vis-retorno',
        selector:
          '.thread-session-toggle, .thread-session-extra, .thread-session-details, .thread.session .thread-body, .thread.session .pedido-mail, .thread.session .pedido-text, .thread.session .thread-toggle',
        maxCount: 0
      },
      {
        id: 'retorno-no-details-retorno-toggle-labels',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-node[data-chat-source="session"] > .thread.session',
        minCount: 1,
        textNotIncludes: ['▸ Detalhes', '▾ Detalhes', '▸ Retorno', '▾ Retorno']
      },
      {
        id: 'retorno-worker-no-active-class',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui177_done"] .thread.st-worker-active',
        maxCount: 0
      },
      {
        id: 'retorno-same-worktree-two-children',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-node[data-chat-source="session"] > .bot-chat-children[data-chat-kind="handoff"] .bot-chat-child',
        count: 2
      },
      {
        id: 'retorno-worker-concluded-clean-isolation',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui177_done"] .thread.is-worker-linked',
        count: 1,
        textIncludes: ['Finalizar retorno do handoff 177', '● Concluído'],
        textNotIncludes: [
          'Worker paralelo na mesma worktree',
          'npm run test:file -- src/ui-audit.test.ts',
          'rodando',
          'Aguardando',
          'bash'
        ]
      },
      {
        id: 'retorno-worker-concluded-no-active-tool-pill',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui177_done"] .thread-tool-line, .bot-chat-child[data-chat-child="ctx_ui177_done"] .tool-pill',
        maxCount: 0
      },
      {
        id: 'retorno-worker-concluded-l1-no-elapsed',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui177_done"] .thread-row-1 .thread-head-meta .thread-state.st-done',
        count: 1,
        textIncludes: ['● Concluído'],
        textNotIncludes: ['rodando', 'Aguardando', '⏳', '·']
      },
      {
        id: 'retorno-same-worktree-running-isolated',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui168_same_wt_running"] .thread.is-worker-linked',
        count: 1,
        textIncludes: ['Worker paralelo na mesma worktree', '● rodando', 'Terminal', 'npm run test:file -- src/ui-audit.test.ts'],
        textNotIncludes: ['Finalizar retorno do handoff 177', 'Item 177 Worker']
      },
      {
        id: 'retorno-same-worktree-running-active-class',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui168_same_wt_running"] .thread.is-worker-linked.st-worker-active.is-worker-active',
        count: 1
      },
      {
        id: 'retorno-same-worktree-running-tool-pill',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui168_same_wt_running"] .thread-tool-line .tool-pill',
        count: 1,
        textIncludes: ['Terminal', 'npm run test:file -- src/ui-audit.test.ts']
      },
      {
        id: 'retorno-item-prefix-stripped',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui168_same_wt_running"] .thread-title-row .thread-title-text',
        count: 1,
        textIncludes: ['Worker paralelo na mesma worktree'],
        textNotIncludes: ['Item 177']
      },
      {
        id: 'retorno-item-badge-present',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui168_same_wt_running"] .thread-item-link',
        count: 1,
        textIncludes: ['Item #177']
      },
    ]
  }
}
