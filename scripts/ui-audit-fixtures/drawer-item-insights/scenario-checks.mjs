export function buildDrawerItemInsightsChecks() {
  return [
      {
        id: 'drawer-open',
        selector: '.drawer:not([hidden])',
        count: 1
      },
      {
        id: 'drawer-title',
        selector: '.drawer .drawer-title',
        count: 1,
        textIncludes: ['Drawer com insights de workers, triagem, skills e tempo']
      },
      {
        id: 'drawer-stage-stepper',
        selector: '.drawer .drawer-stage-stepper',
        count: 1,
        attrs: {
          'data-drawer-progress': '3/4',
          'data-drawer-active-step': '3',
          'data-flow-stage': 'auditor'
        },
        attrIncludes: { 'aria-label': '3·Revisão (3/4)' },
        textIncludes: ['1·Aberto', '2·Execução', '3·Revisão', '4·Concluído']
      },
      {
        id: 'drawer-meta-grid',
        selector: '.drawer .drawer-meta-grid .drawer-meta-cell',
        count: 4
      },
      {
        id: 'drawer-participants-cell',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:flow:Bots participantes"]',
        count: 1,
        textIncludes: ['Bots participantes', 'Team lead', '→', 'Orca-Dev', 'Validador-Entregas']
      },
      {
        id: 'drawer-participants-chain',
        selector: '.drawer .drawer-participants[data-participant-count="3"]',
        count: 1
      },
      {
        id: 'drawer-participants-step-wrappers',
        selector:
          '.drawer .drawer-participants[data-participant-count="3"] > .drawer-participant-step',
        count: 3
      },
      {
        id: 'drawer-participants-arrows',
        selector:
          '.drawer .drawer-participants[data-participant-count="3"] > .drawer-participant-step > .drawer-participant-arrow',
        count: 2,
        textIncludes: ['→']
      },
      {
        id: 'drawer-participants-no-trailing-arrow',
        selector:
          '.drawer .drawer-participants .drawer-participant-step:last-child > .drawer-participant-arrow',
        maxCount: 0
      },
      {
        id: 'drawer-participants-first-step-no-arrow',
        selector:
          '.drawer .drawer-participants .drawer-participant-step > .drawer-participant-arrow:first-child',
        maxCount: 0
      },
      {
        id: 'drawer-participants-arrow-coupled-chip',
        selector:
          '.drawer .drawer-participants .drawer-participant-step > .drawer-participant + .drawer-participant-arrow',
        count: 2
      },
      {
        id: 'drawer-flow-avatars',
        selector: '.drawer .drawer-participants .avatar img',
        count: 3,
        attrIncludes: { src: 'assets/bot-mascots/' }
      },
      {
        id: 'drawer-tokens-cache-hit',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .item-cache-hit',
        count: 1,
        textIncludes: ['cache hit ~96,8% · 17,9M lidos']
      },
      {
        id: 'drawer-tokens-cache-read-not-duplicated',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"]',
        count: 1,
        textNotIncludes: ['cache lido']
      },
      {
        id: 'drawer-tokens-cost-mixed',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .drawer-cost[data-cost-status="mixed"]',
        count: 1,
        attrs: {
          'data-cost-coverage-pct': '62',
          'data-shared-home-excluded': '1'
        },
        textIncludes: ['OpenCode $0,62 real', 'Antigravity sem tarifa'],
        textNotIncludes: ['~$0,00', '$0,00', 'estimado', '~$0,62']
      },
      {
        id: 'drawer-tokens-cost-provider-opencode',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .drawer-cost-provider',
        count: 1,
        textIncludes: ['OpenCode', '$0,62 real'],
        textNotIncludes: ['est.', '~', 'estimado']
      },
      {
        id: 'drawer-tokens-cost-coverage-visible',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .item-cost-coverage[data-cost-coverage-label="62"]',
        count: 1,
        textIncludes: ['62% tarifado', '38% sem tarifa']
      },
      {
        id: 'drawer-tokens-cost-provider-unpriced',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .drawer-cost-unpriced',
        count: 1,
        textIncludes: ['Antigravity sem tarifa']
      },
      {
        id: 'drawer-tokens-cost-tooltip-coverage',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .drawer-cost',
        count: 1,
        attrIncludes: { title: 'Custo cobre 62% dos tokens' }
      },
      {
        id: 'drawer-tokens-cost-tooltip-real',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .drawer-cost',
        count: 1,
        attrIncludes: { title: 'Custo real reportado (OpenCode): US$ 0,62' }
      },
      {
        id: 'drawer-tokens-cost-tooltip-unpriced',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .drawer-cost',
        count: 1,
        attrIncludes: { title: 'Sem tarifa oficial (Antigravity): gemini-4-neon' }
      },
      {
        id: 'drawer-tokens-cost-tooltip-antigravity-fields',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .drawer-cost',
        count: 1,
        attrIncludes: { title: 'Antigravity não reporta thinking/cache_write no transcript' }
      },
      {
        id: 'drawer-tokens-cost-tooltip-home-excluded',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .drawer-cost',
        count: 1,
        attrIncludes: { title: 'A sessão Home compartilhada foi excluída da soma deste item' }
      },
      {
        id: 'drawer-tokens-reasoning-note',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .item-reasoning-note',
        count: 1,
        textIncludes: ['raciocínio 42,0k']
      },
      {
        id: 'drawer-tokens-home-excluded-note',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .item-home-excluded[data-shared-home-excluded="1"]',
        count: 1,
        textIncludes: ['Home excluída']
      },
      {
        id: 'drawer-tokens-segments-input-output',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .exec-token-seg',
        count: 2,
        textIncludes: ['↑ 590,0k', '↓ 12,0k']
      },
      {
        id: 'drawer-tokens-reasoning-not-in-output',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .exec-tokens',
        count: 1,
        textNotIncludes: ['↓ 54,0k', '↓ 42,0k']
      },
      {
        id: 'drawer-task-checklist',
        selector: '.drawer .task-checklist-card',
        count: 1,
        textIncludes: ['Tarefas', '1/2', 'Fechar UI Audit 420/560/920px']
      },
      {
        id: 'drawer-task-progress',
        selector: '.drawer .task-checklist-progress[role="progressbar"]',
        count: 1,
        attrs: {
          'aria-valuenow': '1',
          'aria-valuemax': '2',
          'aria-valuetext': '1/2'
        }
      },
      {
        id: 'drawer-task-progress-fill',
        selector: '.drawer .task-checklist-progress-fill',
        count: 1,
        attrIncludes: { style: 'width:50%' }
      },
      {
        id: 'drawer-next-banner',
        selector: '.drawer .drawer-next-banner[data-dom-key="drawer-next"]',
        count: 1,
        attrs: { 'data-next-tone': 'handoff' },
        textIncludes: ['Próximo passo', 'Validar Drawer em 420/560/920px no harness', 'ao vivo']
      },
      {
        id: 'drawer-done-expanded',
        selector: '.drawer [data-dom-key="drawer-done"]',
        count: 1,
        attrs: { 'data-drawer-done-state': 'expanded', 'data-open': 'true' },
        textIncludes: [
          'Pronto quando (3 critérios)',
          'Entrega do Drawer (Onda 2):',
          'Drawer validado em 420/560/920px',
          'Sem overflow ou colisão geométrica'
        ],
        textNotIncludes: ['Próximo passo', '(1)', '(2)', '(3)', '4 critérios']
      },
      {
        id: 'drawer-done-intro-unbadged',
        selector: '.drawer [data-dom-key="drawer-done"] .done-intro[data-done-intro="1"]',
        count: 1,
        textIncludes: ['Entrega do Drawer (Onda 2):'],
        textNotIncludes: ['(1)', '(2)', '(3)']
      },
      {
        id: 'drawer-done-intro-no-num',
        selector: '.drawer [data-dom-key="drawer-done"] .done-intro .done-num',
        maxCount: 0
      },
      {
        id: 'drawer-done-title-criteria-count',
        selector: '.drawer [data-dom-key="drawer-done"] .drawer-done-title',
        count: 1,
        textIncludes: ['Pronto quando (3 critérios)'],
        textNotIncludes: ['4 critérios']
      },
      {
        id: 'drawer-done-preview-hidden-expanded',
        selector: '.drawer [data-dom-key="drawer-done"] .drawer-done-preview',
        maxCount: 0
      },
      {
        id: 'drawer-done-criteria-numbered',
        selector: '.drawer [data-dom-key="drawer-done"] .done-num',
        count: 3
      },
      {
        id: 'drawer-telemetry-badge-live',
        selector: '.drawer .drawer-telemetry-badge[data-telemetry-badge="live"]',
        count: 2,
        textIncludes: ['ao vivo']
      },
      {
        id: 'drawer-no-false-partial',
        selector: '.drawer .drawer-meta .usage-partial, .drawer .drawer-meta [data-telemetry-badge="partial"]',
        maxCount: 0
      },
      {
        id: 'drawer-exec-block',
        selector: '.drawer [data-dom-key="exec-block:143"]',
        count: 1,
        textIncludes: ['Execuções', 'Grafo', 'Lista', 'Inspetor']
      },
      {
        id: 'drawer-exec-no-workers-block',
        selector: '.drawer [data-dom-key="drawer-insights-workers"]',
        maxCount: 0
      },
      {
        id: 'drawer-exec-no-insights-worker-row',
        selector: '.drawer .insights-worker-row',
        maxCount: 0
      },
      {
        id: 'drawer-exec-graph',
        selector: '.drawer [data-exec-graph]',
        count: 1,
        attrs: {
          'data-exec-graph-selected': 'worker:ctx_ui143_orca_insights_w3',
          'data-exec-graph-count': '8',
          'data-exec-graph-view': 'chain-gantt'
        }
      },
      {
        id: 'drawer-exec-graph-chain',
        selector: '.drawer [data-exec-graph] [data-exec-graph-chain="1"]',
        count: 1,
        attrs: { role: 'group' },
        textIncludes: ['Team lead', 'Orca-Dev', 'Validador-Entregas']
      },
      {
        id: 'drawer-exec-graph-chain-chips',
        selector: '.drawer [data-exec-graph-chain-chip="1"]',
        count: 3
      },
      {
        id: 'drawer-exec-graph-gantt',
        selector: '.drawer [data-exec-graph] [data-exec-gantt="1"]',
        count: 1,
        attrs: {
          'data-exec-gantt-rows': '6',
          'data-exec-gantt-pause': '0',
          'data-exec-gantt-window': '14:10 → 15:00 BRT'
        },
        textIncludes: ['BRT', 'W1 · Onda 1A', 'W2 · Frente B', 'W3 · Onda 2', 'W4 · Micro-fix'],
        textNotIncludes: ['4..']
      },
      {
        id: 'drawer-exec-graph-gantt-axis',
        selector: '.drawer [data-exec-gantt-axis="1"] .exec-graph-gantt-tick',
        count: 5,
        textIncludes: ['14:10', '14:35', '15:00']
      },
      {
        id: 'drawer-exec-graph-gantt-rows',
        selector: '.drawer [data-exec-gantt-row]',
        count: 6
      },
      {
        id: 'drawer-gantt-no-legacy-tooltip',
        selector:
          '.drawer .exec-gantt-tooltip, .drawer [data-exec-gantt-tooltip], .drawer [data-exec-gantt-tooltip-template]',
        maxCount: 0
      },
      {
        id: 'drawer-inspector-hint-open',
        selector: '.drawer [data-exec-inspector-hint="1"]',
        count: 1,
        attrs: { 'data-inspector-open': 'true' },
        textIncludes: ['Inspetor aberto — clique no nó novamente ou em × Fechar']
      },
      {
        id: 'drawer-gantt-labels-short',
        selector: '.drawer .exec-graph-gantt .exec-graph-gantt-label',
        count: 6,
        textIncludes: ['W1 · Onda 1A', 'W2 · Frente B', 'W3 · Onda 2', 'W4 · Micro-fix'],
        textNotIncludes: ['4..']
      },
      {
        id: 'drawer-gantt-narrow-bars-no-text',
        selector:
          '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w4"] .exec-graph-gantt-bar-text, .drawer [data-exec-gantt-row="validator:sess-ui143-val-r1"] .exec-graph-gantt-bar-text, .drawer [data-exec-gantt-row="validator:sess-ui143-val-r2"] .exec-graph-gantt-bar-text',
        maxCount: 0
      },
      {
        id: 'drawer-gantt-wide-bar-text',
        selector:
          '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w1"] .exec-graph-gantt-bar-text',
        count: 1,
        textIncludes: ['ctx 13%']
      },
      {
        id: 'drawer-gantt-ctx-bar-text-w2',
        selector:
          '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w2"] .exec-graph-gantt-bar-text',
        count: 1,
        textIncludes: ['ctx 34%']
      },
      {
        id: 'drawer-gantt-no-native-title',
        selector: '.drawer .exec-graph-gantt [title], .drawer .exec-graph-gantt[title]',
        maxCount: 0
      },
      {
        id: 'drawer-exec-graph-phases-outside-window',
        selector: '.drawer [data-exec-graph-phase]',
        maxCount: 0
      },
      {
        id: 'drawer-exec-graph-nodes',
        selector: '.drawer [data-exec-graph-node]',
        count: 9
      },
      {
        id: 'drawer-exec-graph-worker-nodes',
        selector: '.drawer [data-exec-graph-node^="worker:"]',
        count: 4
      },
      {
        id: 'drawer-exec-graph-worker-agent-icons',
        selector: '.drawer [data-exec-graph-node^="worker:"] .exec-graph-node-agent-icon',
        count: 4,
        attrIncludes: { src: '../assets/agent-icons/opencode.png' }
      },
      {
        id: 'drawer-exec-graph-worker-no-owner-avatar',
        selector:
          '.drawer [data-exec-graph-node^="worker:"] [src*="bot-mascots"], .drawer [data-exec-graph-node^="worker:"] [src^="data:image"]',
        maxCount: 0
      },
      {
        id: 'drawer-exec-graph-s5-root-avatar',
        selector: '.drawer .exec-graph-chain-chip[data-exec-graph-node="root"] .exec-graph-chain-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/D1.svg' }
      },
      {
        id: 'drawer-exec-graph-s5-handoff-avatar',
        selector:
          '.drawer .exec-graph-chain-chip[data-exec-graph-node="handoff:handoff-ui143"] .exec-graph-chain-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/B1.svg' }
      },
      {
        id: 'drawer-exec-graph-s5-validator-avatar',
        selector:
          '.drawer .exec-graph-chain-chip[data-exec-node-kind="validator"] .exec-graph-chain-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/E1.svg' }
      },
      {
        id: 'drawer-exec-graph-s5-no-data-uri',
        selector: '.drawer [data-exec-graph] img[src^="data:image"]',
        maxCount: 0
      },
      {
        id: 'drawer-exec-graph-validator-nodes',
        selector: '.drawer [data-exec-node-kind="validator"]',
        count: 3,
        textIncludes: ['Validador-Entregas']
      },
      {
        id: 'drawer-exec-graph-validator-row-r1',
        selector: '.drawer [data-exec-gantt-row="validator:sess-ui143-val-r1"]',
        count: 1,
        attrs: { 'data-exec-node-role': 'Validador (W1)', 'data-tone': 'purple' }
      },
      {
        id: 'drawer-exec-graph-validator-row-r2',
        selector: '.drawer [data-exec-gantt-row="validator:sess-ui143-val-r2"]',
        count: 1,
        attrs: { 'data-exec-node-role': 'Validador (W2)', 'data-tone': 'purple' }
      },
      {
        id: 'drawer-exec-graph-full-names',
        selector: '.drawer [data-exec-graph]',
        count: 1,
        textIncludes: [
          'Team lead',
          'Orca-Dev',
          'Validador-Entregas',
          'W1 · Onda 1A',
          'W2 · Frente B',
          'W3 · Onda 2',
          'W4 · Micro-fix'
        ],
        textNotIncludes: ['4..', 'Concluído · Concluído']
      },
      {
        id: 'drawer-exec-edge-r1-validator',
        selector:
          '.drawer [data-exec-graph-edge^="worker:ctx_ui143_orca_insights_w1->validator:sess-ui143-val-r1"]',
        count: 1,
        attrs: { 'data-edge-kind': 'validation' }
      },
      {
        id: 'drawer-exec-edge-validator-r2',
        selector:
          '.drawer [data-exec-graph-edge^="validator:sess-ui143-val-r1->worker:ctx_ui143_orca_insights_w4"]',
        count: 1
      },
      {
        id: 'drawer-exec-edge-r2-validator',
        selector:
          '.drawer [data-exec-graph-edge^="worker:ctx_ui143_orca_insights_w4->validator:sess-ui143-val-r2"]',
        count: 1,
        attrs: { 'data-edge-kind': 'validation' }
      },
      {
        id: 'drawer-exec-edge-no-worker-shortcut',
        selector:
          '.drawer [data-exec-graph-edge^="worker:ctx_ui143_orca_insights_w1->worker:ctx_ui143_orca_insights_w4"]',
        maxCount: 0
      },
      {
        id: 'drawer-exec-graph-real-chain-edges',
        selector: '.drawer [data-exec-graph-edge][data-edge-kind="validation"]',
        count: 2
      },
      {
        id: 'drawer-exec-graph-legend',
        selector: '.drawer .exec-graph-legend-item',
        count: 5,
        textIncludes: ['Bot principal', 'Handoff', 'Saudável', 'Alerta', 'Ocioso']
      },
      {
        id: 'drawer-exec-handoff-card',
        selector: '.drawer .exec-graph-chain-chip[data-exec-graph-node="handoff:handoff-ui143"]',
        count: 1,
        attrs: {
          'data-exec-node-kind': 'handoff',
          'data-exec-node-role': 'Coordenador',
          'data-tone': 'purple'
        },
        attrIncludes: {
          'aria-label': 'Orca-Dev · Handoff · Delegar UI Audit do Drawer',
          title: 'Coordenador · Handoff · 42% · 4 rodadas'
        },
        textIncludes: ['Orca-Dev']
      },
      {
        id: 'drawer-exec-handoff-gantt-row',
        selector: '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w1"]',
        count: 1,
        attrs: {
          'data-exec-node-kind': 'worker',
          'data-tone': 'amber',
          'data-ctx-measured': 'true'
        },
        attrIncludes: { class: 'tone-amber' },
        textIncludes: ['W1 · Onda 1A', '14m0s']
      },
      {
        id: 'drawer-gantt-row-w1-cache-miss-bar',
        selector:
          '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w1"] .exec-graph-gantt-bar.tone-amber.is-alert',
        count: 1
      },
      {
        id: 'drawer-gantt-row-w2-healthy-green',
        selector: '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w2"]',
        count: 1,
        attrs: { 'data-tone': 'green' },
        attrIncludes: { class: 'tone-green' }
      },
      {
        id: 'drawer-gantt-row-w2-green-bar-no-alert',
        selector:
          '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w2"] .exec-graph-gantt-bar.tone-green:not(.is-alert)',
        count: 1
      },
      {
        id: 'drawer-gantt-row-w3-running-green',
        selector: '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w3"]',
        count: 1,
        attrs: { 'data-tone': 'green' },
        attrIncludes: { class: 'tone-green' }
      },
      {
        id: 'drawer-gantt-row-w4-52pct-amber',
        selector: '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w4"]',
        count: 1,
        attrs: { 'data-tone': 'amber' },
        attrIncludes: { class: 'tone-amber' }
      },
      {
        id: 'drawer-gantt-row-w4-amber-bar-alert',
        selector:
          '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w4"] .exec-graph-gantt-bar.tone-amber.is-alert',
        count: 1
      },
      {
        id: 'drawer-exec-graph-root-node',
        selector: '.drawer [data-exec-graph-node="root"]',
        count: 1,
        attrs: { 'data-exec-node-kind': 'root', 'data-tone': 'blue' },
        textIncludes: ['Team lead']
      },
      {
        id: 'drawer-exec-graph-s5-participant-owner-avatar',
        selector: '.drawer .drawer-participant[data-participant-role="owner"] .avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/D1.svg' }
      },
      {
        id: 'drawer-exec-graph-s5-participant-executor-avatar',
        selector: '.drawer .drawer-participant[data-participant-role="executor"] .avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/B1.svg' }
      },
      {
        id: 'drawer-exec-graph-s5-participant-validator-avatar',
        selector: '.drawer .drawer-participant[data-participant-role="validator"] .avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/E1.svg' }
      },
      {
        id: 'drawer-meta-time-effective',
        selector: '.drawer .drawer-meta-time',
        count: 1,
        textIncludes: ['Tempo em execução', '1h34m', 'desde', '+ 17h08m em fila'],
        textNotIncludes: ['6h16m']
      },
      {
        id: 'drawer-meta-time-queue',
        selector: '.drawer .drawer-time-queue[data-time-queue="1"]',
        count: 1,
        textIncludes: ['+ 17h08m em fila', 'criado']
      },
      {
        id: 'drawer-exec-inspector',
        selector: '.drawer [data-exec-inspector]',
        count: 1,
        attrs: {
          'data-exec-inspector-node': 'worker:ctx_ui143_orca_insights_w3',
          'data-exec-inspector-kind': 'worker'
        },
        textIncludes: [
          'Inspetor',
          'Worker #3 · Estágio 3 · UI Audit Harness',
          '● Executando',
          'em andamento',
          'rodada',
          'cache hit',
          'mediana',
          'pico'
        ]
      },
      {
        id: 'drawer-exec-worker-dedupe-w1',
        selector: '.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w1"]',
        count: 1
      },
      {
        id: 'drawer-exec-worker-dedupe-w2',
        selector: '.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w2"]',
        count: 1
      },
      {
        id: 'drawer-exec-worker-dedupe-w3',
        selector: '.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w3"]',
        count: 1
      },
      {
        id: 'drawer-exec-worker-dedupe-w4',
        selector: '.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w4"]',
        count: 1
      },
      {
        id: 'drawer-exec-worker-no-duplicate-peak',
        selector: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w3"] .insights-ctx-pill',
        maxCount: 0
      },
      {
        id: 'drawer-exec-worker-rounds-peak',
        selector: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w3"] .exec-rounds',
        count: 1,
        textIncludes: ['pico']
      },
      {
        id: 'drawer-exec-inspector-token-segments',
        selector:
          '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w3"] .exec-token-seg',
        count: 4,
        textIncludes: ['↑', '↻', '↓', 'rodadas']
      },
      {
        id: 'drawer-exec-inspector-token-separators',
        selector:
          '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w3"] .exec-token-sep',
        count: 3
      },
      {
        id: 'drawer-exec-worker-duration',
        selector: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w3"] .exec-time',
        count: 1,
        textIncludes: ['12m']
      },
      {
        id: 'drawer-exec-worker-no-duplicate-duration',
        selector: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w3"] .insights-duration',
        maxCount: 0
      },
      {
        id: 'drawer-exec-inspector-close',
        selector: '.drawer [data-close-exec-inspector="1"]',
        count: 1,
        textIncludes: ['× Fechar']
      },
      {
        id: 'drawer-insights-section',
        selector: '.drawer .insights-section[data-dom-key="drawer-insights"]',
        count: 1,
        attrs: { 'data-insights-audit-expanded': 'true' }
      },
      {
        id: 'drawer-insights-audit-head',
        selector: '.drawer [data-dom-key="drawer-insights"] .insights-audit-head',
        count: 1,
        textIncludes: [
          'Auditoria, Skills & Tempo',
          '4 estágios',
          '4 skills',
          '2 leituras longas',
          '1h34m corridos (45m em workers)'
        ],
        textNotIncludes: ['ativo em tools', 'tempo 1h34m']
      },
      {
        id: 'drawer-insights-audit-toggle',
        selector: '.drawer [data-toggle-drawer-audit="1"]',
        count: 1,
        attrs: { 'aria-expanded': 'true' },
        textIncludes: ['▾ Recolher']
      },
      {
        id: 'drawer-insights-audit-body',
        selector: '.drawer [data-dom-key="drawer-insights-body"]:not([hidden])',
        count: 1
      },
      {
        id: 'drawer-insights-kpi-cards',
        selector: '.drawer .insights-kpi-strip .insights-kpi-card',
        count: 3
      },
      {
        id: 'drawer-insights-triage-block',
        selector: '.drawer [data-dom-key="drawer-insights-triage"]',
        count: 1,
        textIncludes: ['Fatiamento', '2 ondas · 4 workers', 'Sem manifesto formal'],
        textNotIncludes: ['Sem Manifesto de Divisão registrado']
      },
      {
        id: 'drawer-insights-skills-kpi',
        selector: '.drawer [data-dom-key="drawer-insights-skills-kpi"]',
        count: 1,
        textIncludes: ['Skills', '2 / 3 lidas', '67% aderência · 3 leitores']
      },
      {
        id: 'drawer-insights-files-kpi',
        selector: '.drawer [data-dom-key="drawer-insights-files-kpi"]',
        count: 1,
        textIncludes: ['Leituras longas', '1 truncado', '2 leituras longas · Corte OpenCode: 50 KB']
      },
      {
        id: 'drawer-insights-files-kpi-warn',
        selector: '.drawer [data-dom-key="drawer-insights-files-kpi"] .insights-kpi-value.is-warn',
        count: 1,
        textIncludes: ['1 truncado']
      },
      {
        id: 'drawer-insights-skills-block',
        selector: '.drawer [data-dom-key="drawer-insights-skills"]',
        count: 1,
        textIncludes: [
          'Skills (Prescritas vs. Lidas)',
          '✓ clean-code',
          '✓ verify-changes',
          '○ design-review',
          '✓ extra-docs',
          'Não lida'
        ],
        textNotIncludes: ['grep', 'rg', 'Lida ✓', 'Não lida ○']
      },
      {
        id: 'drawer-insights-skill-names',
        selector: '.drawer .insights-skills-wrap .insights-skill-name',
        count: 4,
        textIncludes: ['clean-code', 'verify-changes', 'design-review', 'extra-docs'],
        textNotIncludes: ['grep', 'rg']
      },
      {
        id: 'drawer-insights-skill-chips',
        selector: '.drawer .insights-skill-chip',
        count: 4
      },
      {
        id: 'drawer-insights-skill-unread',
        selector: '.drawer .insights-skill-chip.is-unread',
        count: 1,
        attrs: { 'data-skill-status': 'unread' },
        textIncludes: ['○ design-review', 'Não lida']
      },
      {
        id: 'drawer-insights-reader-badge-worker',
        selector: '.drawer [data-dom-key="drawer-insights-skills"] .insights-reader-badge.is-worker',
        count: 3,
        textIncludes: ['W1', 'W2'],
        attrs: { 'data-audit-reader-kind': 'worker' }
      },
      {
        id: 'drawer-insights-reader-badge-handoff',
        selector: '.drawer [data-dom-key="drawer-insights-skills"] .insights-reader-badge.is-handoff',
        count: 2,
        textIncludes: ['Orca-Dev'],
        attrs: { 'data-audit-reader-kind': 'handoff' },
        attrIncludes: { 'data-audit-focus-node': 'bot-orca-dev' }
      },
      {
        id: 'drawer-insights-reader-badge-unread',
        selector: '.drawer [data-dom-key="drawer-insights-skills"] .insights-reader-badge.is-miss',
        count: 1,
        textIncludes: ['Não lida']
      },
      {
        id: 'drawer-insights-long-reads',
        selector: '.drawer [data-dom-key="drawer-insights-long-reads"] .insights-long-row',
        count: 2,
        textIncludes: [
          '36 KB',
          '51 KB',
          'OK',
          'Truncado',
          'relatorio-estagio1-insights.md',
          'manual-render-drawer-insights.md'
        ],
        textNotIncludes: ['> 50 KB (truncado)']
      },
      {
        id: 'drawer-insights-long-status-truncado',
        selector: '.drawer .insights-long-status.is-trunc',
        count: 1,
        textIncludes: ['Truncado']
      },
      {
        id: 'drawer-insights-long-status-ok',
        selector: '.drawer .insights-long-status.is-ok',
        count: 1,
        textIncludes: ['OK']
      },
      {
        id: 'drawer-insights-long-fill-over',
        selector: '.drawer .insights-long-fill.is-over',
        count: 1,
        attrIncludes: { style: 'width:100%' }
      },
      {
        id: 'drawer-insights-long-readers',
        selector: '.drawer .insights-long-row .insights-reader-badge',
        count: 3,
        textIncludes: ['W1', 'W2']
      },
      {
        id: 'drawer-insights-long-reads-dedupe',
        selector: '.drawer .insights-long-row .insights-long-path',
        count: 2,
        attrIncludes: { title: '×2' }
      },
      {
        id: 'drawer-insights-time-block',
        selector: '.drawer [data-dom-key="drawer-insights-time"]',
        count: 1,
        textIncludes: [
          'Distribuição de tempo',
          '100% sobre tempo efetivo',
          'Workers concluídos',
          'Em curso',
          'Coordenação',
          '33m parede (45m esforço) · 66,0%',
          '12m · 24,0%',
          '5m · 10,0%',
          'Aguardando:',
          'Validador',
          'CI',
          'Sobreposições resolvidas por união de intervalos'
        ],
        textNotIncludes: ['Pendentes:', '— sem dados', 'ativo em tools']
      },
      {
        id: 'drawer-insights-time-total-100',
        selector: '.drawer .insights-time-pills .insights-time-row',
        count: 3,
        textIncludes: ['66,0%', '24,0%', '10,0%']
      },
      {
        id: 'drawer-insights-time-workers-wall-effort',
        selector: '.drawer .insights-time-row[data-workers-wall-effort="1"]',
        count: 1,
        textIncludes: ['33m parede (45m esforço)']
      },
      {
        id: 'drawer-insights-long-reads-cutoff',
        selector: '.drawer [data-dom-key="drawer-insights-files-kpi"]',
        count: 1,
        textIncludes: ['Leituras longas', 'Corte OpenCode: 50 KB']
      },
      {
        id: 'drawer-insights-time-pending',
        selector: '.drawer .insights-pending-row',
        count: 1,
        textIncludes: ['Aguardando:', 'Validador', 'CI'],
        textNotIncludes: ['Pendentes:']
      },
      {
        id: 'drawer-insights-time-bar-segments',
        selector: '.drawer .insights-time-bar .insights-time-seg',
        count: 3
      },
      {
        id: 'drawer-insights-time-bar-in-progress',
        selector: '.drawer .insights-time-seg.is-inProgress',
        count: 1
      },
      {
        id: 'drawer-insights-time-bar-no-ci',
        selector: '.drawer .insights-time-seg.is-ci',
        maxCount: 0
      }
  ]
}
