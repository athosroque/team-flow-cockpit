export function buildDrawerItemInsightsPhases() {
  return [
      {
        id: 'drawer-list-validators',
        clicks: ['.drawer [data-exec-view="list"]'],
        waitFor: '.drawer .exec-list .exec-delegated-session[data-delegated-session="sess-ui143-val-r1"]',
        checks: [
          {
            id: 'drawer-list-validator-r1',
            selector: '.drawer .exec-list .exec-delegated-session[data-delegated-session="sess-ui143-val-r1"]',
            count: 1,
            textIncludes: ['Handoff', 'nível 2', 'msg-ui143-val-r1'],
            attrs: { 'data-delegated-msg': 'msg-ui143-val-r1' }
          },
          {
            id: 'drawer-list-validator-r2',
            selector: '.drawer .exec-list .exec-delegated-session[data-delegated-session="sess-ui143-val-r2"]',
            count: 1,
            textIncludes: ['nível 2', 'msg-ui143-val-r2']
          },
          {
            id: 'drawer-list-validator-no-worker-shortcut',
            selector: '.drawer .exec-list .exec-delegated-session[data-delegated-session="sess-ui143-val-r1"] [data-open-item]',
            maxCount: 0
          }
        ]
      },
      {
        id: 'drawer-list-back-to-graph',
        clicks: ['.drawer [data-exec-view="graph"]'],
        waitFor: '.drawer [data-exec-graph] [data-exec-gantt="1"]',
        checks: [
          {
            id: 'drawer-list-back-to-graph-count',
            selector: '.drawer [data-exec-graph]',
            count: 1,
            attrs: {
              'data-exec-graph-count': '8',
              'data-exec-graph-selected': '',
              'data-exec-graph-view': 'chain-gantt'
            }
          },
          {
            id: 'drawer-list-back-to-graph-closed-inspector',
            selector: '.drawer [data-exec-inspector]',
            maxCount: 0
          },
          {
            id: 'drawer-list-back-to-graph-hint-closed',
            selector: '.drawer [data-exec-inspector-hint="1"]',
            count: 1,
            attrs: { 'data-inspector-open': 'false' },
            textIncludes: ['Clique em um bot ou barra para abrir o Inspetor']
          }
        ]
      },
      {
        id: 'gantt-threshold-w1-cache-miss',
        clicks: ['.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w1"]'],
        waitFor: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w1"]',
        checks: [
          {
            id: 'inspector-w1-cache-miss-amber-badge',
            selector:
              '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w1"] .rr-badge',
            count: 1,
            attrIncludes: { class: 'ctx-tone-amber' },
            textIncludes: ['alerta'],
            textNotIncludes: ['ok']
          },
          {
            id: 'inspector-w1-no-false-300k',
            selector: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w1"]',
            count: 1,
            textNotIncludes: ['> 300k']
          }
        ]
      },
      {
        id: 'gantt-threshold-w2-healthy',
        clicks: ['.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w2"]'],
        waitFor: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w2"]',
        checks: [
          {
            id: 'inspector-w2-34pct-green-badge',
            selector:
              '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w2"] .rr-badge',
            count: 1,
            attrIncludes: { class: 'ctx-tone-green' },
            textIncludes: ['ok'],
            textNotIncludes: ['alerta']
          },
          {
            id: 'inspector-w2-no-false-300k-or-alert',
            selector: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w2"]',
            count: 1,
            textNotIncludes: ['> 300k', 'alerta']
          }
        ]
      },
      {
        id: 'gantt-threshold-w4-50pct',
        clicks: ['.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w4"]'],
        waitFor: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w4"]',
        checks: [
          {
            id: 'inspector-w4-52pct-amber-badge',
            selector:
              '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w4"] .rr-badge',
            count: 1,
            attrIncludes: { class: 'ctx-tone-amber' },
            textIncludes: ['alerta'],
            textNotIncludes: ['ok']
          }
        ]
      },
      {
        id: 'inspector-toggle-close-w4',
        clicks: ['.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w4"]'],
        checks: [
          {
            id: 'inspector-toggle-close-w4-closed',
            selector: '.drawer [data-exec-inspector]',
            maxCount: 0
          },
          {
            id: 'inspector-toggle-close-w4-hint',
            selector: '.drawer [data-exec-inspector-hint="1"]',
            count: 1,
            attrs: { 'data-inspector-open': 'false' },
            textIncludes: ['Clique em um bot ou barra para abrir o Inspetor']
          }
        ]
      },
      {
        id: 'inspector-reopen-w4',
        clicks: ['.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w4"]'],
        waitFor: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w4"]',
        checks: [
          {
            id: 'inspector-reopen-w4-hint',
            selector: '.drawer [data-exec-inspector-hint="1"]',
            count: 1,
            attrs: { 'data-inspector-open': 'true' }
          }
        ]
      },
      {
        id: 'inspector-close-button-w4',
        clicks: ['.drawer [data-close-exec-inspector="1"]'],
        checks: [
          {
            id: 'inspector-close-button-w4-closed',
            selector: '.drawer [data-exec-inspector]',
            maxCount: 0
          },
          {
            id: 'inspector-close-button-w4-selection',
            selector: '.drawer [data-exec-graph]',
            count: 1,
            attrs: { 'data-exec-graph-selected': '' }
          }
        ]
      },
      {
        id: 'audit-reader-focus-worker-w1',
        clicks: [
          '.drawer [data-dom-key="drawer-insights-skills"] [data-audit-focus-node="ctx_ui143_orca_insights_w1"]'
        ],
        waitFor: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w1"]',
        checks: [
          {
            id: 'audit-reader-focus-worker-w1-selected',
            selector: '.drawer [data-exec-graph]',
            count: 1,
            attrs: { 'data-exec-graph-selected': 'worker:ctx_ui143_orca_insights_w1' }
          },
          {
            id: 'audit-reader-focus-worker-w1-inspector',
            selector: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w1"]',
            count: 1,
            attrs: { 'data-exec-inspector-kind': 'worker' }
          }
        ]
      },
      {
        id: 'audit-reader-focus-handoff',
        clicks: [
          '.drawer [data-dom-key="drawer-insights-skills"] [data-audit-focus-node="bot-orca-dev"]'
        ],
        waitFor: '.drawer [data-exec-inspector-node="handoff:handoff-ui143"]',
        checks: [
          {
            id: 'audit-reader-focus-handoff-selected',
            selector: '.drawer [data-exec-graph]',
            count: 1,
            attrs: { 'data-exec-graph-selected': 'handoff:handoff-ui143' }
          },
          {
            id: 'audit-reader-focus-handoff-inspector',
            selector:
              '.drawer [data-exec-inspector-node="handoff:handoff-ui143"][data-exec-inspector-kind="handoff"]',
            count: 1
          }
        ]
      },
      {
        id: 'audit-reader-focus-long-read-w2',
        clicks: [
          '.drawer [data-dom-key="drawer-insights-long-reads"] [data-audit-focus-node="ctx_ui143_orca_insights_w2"]'
        ],
        waitFor: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w2"]',
        checks: [
          {
            id: 'audit-reader-focus-long-read-w2-selected',
            selector: '.drawer [data-exec-graph]',
            count: 1,
            attrs: { 'data-exec-graph-selected': 'worker:ctx_ui143_orca_insights_w2' }
          },
          {
            id: 'audit-reader-focus-long-read-w2-inspector',
            selector: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w2"]',
            count: 1
          }
        ]
      },
      {
        id: 'finalizados',
        clicks: ['[data-close-drawer="1"]', '[data-items-tab="completed"]'],
        waitFor: '.done-history-list .done-row',
        checks: [
          {
            id: 'finalizados-toolbar-12h',
            selector: '.history-window',
            count: 3,
            textIncludes: ['12h', '24h', '7d'],
            textNotIncludes: ['30d', 'Todos']
          },
          {
            id: 'finalizados-window-12h-active',
            selector: '.history-window[data-history-window="12h"]',
            count: 1,
            attrs: { 'aria-pressed': 'true' },
            textIncludes: ['12h']
          },
          {
            id: 'finalizados-no-30d',
            selector: '.history-window[data-history-window="30d"]',
            maxCount: 0
          },
          {
            id: 'finalizados-row-count-12h',
            selector: '.done-history-list .done-row',
            count: 1
          },
          {
            id: 'finalizados-done-row',
            selector: '.done-row[data-dom-key="done:bot-orca-insights#172"]',
            count: 1,
            textIncludes: [
              '#172',
              'Finalizados 12h com participantes',
              'Concluído',
              'PR #172 · Mergeado'
            ],
            textNotIncludes: ['checks: pendentes']
          },
          {
            id: 'finalizados-participants-stack',
            selector: '.done-participant-stack[data-done-participants="3"]',
            count: 1,
            attrIncludes: {
              title:
                'Bots participantes: Team lead (dono) · Orca-Dev (executor) · Validador-Entregas (validador)'
            }
          },
          {
            id: 'finalizados-participants-owner',
            selector: '.done-participant-avatar[data-participant-role="owner"]',
            count: 1,
            attrs: { 'data-participant-tone': 'blue' },
            attrIncludes: { title: 'Team lead (dono)' }
          },
          {
            id: 'finalizados-participants-executor',
            selector: '.done-participant-avatar[data-participant-role="executor"]',
            count: 1,
            attrs: { 'data-participant-tone': 'green' },
            attrIncludes: { title: 'Orca-Dev (executor)' }
          },
          {
            id: 'finalizados-participants-validator',
            selector: '.done-participant-avatar[data-participant-role="validator"]',
            count: 1,
            attrs: { 'data-participant-tone': 'purple' },
            attrIncludes: { title: 'Validador-Entregas (validador)' }
          },
          {
            id: 'finalizados-duration',
            selector: '.done-row-duration[data-done-duration="1"]',
            count: 1,
            textIncludes: ['1h30m']
          }
        ]
      },
      {
        id: 'done-drawer',
        clicks: ['[data-open-done-item="bot-orca-insights#172"]'],
        waitFor: '.drawer:not([hidden]) .drawer-stage-stepper[data-drawer-progress="4/4"]',
        checks: [
          {
            id: 'done-drawer-stepper-4-4',
            selector: '.drawer .drawer-stage-stepper',
            count: 1,
            attrs: {
              'data-drawer-progress': '4/4',
              'data-drawer-active-step': '4'
            },
            attrIncludes: { 'aria-label': '4·Concluído (4/4)' },
            textIncludes: ['1·Aberto', '2·Execução', '3·Revisão', '4·Concluído']
          },
          {
            id: 'done-drawer-stepper-steps',
            selector: '.drawer .drawer-stage-step',
            count: 4,
            attrs: { 'data-drawer-step-state': 'done' }
          },
          {
            id: 'done-drawer-stepper-no-pending',
            selector: '.drawer .drawer-stage-step.is-pending',
            maxCount: 0
          },
          {
            id: 'done-drawer-meta-grid',
            selector: '.drawer .drawer-meta-grid .drawer-meta-cell',
            count: 4
          },
          {
            id: 'done-drawer-pr-merged-ci',
            selector: '.drawer .drawer-meta-pr',
            count: 1,
            textIncludes: ['PR #172 · Mergeado', '✓ CI aprovado'],
            textNotIncludes: ['checks: pendentes', '… checks']
          },
          {
            id: 'done-drawer-pr-ci-pill',
            selector: '.drawer .drawer-meta-pr .ci-pill.is-passing',
            count: 1,
            attrs: { 'data-ci-health': 'passed', 'data-ci-normalized': '1' }
          },
          {
            id: 'done-drawer-resolved-pr-merged',
            selector: '.drawer .drawer-meta-pr',
            count: 1,
            textIncludes: ['PR #172 · Mergeado', '✓ CI aprovado'],
            textNotIncludes: ['PR pendente', 'checks: pendentes', '… checks', '~']
          },
          {
            id: 'done-drawer-no-pr-pending',
            selector: '.drawer:not([hidden])',
            count: 1,
            textNotIncludes: ['PR pendente']
          },
          {
            id: 'done-drawer-participants-cell',
            selector: '.drawer .drawer-meta-cell[data-dom-key="prop:flow:Bots participantes"]',
            count: 1,
            textIncludes: [
              'Bots participantes',
              'Team lead',
              '→',
              'Orca-Dev',
              'Validador-Entregas'
            ]
          },
          {
            id: 'done-drawer-participants-chain',
            selector: '.drawer .drawer-participants[data-participant-count="3"]',
            count: 1
          },
          {
            id: 'done-drawer-participants-step-wrappers',
            selector:
              '.drawer .drawer-participants[data-participant-count="3"] > .drawer-participant-step',
            count: 3
          },
          {
            id: 'done-drawer-participants-arrows',
            selector:
              '.drawer .drawer-participants[data-participant-count="3"] > .drawer-participant-step > .drawer-participant-arrow',
            count: 2,
            textIncludes: ['→']
          },
          {
            id: 'done-drawer-participants-no-trailing-arrow',
            selector:
              '.drawer .drawer-participants .drawer-participant-step:last-child > .drawer-participant-arrow',
            maxCount: 0
          },
          {
            id: 'done-drawer-participants-arrow-coupled-chip',
            selector:
              '.drawer .drawer-participants .drawer-participant-step > .drawer-participant + .drawer-participant-arrow',
            count: 2
          },
          {
            id: 'done-drawer-participants-avatars',
            selector: '.drawer .drawer-participants .avatar img',
            count: 3,
            attrIncludes: { src: 'assets/bot-mascots/' }
          },
          {
            id: 'done-drawer-participant-validator',
            selector: '.drawer .drawer-participant[data-participant-role="validator"]',
            count: 1,
            attrs: { 'data-participant-tone': 'purple' },
            attrIncludes: { title: 'Validador-Entregas (validador)' }
          },
          {
            id: 'done-drawer-task-groups-slot',
            selector: '.drawer [data-task-checklist-groups="1"] .drawer-task-group',
            count: 3,
            textIncludes: [
              'Orca-Dev',
              'W1',
              'Validador-Entregas',
              'Implementar resolvedPr e taskGroups',
              'Integrar dados de PR resolvido',
              'Revisar PR #172'
            ],
            textNotIncludes: ['Abrir entrega do Item 172']
          },
          {
            id: 'done-drawer-task-group-handoff',
            selector: '.drawer .drawer-task-group[data-task-group-kind="handoff"]',
            count: 1,
            attrIncludes: { 'data-task-group-actor': 'Orca-Dev' },
            textIncludes: ['Implementar resolvedPr e taskGroups']
          },
          {
            id: 'done-drawer-task-group-worker',
            selector: '.drawer .drawer-task-group[data-task-group-kind="worker"]',
            count: 1,
            attrIncludes: { 'data-task-group-actor': 'W1' },
            textIncludes: ['Integrar dados de PR resolvido', 'Conferir Gantt até fechamento']
          },
          {
            id: 'done-drawer-task-group-validator',
            selector: '.drawer .drawer-task-group[data-task-group-kind="validator"]',
            count: 1,
            attrIncludes: { 'data-task-group-actor': 'Validador-Entregas' },
            textIncludes: ['Revisar PR #172', 'Validar Rodapé Concluído']
          },
          {
            id: 'done-drawer-task-group-owner-hidden',
            selector: '.drawer [data-task-group-kind="owner"]',
            maxCount: 0
          },
          {
            id: 'done-drawer-task-group-badges',
            selector: '.drawer .drawer-task-group .task-checklist-badge',
            count: 3,
            textIncludes: ['Orca-Dev', 'W1', 'Validador-Entregas']
          },
          {
            id: 'done-drawer-time-brt',
            selector: '.drawer .drawer-meta-time',
            count: 1,
            textIncludes: ['1h30m', 'BRT'],
            textNotIncludes: ['UTC']
          },
          {
            id: 'done-drawer-exec-graph',
            selector: '.drawer [data-exec-graph]',
            count: 1,
            attrs: { 'data-exec-graph-count': '6', 'data-exec-graph-view': 'chain-gantt' }
          },
          {
            id: 'done-drawer-exec-graph-chain',
            selector: '.drawer [data-exec-graph] [data-exec-graph-chain="1"]',
            count: 1,
            textIncludes: ['Team lead', 'Orca-Dev', 'Validador-Entregas']
          },
          {
            id: 'done-drawer-exec-graph-gantt',
            selector: '.drawer [data-exec-graph] [data-exec-gantt="1"]',
            count: 1,
            attrs: { 'data-exec-gantt-rows': '4', 'data-exec-gantt-pause': '0' },
            attrIncludes: { 'data-exec-gantt-window': '14:40 BRT' },
            textIncludes: ['BRT', 'W1 · Onda 1A', 'W2 · Validador'],
            textNotIncludes: ['4..', 'Concluído · Concluído']
          },
          {
            id: 'done-drawer-gantt-no-legacy-tooltip',
            selector:
              '.drawer .exec-gantt-tooltip, .drawer [data-exec-gantt-tooltip], .drawer [data-exec-gantt-tooltip-template]',
            maxCount: 0
          },
          {
            id: 'done-drawer-inspector-hint-closed',
            selector: '.drawer [data-exec-inspector-hint="1"]',
            count: 1,
            attrs: { 'data-inspector-open': 'false' },
            textIncludes: ['Clique em um bot ou barra para abrir o Inspetor']
          },
          {
            id: 'done-drawer-inspector-closed',
            selector: '.drawer [data-exec-inspector]',
            maxCount: 0
          },
          {
            id: 'done-drawer-gantt-label-short',
            selector: '.drawer .exec-graph-gantt .exec-graph-gantt-label',
            count: 4,
            textIncludes: ['W1 · Onda 1A', 'W2 · Validador', 'Validador-Entregas'],
            textNotIncludes: ['4..', 'Validar R1', 'Validar R2']
          },
          {
            id: 'done-drawer-gantt-no-native-title',
            selector: '.drawer .exec-graph-gantt [title], .drawer .exec-graph-gantt[title]',
            maxCount: 0
          },
          {
            id: 'done-drawer-exec-graph-nodes',
            selector: '.drawer [data-exec-graph-node]',
            count: 7
          },
          {
            id: 'done-drawer-exec-graph-chain-chips',
            selector: '.drawer [data-exec-graph-chain-chip="1"]',
            count: 3
          },
          {
            id: 'done-drawer-exec-graph-gantt-rows',
            selector: '.drawer [data-exec-gantt-row]',
            count: 4
          },
          {
            id: 'done-drawer-exec-graph-validators',
            selector: '.drawer [data-exec-node-kind="validator"]',
            count: 3,
            textIncludes: ['Validador-Entregas']
          },
          {
            id: 'done-drawer-chain-validator-role',
            selector: '.drawer .exec-graph-chain-chip[data-exec-node-kind="validator"]',
            count: 1,
            attrs: { 'data-exec-node-role': 'Validador (W1)', 'data-tone': 'purple' }
          },
          {
            id: 'done-drawer-gantt-validator-r1',
            selector: '.drawer [data-exec-gantt-row="validator:sess-done-val-r1"]',
            count: 1,
            attrs: { 'data-exec-node-role': 'Validador (W1)', 'data-tone': 'purple' }
          },
          {
            id: 'done-drawer-gantt-validator-r2',
            selector: '.drawer [data-exec-gantt-row="validator:sess-done-val-r2"]',
            count: 1,
            attrs: { 'data-exec-node-role': 'Validador (W2)', 'data-tone': 'purple' }
          },
          {
            id: 'done-drawer-exec-graph-full-names',
            selector: '.drawer [data-exec-graph]',
            count: 1,
            textIncludes: [
              'Team lead',
              'Orca-Dev',
              'Validador-Entregas',
              'W1 · Onda 1A',
              'W2 · Validador'
            ],
            textNotIncludes: ['4..', 'Concluído · Concluído']
          },
          {
            id: 'done-drawer-exec-graph-delegated-ctx',
            selector: '.drawer .exec-graph-chain-chip[data-exec-graph-node="handoff:sess-done-dev"]',
            count: 1,
            attrs: {
              'data-exec-node-kind': 'handoff',
              'data-exec-node-role': 'Coordenador',
              'data-tone': 'purple'
            },
            attrIncludes: {
              'aria-label': 'Orca-Dev · Handoff · Delegar entrega do Item 172',
              title: 'Coordenador · Handoff · 42% · 4 rodadas'
            },
            textIncludes: ['Orca-Dev']
          },
          {
            id: 'done-drawer-exec-graph-s5-avatars',
            selector: '.drawer .exec-graph-chain-chip .exec-graph-chain-avatar img',
            count: 3,
            attrIncludes: { src: '../assets/bot-mascots/' }
          },
          {
            id: 'done-drawer-exec-graph-s5-owner-avatar',
            selector: '.drawer .exec-graph-chain-chip[data-exec-graph-node="root"] .exec-graph-chain-avatar img',
            count: 1,
            attrs: { src: '../assets/bot-mascots/D1.svg' }
          },
          {
            id: 'done-drawer-exec-graph-s5-no-data-uri',
            selector: '.drawer [data-exec-graph] img[src^="data:image"]',
            maxCount: 0
          },
          {
            id: 'done-drawer-no-next-step',
            selector: '.drawer .drawer-next-banner, .drawer [data-dom-key="drawer-next"]',
            maxCount: 0
          },
          {
            id: 'done-drawer-no-proximo-passo',
            selector: '.drawer:not([hidden])',
            count: 1,
            textNotIncludes: ['Próximo passo', 'Next step']
          },
          {
            id: 'done-drawer-footer-done',
            selector: '.drawer .drawer-footer',
            count: 1,
            textIncludes: ['Concluído', 'Copiar resumo'],
            textNotIncludes: ['Ativo', 'Copiar worker-show']
          },
          {
            id: 'done-drawer-footer-copy-summary',
            selector: '.drawer .drawer-footer .ghost-btn[data-copy-command]',
            count: 1,
            textIncludes: ['Copiar resumo'],
            attrIncludes: { title: 'Copiar orca orchestration worker-show --dispatch' }
          },
          {
            id: 'done-drawer-no-live-badge',
            selector:
              '.drawer [data-telemetry-badge="live"], .drawer .drawer-telemetry-badge.is-live, .drawer [data-drawer-live-chip], .drawer .exec-inspector-telemetry.is-live',
            maxCount: 0
          },
          {
            id: 'done-drawer-no-ao-vivo',
            selector: '.drawer:not([hidden])',
            count: 1,
            textNotIncludes: ['ao vivo']
          },
          {
            id: 'done-drawer-s5-owner-avatar',
            selector: '.drawer .drawer-participant[data-participant-role="owner"] .avatar img',
            count: 1,
            attrs: { src: '../assets/bot-mascots/D1.svg' }
          },
          {
            id: 'done-drawer-s5-executor-avatar',
            selector: '.drawer .drawer-participant[data-participant-role="executor"] .avatar img',
            count: 1,
            attrs: { src: '../assets/bot-mascots/B1.svg' }
          },
          {
            id: 'done-drawer-s5-validator-avatar',
            selector: '.drawer .drawer-participant[data-participant-role="validator"] .avatar img',
            count: 1,
            attrs: { src: '../assets/bot-mascots/E1.svg' }
          },
          {
            id: 'done-drawer-edge-r1-validator',
            selector:
              '.drawer [data-exec-graph-edge^="worker:ctx_ui172_done_w1->validator:sess-done-val-r1"]',
            count: 1,
            attrs: { 'data-edge-kind': 'validation' }
          },
          {
            id: 'done-drawer-edge-validator-r2',
            selector:
              '.drawer [data-exec-graph-edge^="validator:sess-done-val-r1->worker:ctx_ui172_done_w2"]',
            count: 1
          },
          {
            id: 'done-drawer-edge-r2-validator',
            selector:
              '.drawer [data-exec-graph-edge^="worker:ctx_ui172_done_w2->validator:sess-done-val-r2"]',
            count: 1,
            attrs: { 'data-edge-kind': 'validation' }
          },
          {
            id: 'done-drawer-edge-no-worker-shortcut',
            selector:
              '.drawer [data-exec-graph-edge^="worker:ctx_ui172_done_w1->worker:ctx_ui172_done_w2"]',
            maxCount: 0
          }
        ]
      },
      {
        id: 'done-drawer-insights',
        clicks: [],
        waitFor: '.drawer .insights-time',
        checks: [
          {
            id: 'done-insights-audit-head',
            selector: '.drawer .insights-audit-head',
            count: 1,
            textIncludes: [
              'Auditoria, Skills & Tempo',
              '1h30m corridos (50m em workers)'
            ],
            textNotIncludes: ['ativo em tools', 'tempo 1h30m']
          },
          {
            id: 'done-insights-audit-expanded',
            selector: '.drawer .insights-section[data-dom-key="drawer-insights"]',
            count: 1,
            attrs: { 'data-insights-audit-expanded': 'true' }
          },
          {
            id: 'done-insights-pending-no-ci',
            selector: '.drawer .insights-pending-row',
            count: 1,
            textIncludes: ['Aguardando:', 'Validador'],
            textNotIncludes: ['CI', 'Pendentes:']
          },
          {
            id: 'done-insights-time-no-ci',
            selector: '.drawer [data-dom-key="drawer-insights-time"]',
            count: 1,
            textIncludes: [
              'Distribuição de tempo',
              'Workers concluídos',
              'Coordenação',
              '55,6%',
              '44,4%'
            ],
            textNotIncludes: ['Pendentes:', 'Aguardando: Validador · CI', 'CI']
          },
          {
            id: 'done-insights-skills-no-false-positives',
            selector: '.drawer .insights-kpi-strip',
            count: 1,
            textIncludes: ['0 prescritas', '0 truncados'],
            textNotIncludes: ['grep']
          },
          {
            id: 'done-insights-no-empty-skills-long-reads',
            selector:
              '.drawer [data-dom-key="drawer-insights-skills"], .drawer [data-dom-key="drawer-insights-long-reads"]',
            maxCount: 0
          }
        ]
      },
      {
        id: 'done-validator-click',
        clicks: ['.drawer [data-exec-graph-node="validator:sess-done-val-r1"]'],
        waitFor: '.drawer [data-exec-inspector-node="validator:sess-done-val-r1"]',
        checks: [
          {
            id: 'done-drawer-validator-selected',
            selector: '.drawer [data-exec-graph]',
            count: 1,
            attrs: { 'data-exec-graph-selected': 'validator:sess-done-val-r1' }
          },
          {
            id: 'done-drawer-validator-inspector',
            selector:
              '.drawer [data-exec-inspector-node="validator:sess-done-val-r1"][data-exec-inspector-kind="validator"]',
            count: 1,
            textIncludes: [
              'Inspetor',
              'Validador (W1)',
              'Validador-Entregas',
              'Abrir chat ↗',
              'mediana',
              'pico'
            ]
          },
          {
            id: 'done-drawer-validator-open-chat',
            selector: '.drawer [data-exec-validator="validator:sess-done-val-r1"] [data-open-bot="bot-orca-validador"]',
            count: 1,
            attrIncludes: { 'data-chat-id': 'sess-done-val-r1' }
          },
          {
            id: 'done-drawer-validator-no-live',
            selector:
              '.drawer [data-telemetry-badge="live"], .drawer .drawer-telemetry-badge.is-live, .drawer .exec-inspector-telemetry.is-live',
            maxCount: 0
          },
          {
            id: 'done-drawer-validator-no-ao-vivo',
            selector: '.drawer:not([hidden])',
            count: 1,
            textNotIncludes: ['ao vivo']
          }
        ]
      }
  ]
}
