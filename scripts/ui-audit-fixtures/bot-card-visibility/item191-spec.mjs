export function buildBotCardVisibilityItem191Checks() {
  return [
    {
      id: 'item191-multi-handoff-two-bars',
      scopeBot: 'bot-vis-multi-target',
      selector: '.bot-chat-parent-handoff',
      count: 2,
      textIncludes: ['Handoff simultâneo A', 'Handoff simultâneo B'],
      attrs: { 'data-chat-kind': 'handoff' }
    },
    {
      id: 'item191-multi-handoff-two-toggles',
      scopeBot: 'bot-vis-multi-target',
      selector: '[data-toggle-chat-parent]',
      count: 2,
      textIncludes: ['▾'],
      attrs: { 'aria-expanded': 'true' }
    },
    {
      id: 'item191-multi-handoff-toggle-a',
      scopeBot: 'bot-vis-multi-target',
      selector: '[data-toggle-chat-parent="bot-vis-multi-target:chat-101"]',
      count: 1,
      textIncludes: ['▾'],
      attrs: { 'aria-expanded': 'true' }
    },
    {
      id: 'item191-multi-handoff-toggle-b',
      scopeBot: 'bot-vis-multi-target',
      selector: '[data-toggle-chat-parent="bot-vis-multi-target:chat-102"]',
      count: 1,
      textIncludes: ['▾'],
      attrs: { 'aria-expanded': 'true' }
    },
    {
      id: 'item191-multi-handoff-two-trees',
      scopeBot: 'bot-vis-multi-target',
      selector: '.bot-chat-children[data-chat-kind="handoff"]',
      count: 2
    },
    {
      id: 'item191-multi-handoff-two-active-children',
      scopeBot: 'bot-vis-multi-target',
      selector: '.bot-chat-children[data-chat-kind="handoff"] .bot-chat-child[data-chat-child]',
      count: 2,
      textIncludes: ['Trabalho 101', 'Trabalho 102']
    },
    {
      id: 'item191-multi-handoff-no-done-toggle',
      scopeBot: 'bot-vis-multi-target',
      selector: '.bot-chat-done-toggle',
      maxCount: 0
    },
    {
      id: 'item191-multi-handoff-no-orphan-workers',
      scopeBot: 'bot-vis-multi-target',
      selector: '.bot-worker-lines',
      maxCount: 0
    },
    {
      id: 'item191-multi-handoff-workers-pills',
      scopeBot: 'bot-vis-multi-target',
      selector: '.bot-chat-parent-workers',
      count: 2,
      textIncludes: ['⚡ 1w'],
      attrs: { 'data-chat-parent-workers': '1' }
    },
    {
      id: 'item191-multi-handoff-elapsed',
      scopeBot: 'bot-vis-multi-target',
      selector: '.bot-chat-parent-elapsed',
      count: 2,
      textIncludes: ['⏱']
    },
    {
      id: 'item191-multi-handoff-items-badge',
      scopeBot: 'bot-vis-multi-target',
      selector: '.pa-items-tag',
      count: 1,
      textIncludes: ['2 itens'],
      attrIncludes: { title: '2 itens abertos' }
    },
    {
      id: 'item191-clean-tree-done-toggle-compact',
      scopeBot: 'bot-vis-clean-tree',
      selector: '.bot-chat-children[data-chat-kind="handoff"] .bot-chat-done-toggle',
      count: 1,
      textIncludes: ['1 onda concluída', 'Worker #', '5%', 'Ver'],
      textNotIncludes: ['Montar trilha da árvore limpa'],
      attrs: {
        'aria-expanded': 'false',
        'data-toggle-handoff-done': 'bot-vis-clean-tree:a1600007-0000-4000-8000-000000000001'
      }
    },
    {
      id: 'item191-clean-tree-done-child-hidden',
      scopeBot: 'bot-vis-clean-tree',
      selector: '.bot-chat-children [data-thread-key="ctx_ui173_tree_healthy"]',
      maxCount: 0
    },
    {
      id: 'item191-retorno-done-toggle-compact',
      scopeBot: 'bot-vis-retorno',
      selector: '.bot-chat-children[data-chat-kind="handoff"] .bot-chat-done-toggle',
      count: 1,
      textIncludes: ['1 onda concluída', 'Worker #', 'Ver'],
      textNotIncludes: ['Finalizar retorno do handoff 177'],
      attrs: {
        'aria-expanded': 'false',
        'data-toggle-handoff-done': 'bot-vis-retorno:a1770001-0000-4000-8000-000000000002'
      }
    },
    {
      id: 'item191-retorno-done-child-hidden',
      scopeBot: 'bot-vis-retorno',
      selector: '.bot-chat-children [data-thread-key="ctx_ui177_done"]',
      maxCount: 0
    },
    {
      id: 'item191-deleg-two-pill',
      scopeBot: 'bot-vis-deleg-two',
      selector: '.bot-name-line .bot-delegation-toggle, .bot-compact-row .bot-delegation-toggle',
      count: 1,
      textIncludes: ['↗', 'Vis-Executor-Dois', '2 deleg.', '⚡ 2w'],
      textNotIncludes: ['Em execução via', 'Running via'],
      attrs: { 'aria-expanded': 'true' }
    },
    {
      id: 'item191-deleg-two-count',
      scopeBot: 'bot-vis-deleg-two',
      selector: '.bot-delegation-count',
      count: 1,
      textIncludes: ['2 deleg.'],
      attrs: { 'data-bot-delegation-count': '2' }
    },
    {
      id: 'item191-deleg-two-entries',
      scopeBot: 'bot-vis-deleg-two',
      selector: '.bot-delegation-dropdown .bot-delegation-entry',
      count: 2,
      textIncludes: ['Item #181', 'Delegação ativa A', 'Item #182', 'Delegação ativa B']
    },
    {
      id: 'item191-tool-pill-empty-input',
      scopeBot: 'bot-vis-tool-empty',
      selector: '.thread[data-thread-key="ctx_ui191_tool_empty"] .thread-tool-line .tool-pill',
      count: 1,
      textIncludes: ['Editando'],
      textNotIncludes: ['{}', '· {}', 'Editando ·', '[]', 'null', 'undefined'],
      attrs: { title: 'edit_file' }
    },
    {
      id: 'item191-tool-pill-empty-input-line',
      scopeBot: 'bot-vis-tool-empty',
      selector: '.thread[data-thread-key="ctx_ui191_tool_empty"] .thread-tool-line',
      count: 1,
      textNotIncludes: ['{}', '· {}', 'Editando ·']
    }
  ]
}

export function buildBotCardVisibilityItem191Phases() {
  return [
    {
      id: 'item191-expand-done-waves',
      clicks: [
        '[data-toggle-handoff-done="bot-vis-clean-tree:a1600007-0000-4000-8000-000000000001"]',
        '[data-toggle-handoff-done="bot-vis-retorno:a1770001-0000-4000-8000-000000000002"]'
      ],
      waitFor: '.bot-chat-done-toggle.is-expanded',
      checks: [
        {
          id: 'item191-done-waves-expanded-toggles',
          selector: '.bot-chat-done-toggle.is-expanded',
          count: 2,
          textIncludes: ['▾ Ocultar onda concluída', 'Recolher'],
          attrs: { 'aria-expanded': 'true' }
        },
        {
          id: 'item191-clean-tree-done-wave-child-visible',
          scopeBot: 'bot-vis-clean-tree',
          selector: '.bot-chat-children[data-chat-kind="handoff"] .bot-chat-child.is-done-wave[data-chat-child="ctx_ui173_tree_healthy"]',
          count: 1,
          textIncludes: ['Montar trilha da árvore limpa'],
          attrs: { 'data-tree-tone': 'healthy' }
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
          id: 'item191-clean-tree-both-children-expanded',
          scopeBot: 'bot-vis-clean-tree',
          selector: '.bot-chat-children[data-chat-kind="handoff"] .bot-chat-child[data-chat-child]',
          count: 2,
          textIncludes: ['Validar evidência da árvore limpa', 'Montar trilha da árvore limpa']
        },
        {
          id: 'item191-clean-tree-expanded-last-toggle',
          scopeBot: 'bot-vis-clean-tree',
          selector: '.bot-chat-children[data-chat-kind="handoff"] > .bot-chat-child.is-last',
          count: 1,
          attrs: { 'data-dom-key': 'chat-done-toggle:bot-vis-clean-tree:a1600007-0000-4000-8000-000000000001' },
          textIncludes: ['Ocultar onda concluída', 'Recolher']
        },
        {
          id: 'item191-retorno-done-wave-child-visible',
          scopeBot: 'bot-vis-retorno',
          selector: '.bot-chat-children[data-chat-kind="handoff"] .bot-chat-child.is-done-wave[data-chat-child="ctx_ui177_done"]',
          count: 1,
          textIncludes: ['Finalizar retorno do handoff 177', 'Concluído']
        },
        {
          id: 'item191-retorno-both-children-expanded',
          scopeBot: 'bot-vis-retorno',
          selector: '.bot-chat-children[data-chat-kind="handoff"] .bot-chat-child[data-chat-child]',
          count: 2,
          textIncludes: ['Worker paralelo na mesma worktree', 'Finalizar retorno do handoff 177']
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
          id: 'retorno-worker-no-active-class',
          scopeBot: 'bot-vis-retorno',
          selector: '.bot-chat-child[data-chat-child="ctx_ui177_done"] .thread.st-worker-active',
          maxCount: 0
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
        }
      ]
    },
    {
      id: 'item191-collapse-handoff-accordion',
      clicks: ['[data-toggle-chat-parent="bot-vis-multi-target:chat-101"]'],
      waitFor: '.bot-chat-node[data-chat-collapsed="1"]',
      checks: [
        {
          id: 'item191-accordion-collapsed-node',
          scopeBot: 'bot-vis-multi-target',
          selector: '.bot-chat-node[data-chat-collapsed="1"]',
          count: 1,
          attrs: {
            'data-chat-node': 'recent:bot-vis-multi-target',
            'data-chat-kind': 'handoff'
          }
        },
        {
          id: 'item191-accordion-collapsed-toggle',
          scopeBot: 'bot-vis-multi-target',
          selector: '[data-toggle-chat-parent="bot-vis-multi-target:chat-101"]',
          count: 1,
          attrs: { 'aria-expanded': 'false' },
          textIncludes: ['▸']
        },
        {
          id: 'item191-accordion-collapsed-bar-keeps-pills',
          scopeBot: 'bot-vis-multi-target',
          selector: '.bot-chat-node[data-chat-collapsed="1"] .bot-chat-parent.is-collapsed',
          count: 1,
          textIncludes: ['Handoff simultâneo A', '⚡ 1w', 'ctx 20% · 4r', '⏱']
        },
        {
          id: 'item191-accordion-collapsed-workers',
          scopeBot: 'bot-vis-multi-target',
          selector: '.bot-chat-node[data-chat-collapsed="1"] .bot-chat-parent-workers',
          count: 1,
          textIncludes: ['⚡ 1w'],
          attrs: { 'data-chat-parent-workers': '1' }
        },
        {
          id: 'item191-accordion-collapsed-meta',
          scopeBot: 'bot-vis-multi-target',
          selector: '.bot-chat-node[data-chat-collapsed="1"] .bot-secondary-chat-meta',
          count: 1,
          textIncludes: ['ctx 20% · 4r']
        },
        {
          id: 'item191-accordion-collapsed-elapsed',
          scopeBot: 'bot-vis-multi-target',
          selector: '.bot-chat-node[data-chat-collapsed="1"] .bot-chat-parent-elapsed',
          count: 1,
          textIncludes: ['⏱'],
          attrs: { 'data-chat-parent-elapsed': '1' }
        },
        {
          id: 'item191-accordion-collapsed-children-hidden',
          scopeBot: 'bot-vis-multi-target',
          selector: '.bot-chat-node[data-chat-collapsed="1"] .bot-chat-children',
          maxCount: 0
        },
        {
          id: 'item191-accordion-other-handoff-stays-expanded',
          scopeBot: 'bot-vis-multi-target',
          selector: '.bot-chat-node[data-chat-node="recent:bot-vis-multi-target:chat-102"] .bot-chat-children[data-chat-kind="handoff"] .bot-chat-child[data-chat-child="ctx_ui162_multi_102"]',
          count: 1,
          textIncludes: ['Trabalho 102']
        },
        {
          id: 'item191-accordion-two-bars-after-collapse',
          scopeBot: 'bot-vis-multi-target',
          selector: '.bot-chat-parent-handoff',
          count: 2
        },
        {
          id: 'item191-accordion-badge-kept',
          scopeBot: 'bot-vis-multi-target',
          selector: '.pa-items-tag',
          count: 1,
          textIncludes: ['2 itens']
        },
        {
          id: 'item191-deleg-two-entry-divider',
          scopeBot: 'bot-vis-deleg-two',
          selector: '.bot-delegation-dropdown .bot-delegation-entry + .bot-delegation-entry',
          count: 1,
          textIncludes: ['Item #182']
        }
      ]
    }
  ]
}
