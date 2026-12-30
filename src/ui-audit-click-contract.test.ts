import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DRAWER_MID_WIDTH,
  NARROW_WIDTH,
  NOW_ISO,
  NOW_MS,
  SNAPSHOT_BYTE_LIMIT,
  WIDE_WIDTH,
  loadScenarios
} from '../scripts/ui-audit-fixtures.mjs'
import {
  MOSAIC_WIDTH,
  buildMosaicHtml,
  planMosaicRows
} from '../scripts/ui-audit-mosaic.mjs'
import {
  BATTERY_IDS,
  BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS,
  BOT_CARD_VISIBILITY_GEOMETRY_VIEWPORTS,
  CLEAN_TREE_GEOMETRY_SELECTORS,
  GANTT_NARROW_BAR_PCT,
  GANTT_INSPECTOR_GEOMETRY_VIEWPORTS,
  HOST_FILTER_GEOMETRY_VIEWPORTS,
  HOST_FILTER_TOOLBAR_SELECTORS,
  INSIGHTS_TIME_SUM_TOLERANCE_PCT,
  PARTICIPANT_ARROW_GEOMETRY_MIN_COUNT,
  PRODUCTION_PT_LEAK_TERMS,
  PRODUCTION_WARNING_CODES,
  S5_COMPACT_BYTE_LIMIT,
  SECONDARY_PT_TERMS,
  STATIC_CONTROL_SELECTORS,
  TOPBAR_GEOMETRY_SELECTORS,
  TOPBAR_GEOMETRY_VIEWPORTS,
  TOPBAR_SINGLE_LINE_MIN_VIEWPORT,
  countOccurrences,
  evaluateAntiDuplication,
  evaluateBotCardVisibilityGeometry,
  evaluateClickContract,
  evaluateCssGeometry,
  evaluateHostFilterGeometry,
  evaluateI18nPayload,
  evaluateTopBarGeometry,
  evaluateSnapshotCompact,
  findTermMatches,
  formatBrtDateTime,
  getClickProbes,
  getRoundDetailProbes,
  normalizeNoteText,
  notesEquivalent,
  utf8ByteLength
} from '../scripts/ui-audit-checks.mjs'
import { extractWireSnapshotAndColdStores } from './data/graph-builder'
import { rehydrateCompactSnapshot } from './data/snapshot-codec'
import { parseDoneMeans } from './data/drawer-text'
import { buildSampledBaseDeltaBars } from './data/usage-rounds'
import { botChartHtml } from './panel/charts'
import { isSnapshotPayload } from './panel/shared'

function action(method, payload, type = 'plugin.request') {
  return { type, method, payload }
}

function dropdowns(entries) {
  const result = {}
  for (const [key, value] of Object.entries(entries)) {
    result[key] = { body: value.body, toggleAria: value.toggleAria, pillAria: value.pillAria }
  }
  return { dropdowns: result }
}

function closed(open = false) {
  return dropdowns({
    t1: { body: open, toggleAria: open, pillAria: open ? null : false }
  })
}

function clickProbe(overrides = {}) {
  return {
    id: overrides.id ?? 'probe',
    kind: overrides.kind ?? 'open-bot',
    selector: overrides.selector ?? '.probe',
    threadKey: overrides.threadKey,
    trigger: overrides.trigger,
    expected: overrides.expected ?? {},
    before: overrides.before ?? closed(false),
    after: overrides.after ?? closed(false),
    actions: overrides.actions ?? [],
    ...(overrides.clickError ? { clickError: overrides.clickError } : {})
  }
}

function clickContract(probes) {
  return evaluateClickContract({ scenarioId: 'synthetic', probes })
}

test('click-contract: título de bot/chat não pode alternar dropdown e seta não pode navegar', () => {
  const titleChangesDropdown = clickContract([
    clickProbe({
      id: 'title',
      kind: 'open-bot',
      expected: { botId: 'bot-1', chatId: 'chat-1' },
      before: closed(false),
      after: closed(true),
      actions: [action('action:open-bot', { botId: 'bot-1', chatId: 'chat-1' })]
    })
  ])
  assert.equal(titleChangesDropdown.ok, false)
  assert.match(titleChangesDropdown.issues[0].message, /dropdown alterado/)

  const toggleNavigates = clickContract([
    clickProbe({
      id: 'toggle',
      kind: 'toggle',
      threadKey: 't1',
      expected: { open: true },
      before: closed(false),
      after: closed(true),
      actions: [action('action:open-workspace', { workspaceId: 'ws-1' })]
    })
  ])
  assert.equal(toggleNavigates.ok, false)
  assert.ok(toggleNavigates.issues.some((issue) => issue.message.includes('navegação inesperada')))

  const copyNavigates = clickContract([
    clickProbe({
      id: 'copy',
      kind: 'copy',
      expected: { dispatchId: 'ctx_1' },
      actions: [
        action('navigator.clipboard.writeText', { text: 'ctx_1' }, 'clipboard.writeText'),
        action('action:open-bot', { botId: 'bot-1', chatId: null })
      ]
    })
  ])
  assert.equal(copyNavigates.ok, false)
  assert.ok(copyNavigates.issues.some((issue) => issue.message.includes('navegação inesperada')))
})

test('click-contract: Item 174 alvos de handoff (origem vs bot) nunca disparam juntos', () => {
  const bothTargets = clickContract([
    clickProbe({
      id: 'handoff-origin',
      kind: 'open-bot',
      expected: { botId: 'bot-sender', chatId: 'origem-1', exclusive: true },
      actions: [
        action('action:open-bot', { botId: 'bot-sender', chatId: 'origem-1' }),
        action('action:open-bot', { botId: 'bot-target', chatId: 'chat-exec' })
      ]
    })
  ])
  assert.equal(bothTargets.ok, false)
  assert.ok(bothTargets.issues.some((issue) => issue.message.includes('exatamente 1 action:open-bot')))

  const withWorkspace = clickContract([
    clickProbe({
      id: 'handoff-title',
      kind: 'open-bot',
      expected: { botId: 'bot-target', chatId: 'chat-exec', exclusive: true },
      actions: [
        action('action:open-bot', { botId: 'bot-target', chatId: 'chat-exec' }),
        action('action:open-workspace', { workspaceId: 'ws-1' })
      ]
    })
  ])
  assert.equal(withWorkspace.ok, false)
  assert.ok(withWorkspace.issues.some((issue) => issue.message.includes('action:open-workspace inesperada')))

  const separated = clickContract([
    clickProbe({
      id: 'handoff-origin',
      kind: 'open-bot',
      expected: { botId: 'bot-sender', chatId: 'origem-1', exclusive: true },
      actions: [action('action:open-bot', { botId: 'bot-sender', chatId: 'origem-1' })]
    }),
    clickProbe({
      id: 'handoff-title',
      kind: 'open-bot',
      expected: { botId: 'bot-target', chatId: 'chat-exec', exclusive: true },
      actions: [action('action:open-bot', { botId: 'bot-target', chatId: 'chat-exec' })]
    })
  ])
  assert.equal(separated.ok, true)
})

test('click-contract: bot-home-name valida botId, chat encerrado e registra warning do achado de produção', () => {
  const wrongBot = clickContract([
    clickProbe({
      id: 'bot-name',
      kind: 'bot-home-name',
      expected: { botId: 'bot-1' },
      actions: [action('action:open-bot', { botId: 'bot-2', chatId: null })]
    })
  ])
  assert.equal(wrongBot.ok, false)
  assert.ok(wrongBot.issues.some((issue) => issue.message.includes('botId diferente')))

  const inheritedEnded = clickContract([
    clickProbe({
      id: 'bot-name',
      kind: 'bot-home-name',
      expected: { botId: 'bot-1', forbiddenChatId: 'chat-ended' },
      actions: [action('action:open-bot', { botId: 'bot-1', chatId: 'chat-ended' })]
    })
  ])
  assert.equal(inheritedEnded.ok, false)

  const inheritedParallel = clickContract([
    clickProbe({
      id: 'bot-name',
      kind: 'bot-home-name',
      expected: { botId: 'bot-1', parallelChatId: 'chat-running' },
      actions: [action('action:open-bot', { botId: 'bot-1', chatId: 'chat-running' })]
    })
  ])
  assert.equal(inheritedParallel.ok, true)
  assert.equal(inheritedParallel.warnings.length, 1)
  assert.equal(inheritedParallel.warnings[0].code, PRODUCTION_WARNING_CODES.botHomeInheritsParallelChatId)
})

test('click-contract: toggle precisa alternar o DOM e falha se não abrir/fechar', () => {
  const notFlipped = clickContract([
    clickProbe({
      id: 'toggle',
      kind: 'toggle',
      threadKey: 't1',
      expected: { open: true },
      before: closed(false),
      after: closed(false),
      actions: []
    })
  ])
  assert.equal(notFlipped.ok, false)
  assert.ok(notFlipped.issues.some((issue) => issue.message.includes('deveria ficar aberto')))

  const clickError = clickContract([
    clickProbe({ id: 'missing', clickError: 'locator não encontrado' })
  ])
  assert.equal(clickError.ok, false)
  assert.ok(clickError.issues.some((issue) => issue.message.includes('clique real falhou')))
})

test('click-contract: open-item-drawer exige ui.drawer.open e RPC action:item-insights', () => {
  const openProbe = (actions, expected = { itemNumber: 143, itemTitleIncludes: 'Drawer com insights' }) =>
    clickProbe({
      id: 'open-drawer',
      kind: 'open-item-drawer',
      selector: '.pipe-row[data-open-item="local:bot-orca-insights:143"]',
      expected,
      before: closed(false),
      after: closed(false),
      actions
    })
  const opened = clickContract([
    openProbe([
      action('action:item-insights', { itemNumber: 143, ownerBotId: 'bot-orca-insights' }),
      action('ui.drawer.open', { open: true, itemTitle: 'Drawer com insights de workers' }, 'ui.drawer')
    ])
  ])
  assert.equal(opened.ok, true)
  assert.equal(opened.results[0].kind, 'open-item-drawer')

  const missingDrawerOpen = clickContract([
    openProbe([action('action:item-insights', { itemNumber: 143 })])
  ])
  assert.equal(missingDrawerOpen.ok, false)
  assert.ok(missingDrawerOpen.issues.some((issue) => issue.message.includes('ui.drawer.open ausente')))

  const missingInsightsRpc = clickContract([
    openProbe([action('ui.drawer.open', { open: true, itemTitle: 'Drawer com insights' }, 'ui.drawer')])
  ])
  assert.equal(missingInsightsRpc.ok, false)
  assert.ok(missingInsightsRpc.issues.some((issue) => issue.message.includes('action:item-insights ausente')))

  const wrongItem = clickContract([
    openProbe([
      action('action:item-insights', { itemNumber: 999 }),
      action('ui.drawer.open', { open: true, itemTitle: 'Drawer com insights' }, 'ui.drawer')
    ])
  ])
  assert.equal(wrongItem.ok, false)
  assert.ok(wrongItem.issues.some((issue) => issue.message.includes('esperado 143')))

  const extraNavigation = clickContract([
    openProbe([
      action('action:item-insights', { itemNumber: 143 }),
      action('ui.drawer.open', { open: true, itemTitle: 'Drawer com insights' }, 'ui.drawer'),
      action('action:open-bot', { botId: 'bot-orca-insights', chatId: null })
    ])
  ])
  assert.equal(extraNavigation.ok, false)
  assert.ok(extraNavigation.issues.some((issue) => issue.message.includes('navegação inesperada')))
})

test('click-contract: casos positivos limpos retornam PASS', () => {
  const clean = clickContract([
    clickProbe({
      id: 'bot-title',
      kind: 'open-bot',
      expected: { botId: 'bot-1', chatId: 'chat-1' },
      actions: [action('action:open-bot', { botId: 'bot-1', chatId: 'chat-1' })]
    }),
    clickProbe({
      id: 'worker-title',
      kind: 'open-workspace',
      expected: { workspaceId: 'ws-1' },
      actions: [action('action:open-workspace', { workspaceId: 'ws-1' })]
    }),
    clickProbe({
      id: 'copy',
      kind: 'copy',
      expected: { dispatchId: 'ctx_1' },
      actions: [action('navigator.clipboard.writeText', { text: 'ctx_1' }, 'clipboard.writeText')]
    }),
    clickProbe({
      id: 'toggle',
      kind: 'toggle',
      threadKey: 't1',
      expected: { open: true },
      before: closed(false),
      after: closed(true),
      actions: []
    }),
    clickProbe({
      id: 'bot-name',
      kind: 'bot-home-name',
      expected: { botId: 'bot-1', forbiddenChatId: 'chat-ended' },
      actions: [action('action:open-bot', { botId: 'bot-1', chatId: null })]
    })
  ])
  assert.equal(clean.ok, true)
  assert.equal(clean.issues.length, 0)
  assert.equal(clean.results.length, 5)
})

test('click-contract: probe static exige zero navegação e dropdown preservado', () => {
  const clean = clickContract([
    clickProbe({ id: 'static-worker-label', kind: 'static', selector: '.thread-worker-name', actions: [] })
  ])
  assert.equal(clean.ok, true)

  const navigates = clickContract([
    clickProbe({
      id: 'static-worker-label',
      kind: 'static',
      selector: '.thread-worker-name',
      actions: [action('action:open-workspace', { workspaceId: 'ws-1' })]
    })
  ])
  assert.equal(navigates.ok, false)
  assert.ok(navigates.issues.some((issue) => issue.message.includes('navegação inesperada')))
})

test('click-contract Item 168: barra RN valida rounds:details, conteúdo, geometria e console limpo', () => {
  const popover = {
    open: true,
    rows: [
      { tool: 'read_file', status: 'completed', target: 'src/panel/charts.ts', duration: '~2s' },
      { tool: 'run_command', status: 'error', target: 'npm test', duration: '~5s' }
    ],
    overlaps: [],
    withinViewport: true,
    withinCard: true,
    horizontalOverflow: false,
    consoleErrors: 0
  }
  const baseProbe = (overrides = {}) =>
    clickProbe({
      id: 'rn-bar',
      kind: 'round-detail',
      selector: '.bot-bar-col.is-last',
      expected: {
        provider: 'antigravity',
        sessionId: 'sess-1',
        roundIndex: 39,
        minRows: 2,
        tools: ['read_file', 'run_command'],
        statuses: ['completed', 'error'],
        targets: ['src/panel/charts.ts', 'npm test'],
        durations: ['~2s', '~5s']
      },
      trigger: { provider: 'antigravity', sessionId: 'sess-1', roundIndex: 39 },
      before: { dropdowns: {} },
      after: { dropdowns: {}, roundPopover: popover },
      actions: [
        action('rounds:details', { provider: 'antigravity', sessionId: 'sess-1', roundIndex: 39 })
      ],
      ...overrides
    })

  const clean = clickContract([baseProbe()])
  assert.equal(clean.ok, true)

  const missingRpc = clickContract([baseProbe({ actions: [] })])
  assert.equal(missingRpc.ok, false)
  assert.ok(missingRpc.issues.some((issue) => issue.message.includes('rounds:details ausente')))

  const wrongRpc = clickContract([
    baseProbe({
      actions: [action('rounds:details', { provider: 'opencode', sessionId: 'outra', roundIndex: 1 })]
    })
  ])
  assert.equal(wrongRpc.ok, false)
  assert.ok(wrongRpc.issues.some((issue) => issue.message.includes('diverge da barra')))

  const missingDuration = clickContract([
    baseProbe({
      after: {
        dropdowns: {},
        roundPopover: {
          ...popover,
          rows: [{ ...popover.rows[0], duration: '' }, popover.rows[1]]
        }
      }
    })
  ])
  assert.equal(missingDuration.ok, false)
  assert.ok(missingDuration.issues.some((issue) => issue.message.includes('sem duração')))

  const overlap = clickContract([
    baseProbe({
      after: {
        dropdowns: {},
        roundPopover: { ...popover, overlaps: [{ label: '.bot-chart-area' }] }
      }
    })
  ])
  assert.equal(overlap.ok, false)
  assert.ok(overlap.issues.some((issue) => issue.message.includes('sobreposição geométrica')))

  const consoleErrors = clickContract([
    baseProbe({
      after: {
        dropdowns: {},
        roundPopover: { ...popover, consoleErrors: 1 }
      }
    })
  ])
  assert.equal(consoleErrors.ok, false)
  assert.ok(consoleErrors.issues.some((issue) => issue.message.includes('console errors')))

  const notOpen = clickContract([
    baseProbe({ after: { dropdowns: {}, roundPopover: { open: false, rows: [], overlaps: [] } } })
  ])
  assert.equal(notOpen.ok, false)
  assert.ok(notOpen.issues.some((issue) => issue.message.includes('não abriu')))
})

test('click-contract Item 188: Inspetor sob demanda (fechado padrão, toggle/close e leitor da Auditoria)', () => {
  const graphState = (overrides = {}) => ({
    view: 'graph',
    pressed: 'graph',
    selectedNodeId: null,
    inspectorNodeId: null,
    inspectorCount: 0,
    inspectorHasContent: false,
    inspectorHintCount: 1,
    inspectorHintOpen: 'false',
    legacyTooltipCount: 0,
    graphNodeCount: 8,
    listRowCount: 0,
    ...overrides
  })
  const openW2 = graphState({
    selectedNodeId: 'worker:w2',
    inspectorNodeId: 'worker:w2',
    inspectorCount: 1,
    inspectorHasContent: true,
    inspectorHintOpen: 'true'
  })
  const probe = (overrides) =>
    clickProbe({
      before: { dropdowns: closed(false).dropdowns, execGraph: graphState() },
      after: { dropdowns: closed(false).dropdowns, execGraph: graphState() },
      actions: [],
      ...overrides
    })

  const graphWithoutInspector = clickContract([
    probe({
      id: 'toggle-graph',
      kind: 'exec-view-toggle',
      expected: { view: 'graph' },
      before: {
        dropdowns: closed(false).dropdowns,
        execGraph: graphState({ view: 'list', pressed: 'list', graphNodeCount: 0, listRowCount: 6, inspectorHintCount: 0 })
      }
    })
  ])
  assert.equal(graphWithoutInspector.ok, true)

  const missingHintOnGraph = clickContract([
    probe({
      id: 'toggle-graph',
      kind: 'exec-view-toggle',
      expected: { view: 'graph' },
      before: { dropdowns: closed(false).dropdowns, execGraph: graphState({ view: 'list', pressed: 'list' }) },
      after: { dropdowns: closed(false).dropdowns, execGraph: graphState({ inspectorHintCount: 0 }) }
    })
  ])
  assert.equal(missingHintOnGraph.ok, false)
  assert.ok(missingHintOnGraph.issues.some((issue) => issue.message.includes('dica')))

  const openNode = clickContract([
    probe({
      id: 'node-w2',
      kind: 'exec-graph-node',
      expected: { nodeId: 'worker:w2' },
      after: { dropdowns: closed(false).dropdowns, execGraph: openW2 }
    })
  ])
  assert.equal(openNode.ok, true)

  const closeToggle = clickContract([
    probe({
      id: 'node-w2-close',
      kind: 'exec-graph-node',
      expected: { nodeId: 'worker:w2', close: true },
      before: { dropdowns: closed(false).dropdowns, execGraph: openW2 }
    })
  ])
  assert.equal(closeToggle.ok, true)

  const closeButton = clickContract([
    probe({
      id: 'inspector-close',
      kind: 'exec-inspector-close',
      selector: '[data-close-exec-inspector="1"]',
      before: { dropdowns: closed(false).dropdowns, execGraph: openW2 }
    })
  ])
  assert.equal(closeButton.ok, true)

  const readerFocus = clickContract([
    probe({
      id: 'audit-reader-w2',
      kind: 'exec-audit-reader',
      expected: { nodeId: 'worker:w2' },
      before: {
        dropdowns: closed(false).dropdowns,
        execGraph: graphState({ view: 'list', pressed: 'list', graphNodeCount: 0, listRowCount: 6 })
      },
      after: { dropdowns: closed(false).dropdowns, execGraph: openW2 }
    })
  ])
  assert.equal(readerFocus.ok, true)

  const readerWrongNode = clickContract([
    probe({
      id: 'audit-reader-w2',
      kind: 'exec-audit-reader',
      expected: { nodeId: 'worker:w1' },
      after: { dropdowns: closed(false).dropdowns, execGraph: openW2 }
    })
  ])
  assert.equal(readerWrongNode.ok, false)
  assert.ok(readerWrongNode.issues.some((issue) => issue.message.includes('inspetor')))

  const openedDrawer = clickContract([
    probe({
      id: 'open-drawer',
      kind: 'open-item-drawer',
      expected: { itemNumber: 143 },
      after: { dropdowns: closed(false).dropdowns, execGraph: graphState() },
      actions: [
        action('action:item-insights', { itemNumber: 143 }),
        action('ui.drawer.open', { open: true, itemTitle: 'Drawer com insights' }, 'ui.drawer')
      ]
    })
  ])
  assert.equal(openedDrawer.ok, true)

  const drawerWithOpenInspector = clickContract([
    probe({
      id: 'open-drawer',
      kind: 'open-item-drawer',
      expected: { itemNumber: 143 },
      after: { dropdowns: closed(false).dropdowns, execGraph: openW2 },
      actions: [
        action('action:item-insights', { itemNumber: 143 }),
        action('ui.drawer.open', { open: true, itemTitle: 'Drawer com insights' }, 'ui.drawer')
      ]
    })
  ])
  assert.equal(drawerWithOpenInspector.ok, false)
  assert.ok(drawerWithOpenInspector.issues.some((issue) => issue.message.includes('começar fechado')))

  const legacyTooltip = clickContract([
    probe({
      id: 'node-w2',
      kind: 'exec-graph-node',
      expected: { nodeId: 'worker:w2' },
      after: { dropdowns: closed(false).dropdowns, execGraph: { ...openW2, legacyTooltipCount: 1 } }
    })
  ])
  assert.equal(legacyTooltip.ok, false)
  assert.ok(legacyTooltip.issues.some((issue) => issue.message.includes('.exec-gantt-tooltip legado')))
})

function focusState(overrides = {}) {
  return {
    present: true,
    checked: true,
    summary: '3 com pendência · 6 em repouso',
    gridIds: ['bot-a', 'bot-b', 'bot-c'],
    compactPendingIds: ['bot-a', 'bot-b', 'bot-c'],
    expandedPendingIds: [],
    restDrawerPresent: true,
    restToggleExpanded: false,
    restToggleText: '6 bots em repouso · Draco, Eridanus, Fornax e +3 Mostrar ▾',
    restBodyOpen: false,
    restBodyIds: [],
    homeIdleCollapsedCount: 0,
    homeExpandedCount: 0,
    hiddenLegacyCount: 0,
    ...overrides
  }
}

test('Item 203 click-contract: linha compacta, gaveta de repouso e switch do Modo Foco', () => {
  const expandProbe = clickProbe({
    id: 'focus-expand',
    kind: 'focus-pending-toggle',
    expected: { botId: 'bot-a', expanded: true },
    before: { ...closed(false), focus: focusState() },
    after: {
      ...closed(false),
      focus: focusState({ compactPendingIds: ['bot-b', 'bot-c'], expandedPendingIds: ['bot-a'] })
    }
  })
  assert.equal(clickContract([expandProbe]).ok, true)

  const noExpand = clickContract([
    clickProbe({
      ...expandProbe,
      after: { ...closed(false), focus: focusState() }
    })
  ])
  assert.equal(noExpand.ok, false)
  assert.ok(noExpand.issues.some((issue) => issue.message.includes('não expandiu')))

  const collapseProbe = clickProbe({
    id: 'focus-collapse',
    kind: 'focus-pending-toggle',
    expected: { botId: 'bot-a', expanded: false },
    before: {
      ...closed(false),
      focus: focusState({ compactPendingIds: ['bot-b', 'bot-c'], expandedPendingIds: ['bot-a'] })
    },
    after: { ...closed(false), focus: focusState() }
  })
  assert.equal(clickContract([collapseProbe]).ok, true)

  const focusTurnedOffDuringCollapse = clickContract([
    clickProbe({
      ...collapseProbe,
      after: { ...closed(false), focus: focusState({ checked: false }) }
    })
  ])
  assert.equal(focusTurnedOffDuringCollapse.ok, false)
  assert.ok(
    focusTurnedOffDuringCollapse.issues.some((issue) => issue.message.includes('permanecer ligado'))
  )

  const drawerOpen = clickProbe({
    id: 'focus-drawer-open',
    kind: 'focus-rest-drawer-toggle',
    expected: { open: true, restingIds: ['bot-r1', 'bot-r2'] },
    before: { ...closed(false), focus: focusState() },
    after: {
      ...closed(false),
      focus: focusState({
        restToggleExpanded: true,
        restToggleText: '2 bots em repouso · bot-r1, bot-r2 Ocultar ▴',
        restBodyOpen: true,
        restBodyIds: ['bot-r1', 'bot-r2']
      })
    }
  })
  assert.equal(clickContract([drawerOpen]).ok, true)

  const drawerOpenMissingResting = clickContract([
    clickProbe({
      ...drawerOpen,
      after: {
        ...closed(false),
        focus: focusState({
          restToggleExpanded: true,
          restToggleText: '2 bots em repouso · bot-r1, bot-r2 Ocultar ▴',
          restBodyOpen: true,
          restBodyIds: ['bot-r1']
        })
      }
    })
  ])
  assert.equal(drawerOpenMissingResting.ok, false)
  assert.ok(drawerOpenMissingResting.issues.some((issue) => issue.message.includes('divergem')))

  const drawerClose = clickProbe({
    id: 'focus-drawer-close',
    kind: 'focus-rest-drawer-toggle',
    expected: { open: false },
    before: {
      ...closed(false),
      focus: focusState({
        restToggleExpanded: true,
        restToggleText: '2 bots em repouso · bot-r1, bot-r2 Ocultar ▴',
        restBodyOpen: true,
        restBodyIds: ['bot-r1', 'bot-r2']
      })
    },
    after: { ...closed(false), focus: focusState() }
  })
  assert.equal(clickContract([drawerClose]).ok, true)

  const focusOff = clickProbe({
    id: 'focus-off',
    kind: 'focus-mode-toggle',
    expected: {
      checked: false,
      totalBots: 3,
      summaryIncludes: ['3 de 3 visíveis'],
      summaryNotIncludes: ['em repouso']
    },
    before: { ...closed(false), focus: focusState() },
    after: {
      ...closed(false),
      focus: focusState({
        checked: false,
        summary: '3 de 3 visíveis · 1 itens abertos',
        gridIds: ['bot-a', 'bot-b', 'bot-r'],
        compactPendingIds: [],
        expandedPendingIds: [],
        restDrawerPresent: false,
        restToggleExpanded: null,
        restToggleText: '',
        homeIdleCollapsedCount: 3,
        homeExpandedCount: 0
      })
    }
  })
  assert.equal(clickContract([focusOff]).ok, true)

  const focusOffLostHomeCollapsed = clickContract([
    clickProbe({
      ...focusOff,
      after: {
        ...closed(false),
        focus: focusState({
          checked: false,
          summary: '3 de 3 visíveis · 1 itens abertos',
          gridIds: ['bot-a', 'bot-b', 'bot-r'],
          compactPendingIds: [],
          restDrawerPresent: false,
          homeIdleCollapsedCount: 2,
          homeExpandedCount: 1
        })
      }
    })
  ])
  assert.equal(focusOffLostHomeCollapsed.ok, false)
  assert.ok(
    focusOffLostHomeCollapsed.issues.some(
      (issue) => issue.message.includes('Home expandida') || issue.message.includes('Home (ociosa) recolhida')
    )
  )

  const focusOn = clickProbe({
    id: 'focus-on',
    kind: 'focus-mode-toggle',
    expected: {
      checked: true,
      totalBots: 3,
      runningIds: [],
      pendingIds: ['bot-a', 'bot-b'],
      restingIds: ['bot-r'],
      summaryIncludes: ['2 com pendência', '1 em repouso']
    },
    before: {
      ...closed(false),
      focus: focusState({
        checked: false,
        summary: '3 de 3 visíveis · 1 itens abertos',
        gridIds: ['bot-a', 'bot-b', 'bot-r'],
        compactPendingIds: [],
        restDrawerPresent: false,
        homeIdleCollapsedCount: 3
      })
    },
    after: {
      ...closed(false),
      focus: focusState({
        summary: '2 com pendência · 1 em repouso',
        gridIds: ['bot-a', 'bot-b'],
        compactPendingIds: ['bot-a', 'bot-b'],
        restBodyIds: []
      })
    }
  })
  assert.equal(clickContract([focusOn]).ok, true)

  const focusOnRestoredExpanded = clickContract([
    clickProbe({
      ...focusOn,
      after: {
        ...closed(false),
        focus: focusState({
          summary: '2 com pendência · 1 em repouso',
          gridIds: ['bot-a', 'bot-b'],
          compactPendingIds: ['bot-a'],
          expandedPendingIds: ['bot-b'],
          restBodyIds: []
        })
      }
    })
  ])
  assert.equal(focusOnRestoredExpanded.ok, false)
  assert.ok(focusOnRestoredExpanded.issues.some((issue) => issue.message.includes('linhas compactas ao religar')))
})

test('Item 168 S5 compacto: fixture rica < 100 KiB e reidrata avatares/Base + Δ no painel', () => {
  const scenario = loadScenarios().find((entry) => entry.id === 'bot-card-visibility')
  assert.ok(scenario)
  const original = scenario.snapshot
  const originalBytes = utf8ByteLength(JSON.stringify(original))
  const stores = extractWireSnapshotAndColdStores(original)
  assert.equal('sessionBots' in (stores.wireSnapshot as unknown as Record<string, unknown>), false)
  assert.equal(isSnapshotPayload(stores.wireSnapshot), true)
  const wireBytes = utf8ByteLength(JSON.stringify(stores.wireSnapshot))
  assert.ok(wireBytes < S5_COMPACT_BYTE_LIMIT, `${wireBytes} B`)
  assert.ok(wireBytes < originalBytes, `${wireBytes} B deveria ser menor que ${originalBytes} B`)

  const rehydrated = rehydrateCompactSnapshot(stores.wireSnapshot, stores.botAssets)
  const avatars = original.bots
    .map((bot) => {
      const next = rehydrated.bots.find((candidate) => candidate.id === bot.id)
      return {
        botId: bot.id,
        expected: bot.avatar?.src ?? null,
        actual: next?.avatar?.src ?? null
      }
    })
    .filter((entry) => entry.expected !== null)
  assert.ok(avatars.length > 0)
  assert.ok(avatars.every((entry) => entry.actual === entry.expected))

  const originalChartBot = original.bots.find((bot) => bot.id === 'bot-vis-home-active')
  const rehydratedChartBot = rehydrated.bots.find((bot) => bot.id === 'bot-vis-home-active')
  assert.ok(originalChartBot && originalChartBot.chatRounds)
  assert.ok(rehydratedChartBot && rehydratedChartBot.chatRounds)
  const originalRounds = originalChartBot.chatRounds.rounds
  const rehydratedRounds = rehydratedChartBot.chatRounds.rounds
  assert.ok(originalRounds.length > 0)
  assert.deepEqual(rehydratedRounds, originalRounds)

  const cap = 1_000_000
  const originalBars = buildSampledBaseDeltaBars(originalChartBot.chatRounds, cap, 16)
  const rehydratedBars = buildSampledBaseDeltaBars(rehydratedChartBot.chatRounds, cap, 16)
  assert.ok(originalBars.length > 0)
  assert.deepEqual(
    rehydratedBars.map((bar) => [bar.base, bar.delta, bar.context]),
    originalBars.map((bar) => [bar.base, bar.delta, bar.context])
  )

  const html = botChartHtml(rehydratedChartBot, rehydratedChartBot.chatRounds, cap, false)
  assert.ok(html.includes('bot-bar-col'))
  assert.ok(html.includes('data-base='))
  assert.ok(html.includes('data-delta='))
  assert.ok(html.includes('bot-seg-base'))
  assert.ok(html.includes('bot-seg-delta'))

  const originalWorkers = original.bots.reduce(
    (total, bot) => total + (bot.activeWorkers?.length ?? 0),
    0
  )
  const rehydratedWorkers = rehydrated.bots.reduce(
    (total, bot) => total + (bot.activeWorkers?.length ?? 0),
    0
  )
  assert.equal(rehydrated.bots.length, original.bots.length)
  assert.equal(rehydratedWorkers, originalWorkers)
  assert.deepEqual(
    rehydrated.bots.map((bot) => bot.id),
    original.bots.map((bot) => bot.id)
  )

  const input = {
    wireBytes,
    originalBytes,
    avatars,
    baseDelta: {
      ok: rehydratedBars.length === originalBars.length,
      barCount: rehydratedBars.length,
      sameAsOriginal: true,
      detail: `${rehydratedBars.length} barras Base + Δ`
    },
    integrity: {
      ok:
        rehydrated.bots.length === original.bots.length &&
        rehydratedWorkers === originalWorkers,
      detail: `${rehydrated.bots.length} bots / ${rehydratedWorkers} workers`
    }
  }
  const result = evaluateSnapshotCompact(input)
  assert.equal(result.ok, true)
  for (const id of [
    's5-wire-below-100kib',
    's5-wire-compacted',
    's5-rehydrate-avatar',
    's5-rehydrate-base-delta',
    's5-rehydrate-integrity'
  ]) {
    assert.ok(result.results.some((entry) => entry.id === id && entry.ok), id)
  }

  const overLimit = evaluateSnapshotCompact({ ...input, wireBytes: S5_COMPACT_BYTE_LIMIT })
  assert.equal(overLimit.ok, false)
  assert.equal(overLimit.results.find((entry) => entry.id === 's5-wire-below-100kib').ok, false)

  const brokenAvatar = evaluateSnapshotCompact({
    ...input,
    avatars: [{ botId: 'bot-x', expected: 'assets/a.svg', actual: null }]
  })
  assert.equal(brokenAvatar.ok, false)
  assert.equal(brokenAvatar.results.find((entry) => entry.id === 's5-rehydrate-avatar').ok, false)
})

test('Item 168 fixtures: isolamento mesma worktree, handoff hygiene e probe de rounds:details', () => {
  const scenarios = loadScenarios()
  const visibility = scenarios.find((entry) => entry.id === 'bot-card-visibility')
  assert.ok(visibility)
  assert.equal(BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS.includes('.thread-session-toggle'), false)
  assert.equal(visibility.visibilityGeometrySelectors.includes('.thread-session-toggle'), false)

  const retorno = visibility.snapshot.bots.find((bot) => bot.id === 'bot-vis-retorno')
  assert.ok(retorno)
  const done = retorno.activeWorkers.find((worker) => worker.dispatchId === 'ctx_ui177_done')
  const running = retorno.activeWorkers.find(
    (worker) => worker.dispatchId === 'ctx_ui168_same_wt_running'
  )
  const emptySession = retorno.activeWorkers.find(
    (worker) => worker.dispatchId === 'session:bot-vis-retorno:a1680001-0000-4000-8000-000000000002'
  )
  assert.ok(done && running && emptySession)
  assert.equal(done.workspaceId, 'ws-ui177-retorno')
  assert.equal(running.workspaceId, done.workspaceId)
  assert.equal(running.worktreeBranch, done.worktreeBranch)
  assert.notEqual(done.title, running.title)
  assert.notEqual(done.startedAtMs, running.startedAtMs)
  assert.equal(done.toolName, undefined)
  assert.equal(done.toolInput, undefined)
  assert.equal(running.toolName, 'bash')
  assert.ok(running.toolInput.includes('src/ui-audit.test.ts'))
  assert.equal(emptySession.prompt, undefined)
  assert.equal(emptySession.tasks, undefined)

  const allChecks = [
    ...visibility.checks,
    ...((visibility.secondaryPhases ?? []).flatMap((phase) => phase.checks ?? []))
  ]
  const checkIds = allChecks.map((check) => check.id)
  for (const id of [
    'retorno-same-worktree-two-children',
    'retorno-worker-concluded-clean-isolation',
    'retorno-worker-concluded-no-active-tool-pill',
    'retorno-worker-concluded-l1-no-elapsed',
    'retorno-same-worktree-running-isolated',
    'retorno-same-worktree-running-active-class',
    'retorno-same-worktree-running-tool-pill',
    'retorno-item-prefix-stripped',
    'retorno-item-badge-present',
    'retorno-no-session-toggle-or-chat-body',
    'retorno-no-details-retorno-toggle-labels'
  ]) {
    assert.ok(checkIds.includes(id), `check ausente: ${id}`)
  }
  for (const removedId of [
    'handoff-return-toggle-labeled',
    'handoff-return-toggle-label-span',
    'handoff-return-toggle-hidden-when-empty',
    'handoff-only-non-empty-toggle',
    'handoff-return-extra-clean-ellipsis',
    'handoff-return-block-label',
    'retorno-thread-body-expanded'
  ]) {
    assert.equal(checkIds.includes(removedId), false, `check órfão ainda presente: ${removedId}`)
  }
  const cleanTreeWaiting = allChecks.find(
    (check) => check.id === 'clean-tree-healthy-child-no-waiting-badge'
  )
  assert.ok(cleanTreeWaiting)
  assert.equal(cleanTreeWaiting.maxCount, 0)

  const detailsScenario = scenarios.find((entry) => entry.id === 'worker-plus-chat-running')
  assert.ok(
    detailsScenario.checks.some((check) => check.id === 'session-no-details-toggle-or-chat-body')
  )
  assert.equal(
    detailsScenario.checks.some((check) => check.id === 'session-details-toggle-labeled'),
    false
  )

  const chartScenario = scenarios.find((entry) => entry.id === 'home-active-with-chart')
  assert.ok(chartScenario.roundDetailsBySession)
  assert.ok(chartScenario.roundDetailsBySession['a1530004-0000-4000-8000-000000000001'])
  assert.deepEqual(chartScenario.geometryViewports, [NARROW_WIDTH, 520, DRAWER_MID_WIDTH, WIDE_WIDTH])
  const roundProbes = getRoundDetailProbes('home-active-with-chart')
  assert.equal(roundProbes.length, 1)
  assert.equal(roundProbes[0].kind, 'round-detail')
  assert.equal(roundProbes[0].expected.provider, 'antigravity')
  assert.equal(roundProbes[0].expected.sessionId, 'a1530004-0000-4000-8000-000000000001')
  assert.equal(roundProbes[0].expected.minRows, 4)
  assert.ok(roundProbes[0].waitFor.includes('.round-tools-popover'))
})
