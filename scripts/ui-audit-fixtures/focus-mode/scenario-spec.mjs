import {
  FOCUS_MODE_STORAGE_KEY,
  FOCUS_PENDING_BOT_IDS,
  FOCUS_RESTING_BOT_IDS,
  FOCUS_RUNNING_BOT_ID
} from './fixture-data.mjs'

export const FOCUS_PENDING_ATLAS = 'bot-focus-atlas'
export const FOCUS_PENDING_BOREAL = 'bot-focus-boreal'
export const FOCUS_PENDING_CETUS = 'bot-focus-cetus'

export const FOCUS_PENDING_SUMMARIES = {
  [FOCUS_PENDING_ATLAS]: 'Revisar contrato do painel',
  [FOCUS_PENDING_BOREAL]: 'Ajustar geometria da linha compacta',
  [FOCUS_PENDING_CETUS]: 'Validar gaveta de repouso'
}

export const FOCUS_PENDING_NAMES = {
  [FOCUS_PENDING_ATLAS]: 'Atlas',
  [FOCUS_PENDING_BOREAL]: 'Boreal',
  [FOCUS_PENDING_CETUS]: 'Cetus'
}

export function focusSummaryText(withRunning) {
  const pending = `${FOCUS_PENDING_BOT_IDS.length} com pendência`
  const resting = `${FOCUS_RESTING_BOT_IDS.length} em repouso`
  return withRunning
    ? `1 rodando · ${pending} · ${resting}`
    : `${pending} · ${resting}`
}

export function focusRestDrawerText() {
  return `${FOCUS_RESTING_BOT_IDS.length} bots em repouso · Draco, Eridanus, Fornax e +3`
}

export function buildFocusModeInitialChecks(withRunning) {
  const pendingChecks = FOCUS_PENDING_BOT_IDS.flatMap((botId) => {
    const name = FOCUS_PENDING_NAMES[botId]
    const summary = FOCUS_PENDING_SUMMARIES[botId]
    return [
      {
        id: `focus-pending-card-${botId}`,
        scopeBot: botId,
        selector: '.bot-card',
        count: 1,
        attrs: {
          'data-focus-pending-row': botId,
          'data-focus-density': 'compact',
          'data-activity-tone': 'idle',
          'data-dom-key': `bot:${botId}`
        },
        textIncludes: [name, '1 item', summary],
        textNotIncludes: [
          'Home (ociosa)',
          'deepseek-v4.1-flash',
          'OpenCode Go',
          'worker ativo',
          'Tarefas'
        ]
      },
      {
        id: `focus-pending-line-${botId}`,
        scopeBot: botId,
        selector: '.bot-focus-pending-line',
        count: 1,
        textIncludes: [name, '1 item', summary],
        textNotIncludes: ['Home (ociosa)', 'deepseek-v4.1-flash', 'OpenCode Go']
      },
      {
        id: `focus-pending-toggle-${botId}`,
        scopeBot: botId,
        selector: `[data-toggle-focus-pending="${botId}"]`,
        count: 1,
        attrs: {
          'aria-expanded': 'false',
          'data-dom-key': `focus-pending-toggle:${botId}`
        },
        textIncludes: ['▸'],
        textNotIncludes: ['Recolher']
      },
      {
        id: `focus-pending-no-noise-${botId}`,
        scopeBot: botId,
        selector:
          '.bot-head, .bot-home-collapse-toggle, .bot-home-collapse-body, .bot-compact-model, .threads, .task-checklist-slot',
        maxCount: 0
      }
    ]
  })

  const restingSelectors = FOCUS_RESTING_BOT_IDS.map(
    (botId) => `.bots-grid .bot-card[data-bot-card="${botId}"]`
  ).join(', ')

  return [
    {
      id: 'focus-switch-active',
      selector: '.bots-head-row .focus-switch',
      count: 1,
      attrs: {
        role: 'switch',
        'aria-checked': 'true',
        'data-toggle-focus-mode': '1',
        'data-dom-key': 'focus-toggle'
      },
      textIncludes: ['Modo Foco · Ativos + Itens'],
      textNotIncludes: ['ocultos', 'Ocultar ▴', 'Mostrar ▾']
    },
    {
      id: 'focus-switch-label-active',
      selector: '.focus-switch .focus-switch-label',
      count: 1,
      textIncludes: ['Modo Foco · Ativos + Itens'],
      textNotIncludes: ['ocultos']
    },
    {
      id: 'focus-no-legacy-hidden-contract',
      selector: '.focus-hidden, .focus-hidden-count, [data-focus-hidden-count], [data-focus-hidden]',
      maxCount: 0
    },
    {
      id: 'focus-header-no-hidden-counter',
      selector: '.bots-head-row',
      count: 1,
      textNotIncludes: ['ocultos', 'N ocultos', 'focus-hidden']
    },
    {
      id: 'focus-summary-counter',
      selector: '.bots-head-row .bots-counter',
      count: 1,
      textIncludes: [focusSummaryText(withRunning)],
      textNotIncludes: ['visíveis', 'itens abertos', 'ocultos']
    },
    {
      id: 'focus-grid-pending-count',
      selector: '.bots-grid .bot-focus-pending-row',
      count: FOCUS_PENDING_BOT_IDS.length,
      attrs: { 'data-focus-density': 'compact' }
    },
    {
      id: 'focus-grid-compact-lines',
      selector: '.bots-grid .bot-focus-pending-row .bot-focus-pending-line',
      count: FOCUS_PENDING_BOT_IDS.length
    },
    {
      id: 'focus-grid-compact-toggles',
      selector: '.bots-grid .bot-focus-pending-row .bot-focus-pending-toggle',
      count: FOCUS_PENDING_BOT_IDS.length,
      attrs: { 'aria-expanded': 'false' },
      textIncludes: ['▸']
    },
    {
      id: 'focus-grid-pending-no-home-model-noise',
      selector: '.bots-grid .bot-focus-pending-row .bot-head, .bots-grid .bot-focus-pending-row .bot-home-collapse-toggle, .bots-grid .bot-focus-pending-row .bot-compact-model, .bots-grid .bot-focus-pending-row .threads, .bots-grid .bot-focus-pending-row .task-checklist-slot',
      maxCount: 0
    },
    ...pendingChecks,
    {
      id: 'focus-rest-drawer-collapsed',
      selector: '.focus-rest-drawer',
      count: 1,
      attrs: { 'data-dom-key': 'focus-rest-drawer', 'data-focus-rest-drawer': '1' }
    },
    {
      id: 'focus-rest-drawer-toggle-collapsed',
      selector: '.focus-rest-drawer-toggle',
      count: 1,
      attrs: { 'data-toggle-focus-rest-drawer': '1', 'aria-expanded': 'false' },
      textIncludes: [focusRestDrawerText(), 'Mostrar ▾'],
      textNotIncludes: ['Ocultar ▴']
    },
    {
      id: 'focus-rest-drawer-avatars',
      selector: '.focus-rest-drawer-toggle .focus-rest-avatars .avatar',
      count: 4
    },
    {
      id: 'focus-rest-drawer-body-closed',
      selector: '[data-focus-rest-drawer-body="1"]',
      maxCount: 0
    },
    {
      id: 'focus-resting-not-in-grid',
      selector: restingSelectors,
      maxCount: 0
    },
    {
      id: 'focus-grid-visible-count',
      selector: '.bots-grid .bot-card[data-bot-card]',
      count: withRunning ? 1 + FOCUS_PENDING_BOT_IDS.length : FOCUS_PENDING_BOT_IDS.length
    }
  ]
}

export function buildFocusModeRunningChecks() {
  return [
    {
      id: 'focus-running-card',
      scopeBot: FOCUS_RUNNING_BOT_ID,
      selector: '.bot-card',
      count: 1,
      attrs: {
        'data-focus-bucket': 'running',
        'data-activity-tone': 'worker',
        'data-dom-key': `bot:${FOCUS_RUNNING_BOT_ID}`
      },
      textIncludes: ['Vega', '⚡ 1 worker ativo'],
      textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear']
    },
    {
      id: 'focus-running-card-highlight-class',
      scopeBot: FOCUS_RUNNING_BOT_ID,
      selector: '.bot-card.bot-focus-running .bot-head',
      count: 1
    },
    {
      id: 'focus-running-not-compact',
      scopeBot: FOCUS_RUNNING_BOT_ID,
      selector: '[data-focus-pending-row], [data-focus-density="compact"], .bot-focus-pending-row',
      maxCount: 0
    },
    {
      id: 'focus-running-activity-pill',
      scopeBot: FOCUS_RUNNING_BOT_ID,
      selector: '.bot-activity-head .bot-activity-pill-worker',
      count: 1,
      textIncludes: ['⚡ 1 worker ativo']
    },
    {
      id: 'focus-running-tasks-checklist',
      scopeBot: FOCUS_RUNNING_BOT_ID,
      selector: '.task-checklist-slot[data-task-checklist-scope="bot-home"] .task-checklist-card',
      count: 1,
      attrs: { 'data-task-checklist-progress': '2/4' },
      textIncludes: ['Tarefas', '2/4', 'Validar telemetria do worker'],
      textNotIncludes: ['Home limpa', 'Clean Home']
    },
    {
      id: 'focus-running-worker-subline',
      scopeBot: FOCUS_RUNNING_BOT_ID,
      selector: '.thread[data-thread-key="ctx_ui203_vega_w1"].is-worker-active.st-worker-active',
      count: 1,
      textIncludes: ['⚡ WORKER', 'Entregar telemetria ao vivo', '● rodando'],
      textNotIncludes: ['Executando']
    },
    {
      id: 'focus-running-worker-tasks-toggle',
      scopeBot: FOCUS_RUNNING_BOT_ID,
      selector: '.thread[data-thread-key="ctx_ui203_vega_w1"] .thread-tasks-toggle',
      count: 1,
      textIncludes: ['▸ ☑ 2/4']
    },
    {
      id: 'focus-running-worker-metrics-open',
      scopeBot: FOCUS_RUNNING_BOT_ID,
      selector: '.thread[data-thread-key="ctx_ui203_vega_w1"] .metrics-dd-btn',
      count: 1,
      attrs: { 'aria-expanded': 'true' },
      textIncludes: ['ctx']
    },
    {
      id: 'focus-running-worker-telemetry',
      scopeBot: FOCUS_RUNNING_BOT_ID,
      selector: '.thread[data-thread-key="ctx_ui203_vega_w1"] .thread-chart-panel .thread-chart-telemetry',
      count: 1,
      textIncludes: ['ctx ', 'cache hit']
    },
    {
      id: 'focus-running-worker-chart-bars',
      scopeBot: FOCUS_RUNNING_BOT_ID,
      selector: '.thread[data-thread-key="ctx_ui203_vega_w1"] .thread-chart-panel .bot-chart-area .bot-bar-col',
      minCount: 1,
      attrIncludes: { title: 'ctx' }
    },
    {
      id: 'focus-running-surface-focus-summary',
      selector: '.bots-head-row .bots-counter',
      count: 1,
      textIncludes: [focusSummaryText(true)]
    }
  ]
}

export function buildFocusModeSecondaryPhases(withRunning, totalBots) {
  const summary = focusSummaryText(withRunning)
  const gridCount = withRunning ? 1 + FOCUS_PENDING_BOT_IDS.length : FOCUS_PENDING_BOT_IDS.length
  const atlas = FOCUS_PENDING_ATLAS
  const boreal = FOCUS_PENDING_BOREAL
  const basePhase = [
    {
      id: 'focus-expand-pending-toggle',
      clicks: [`.bot-card[data-bot-card="${atlas}"] [data-toggle-focus-pending="${atlas}"]`],
      waitFor: `.bot-card[data-bot-card="${atlas}"].bot-focus-pending-expanded .bot-head`,
      checks: [
        {
          id: 'focus-expand-atlas-card',
          scopeBot: atlas,
          selector: '.bot-card',
          count: 1,
          attrs: { 'data-focus-bucket': 'pending' },
          textIncludes: ['Atlas', 'Recolher ▴', 'Home (ociosa)'],
          textNotIncludes: ['Home limpa', 'Clean Home']
        },
        {
          id: 'focus-expand-atlas-full-head',
          scopeBot: atlas,
          selector: '.bot-card.bot-focus-pending-expanded .bot-head',
          count: 1
        },
        {
          id: 'focus-expand-atlas-collapse-button',
          scopeBot: atlas,
          selector: `.bot-focus-pending-collapse[data-toggle-focus-pending="${atlas}"]`,
          count: 1,
          attrs: { 'aria-expanded': 'true' },
          textIncludes: ['Recolher ▴']
        },
        {
          id: 'focus-expand-atlas-not-compact',
          scopeBot: atlas,
          selector: '[data-focus-pending-row], [data-focus-density="compact"], .bot-focus-pending-row',
          maxCount: 0
        },
        {
          id: 'focus-expand-atlas-home-collapsed',
          scopeBot: atlas,
          selector: '.bot-home-collapse-toggle',
          count: 1,
          attrs: { 'aria-expanded': 'false' },
          textIncludes: ['Home (ociosa)']
        },
        {
          id: 'focus-expand-atlas-home-no-body',
          scopeBot: atlas,
          selector: '.bot-home-collapse-body',
          maxCount: 0
        },
        {
          id: 'focus-expand-switch-stays-on',
          selector: '.focus-switch',
          count: 1,
          attrs: { 'aria-checked': 'true' },
          textIncludes: ['Modo Foco · Ativos + Itens']
        },
        {
          id: 'focus-expand-summary-kept',
          selector: '.bots-head-row .bots-counter',
          count: 1,
          textIncludes: [summary]
        },
        {
          id: 'focus-expand-others-stay-compact',
          selector: '.bots-grid .bot-focus-pending-row',
          count: FOCUS_PENDING_BOT_IDS.length - 1,
          attrs: { 'data-focus-density': 'compact' }
        }
      ]
    },
    {
      id: 'focus-collapse-pending-toggle',
      clicks: [`.bot-card[data-bot-card="${atlas}"] [data-toggle-focus-pending="${atlas}"]`],
      waitFor: `.bot-card[data-bot-card="${atlas}"][data-focus-pending-row="${atlas}"][data-focus-density="compact"]`,
      checks: [
        {
          id: 'focus-collapse-atlas-compact',
          scopeBot: atlas,
          selector: '.bot-card',
          count: 1,
          attrs: { 'data-focus-pending-row': atlas, 'data-focus-density': 'compact' },
          textIncludes: ['Atlas', '1 item', FOCUS_PENDING_SUMMARIES[atlas]],
          textNotIncludes: ['Home (ociosa)', 'deepseek-v4.1-flash', 'Recolher ▴']
        },
        {
          id: 'focus-collapse-atlas-no-full-card',
          scopeBot: atlas,
          selector: '.bot-head, .bot-home-collapse-toggle, .bot-compact-model, .threads',
          maxCount: 0
        },
        {
          id: 'focus-collapse-atlas-toggle-reset',
          scopeBot: atlas,
          selector: `[data-toggle-focus-pending="${atlas}"]`,
          count: 1,
          attrs: { 'aria-expanded': 'false' },
          textIncludes: ['▸']
        },
        {
          id: 'focus-collapse-switch-stays-on',
          selector: '.focus-switch',
          count: 1,
          attrs: { 'aria-checked': 'true' },
          textIncludes: ['Modo Foco · Ativos + Itens']
        },
        {
          id: 'focus-collapse-pending-count-restored',
          selector: '.bots-grid .bot-focus-pending-row',
          count: FOCUS_PENDING_BOT_IDS.length,
          attrs: { 'data-focus-density': 'compact' }
        }
      ]
    },
    {
      id: 'focus-expand-pending-row-click',
      clicks: [`.bot-card[data-bot-card="${boreal}"] .bot-focus-pending-summary`],
      waitFor: `.bot-card[data-bot-card="${boreal}"].bot-focus-pending-expanded .bot-head`,
      checks: [
        {
          id: 'focus-expand-row-boreal-card',
          scopeBot: boreal,
          selector: '.bot-card',
          count: 1,
          attrs: { 'data-focus-bucket': 'pending' },
          textIncludes: ['Boreal', 'Recolher ▴', 'Home (ociosa)']
        },
        {
          id: 'focus-expand-row-boreal-full-head',
          scopeBot: boreal,
          selector: '.bot-card.bot-focus-pending-expanded .bot-head',
          count: 1
        },
        {
          id: 'focus-expand-row-boreal-collapse-button',
          scopeBot: boreal,
          selector: `.bot-focus-pending-collapse[data-toggle-focus-pending="${boreal}"]`,
          count: 1,
          attrs: { 'aria-expanded': 'true' }
        },
        {
          id: 'focus-expand-row-boreal-not-compact',
          scopeBot: boreal,
          selector: '[data-focus-pending-row], [data-focus-density="compact"], .bot-focus-pending-row',
          maxCount: 0
        },
        {
          id: 'focus-expand-row-switch-stays-on',
          selector: '.focus-switch',
          count: 1,
          attrs: { 'aria-checked': 'true' },
          textIncludes: ['Modo Foco · Ativos + Itens']
        },
        {
          id: 'focus-expand-row-others-compact',
          selector: '.bots-grid .bot-focus-pending-row',
          count: FOCUS_PENDING_BOT_IDS.length - 1,
          attrs: { 'data-focus-density': 'compact' }
        }
      ]
    },
    {
      id: 'focus-collapse-pending-row-click',
      clicks: [`.bot-card[data-bot-card="${boreal}"] [data-toggle-focus-pending="${boreal}"]`],
      waitFor: `.bot-card[data-bot-card="${boreal}"][data-focus-pending-row="${boreal}"][data-focus-density="compact"]`,
      checks: [
        {
          id: 'focus-collapse-row-boreal-compact',
          scopeBot: boreal,
          selector: '.bot-card',
          count: 1,
          attrs: { 'data-focus-pending-row': boreal, 'data-focus-density': 'compact' },
          textIncludes: ['Boreal', '1 item', FOCUS_PENDING_SUMMARIES[boreal]],
          textNotIncludes: ['Home (ociosa)', 'deepseek-v4.1-flash', 'Recolher ▴']
        },
        {
          id: 'focus-collapse-row-boreal-no-full-card',
          scopeBot: boreal,
          selector: '.bot-head, .bot-home-collapse-toggle, .bot-compact-model, .threads',
          maxCount: 0
        },
        {
          id: 'focus-collapse-row-switch-stays-on',
          selector: '.focus-switch',
          count: 1,
          attrs: { 'aria-checked': 'true' },
          textIncludes: ['Modo Foco · Ativos + Itens']
        },
        {
          id: 'focus-collapse-row-pending-count-restored',
          selector: '.bots-grid .bot-focus-pending-row',
          count: FOCUS_PENDING_BOT_IDS.length,
          attrs: { 'data-focus-density': 'compact' }
        }
      ]
    },
    {
      id: 'focus-open-rest-drawer',
      clicks: ['[data-toggle-focus-rest-drawer="1"]'],
      waitFor: '[data-focus-rest-drawer-body="1"]',
      checks: [
        {
          id: 'focus-drawer-open-toggle',
          selector: '.focus-rest-drawer-toggle',
          count: 1,
          attrs: { 'data-toggle-focus-rest-drawer': '1', 'aria-expanded': 'true' },
          textIncludes: [focusRestDrawerText(), 'Ocultar ▴'],
          textNotIncludes: ['Mostrar ▾']
        },
        {
          id: 'focus-drawer-open-body',
          selector: '[data-focus-rest-drawer-body="1"]',
          count: 1
        },
        {
          id: 'focus-drawer-open-resting-cards',
          selector: '.focus-rest-drawer-body .bot-card[data-bot-card]',
          count: FOCUS_RESTING_BOT_IDS.length
        },
        {
          id: 'focus-drawer-open-draco-visible',
          selector: '.focus-rest-drawer-body .bot-card[data-bot-card="bot-focus-draco"]',
          count: 1,
          textIncludes: ['Draco', 'Home (ociosa)'],
          attrs: { 'data-idle-compact': '1' }
        },
        {
          id: 'focus-drawer-open-orion-visible',
          selector: '.focus-rest-drawer-body .bot-card[data-bot-card="bot-focus-orion"]',
          count: 1,
          textIncludes: ['Orion', 'Home (ociosa)']
        },
        {
          id: 'focus-drawer-open-home-collapsed',
          selector: '.focus-rest-drawer-body .bot-home-collapse-toggle',
          count: FOCUS_RESTING_BOT_IDS.length,
          attrs: { 'aria-expanded': 'false' },
          textIncludes: ['Home (ociosa)']
        },
        {
          id: 'focus-drawer-open-home-no-body',
          selector: '.focus-rest-drawer-body .bot-home-collapse-body',
          maxCount: 0
        },
        {
          id: 'focus-drawer-open-grid-unchanged',
          selector: '.bots-grid .bot-card[data-bot-card]',
          count: gridCount
        },
        {
          id: 'focus-drawer-open-resting-not-in-grid',
          selector: '.bots-grid .bot-card[data-bot-card="bot-focus-draco"], .bots-grid .bot-card[data-bot-card="bot-focus-orion"]',
          maxCount: 0
        },
        {
          id: 'focus-drawer-open-switch-on',
          selector: '.focus-switch',
          count: 1,
          attrs: { 'aria-checked': 'true' },
          textIncludes: ['Modo Foco · Ativos + Itens']
        },
        {
          id: 'focus-drawer-open-summary-kept',
          selector: '.bots-head-row .bots-counter',
          count: 1,
          textIncludes: [summary]
        }
      ]
    },
    {
      id: 'focus-close-rest-drawer',
      clicks: ['[data-toggle-focus-rest-drawer="1"]'],
      waitFor: '.focus-rest-drawer-toggle[aria-expanded="false"]',
      checks: [
        {
          id: 'focus-drawer-close-toggle',
          selector: '.focus-rest-drawer-toggle',
          count: 1,
          attrs: { 'data-toggle-focus-rest-drawer': '1', 'aria-expanded': 'false' },
          textIncludes: [focusRestDrawerText(), 'Mostrar ▾'],
          textNotIncludes: ['Ocultar ▴']
        },
        {
          id: 'focus-drawer-close-body-absent',
          selector: '[data-focus-rest-drawer-body="1"]',
          maxCount: 0
        },
        {
          id: 'focus-drawer-close-drawer-kept',
          selector: '.focus-rest-drawer',
          count: 1,
          attrs: { 'data-focus-rest-drawer': '1' }
        },
        {
          id: 'focus-drawer-close-switch-on',
          selector: '.focus-switch',
          count: 1,
          attrs: { 'aria-checked': 'true' },
          textIncludes: ['Modo Foco · Ativos + Itens']
        },
        {
          id: 'focus-drawer-close-grid-unchanged',
          selector: '.bots-grid .bot-card[data-bot-card]',
          count: gridCount
        }
      ]
    }
  ]

  const focusOffPhase = {
    id: 'focus-off-restore-list',
    clicks: ['[data-toggle-focus-mode="1"]'],
    waitFor: '.focus-switch[aria-checked="false"]',
    checks: [
      {
        id: 'focus-off-switch-inactive',
        selector: '.focus-switch',
        count: 1,
        attrs: { role: 'switch', 'aria-checked': 'false' },
        textIncludes: ['Modo Foco'],
        textNotIncludes: ['Ativos + Itens']
      },
      {
        id: 'focus-off-summary-full',
        selector: '.bots-head-row .bots-counter',
        count: 1,
        textIncludes: [`${totalBots} de ${totalBots} visíveis`],
        textNotIncludes: ['em repouso', 'com pendência', 'rodando']
      },
      {
        id: 'focus-off-grid-all-bots',
        selector: '.bots-grid .bot-card[data-bot-card]',
        count: totalBots
      },
      {
        id: 'focus-off-no-focus-artifacts',
        selector:
          '.bots-grid .bot-focus-pending-row, .bots-grid .bot-focus-pending-expanded, .bots-grid .bot-focus-running, .bots-grid [data-focus-pending-row], .bots-grid [data-focus-density="compact"], .bots-grid [data-focus-bucket], .focus-rest-drawer, [data-focus-rest-drawer="1"]',
        maxCount: 0
      },
      {
        id: 'focus-off-home-collapsed-uniform',
        selector: '.bots-grid .bot-home-collapse-toggle',
        count: totalBots,
        attrs: { 'aria-expanded': 'false' },
        textIncludes: ['Home (ociosa)'],
        textNotIncludes: ['Home limpa', 'Clean Home']
      },
      {
        id: 'focus-off-home-no-expanded-body',
        selector: '.bots-grid .bot-home-collapse-body',
        maxCount: 0
      },
      {
        id: 'focus-off-atlas-full-card',
        scopeBot: atlas,
        selector: '.bot-card .bot-head',
        count: 1
      },
      {
        id: 'focus-off-atlas-restored',
        scopeBot: atlas,
        selector: '.bot-card',
        count: 1,
        textIncludes: ['Atlas', 'Home (ociosa)', '1 item'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'Recolher ▴'],
        attrNotIncludes: { 'data-focus-pending-row': atlas, 'data-focus-bucket': 'pending' }
      },
      {
        id: 'focus-off-atlas-role-visible',
        scopeBot: atlas,
        selector: '.bot-role.bot-desc',
        count: 1,
        textIncludes: ['Pendência · Revisão de contrato']
      },
      {
        id: 'focus-off-draco-visible',
        scopeBot: 'bot-focus-draco',
        selector: '.bot-card',
        count: 1,
        attrs: { 'data-idle-compact': '1' },
        textIncludes: ['Draco', 'Home (ociosa)']
      },
      {
        id: 'focus-off-no-legacy',
        selector: '.focus-hidden, .focus-hidden-count, .bot-clean-home',
        maxCount: 0
      }
    ]
  }
  if (withRunning) {
    focusOffPhase.checks.push(
      {
        id: 'focus-off-vega-full-card',
        scopeBot: FOCUS_RUNNING_BOT_ID,
        selector: '.bot-card .bot-head',
        count: 1
      },
      {
        id: 'focus-off-vega-restored',
        scopeBot: FOCUS_RUNNING_BOT_ID,
        selector: '.bot-card',
        count: 1,
        textIncludes: ['Vega', 'Home (ociosa)', '⚡ 1 worker ativo'],
        attrNotIncludes: { 'data-focus-bucket': 'running' }
      },
      {
        id: 'focus-off-vega-no-focus-highlight',
        scopeBot: FOCUS_RUNNING_BOT_ID,
        selector: '.bot-card.bot-focus-running',
        maxCount: 0
      }
    )
  }

  return [...basePhase, focusOffPhase]
}

export function focusModeStorageSeed() {
  return { [FOCUS_MODE_STORAGE_KEY]: '1' }
}
