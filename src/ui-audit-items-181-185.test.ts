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

function assertJsonPure(value, path = 'root') {
  if (value === null) return
  const kind = typeof value
  if (kind === 'string' || kind === 'boolean') return
  if (kind === 'number') {
    assert.ok(Number.isFinite(value), `${path} deve ser número finito`)
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertJsonPure(item, `${path}[${index}]`))
    return
  }
  if (kind === 'object') {
    assert.equal(Object.getPrototypeOf(value), Object.prototype, `${path} deve ser objeto JSON puro`)
    for (const [key, item] of Object.entries(value)) assertJsonPure(item, `${path}.${key}`)
    return
  }
  assert.fail(`${path} tem tipo não JSON: ${kind}`)
}

function geometryInput(overrides = {}) {
  return {
    clickableCursors: [
      { viewport: '420px', selector: '.bot-home-name', label: 'button.bot-home-name', cursor: 'pointer' }
    ],
    dashedBorders: [
      {
        viewport: '420px',
        selector: '.bot-card',
        label: 'div.bot-card',
        sides: { top: 'solid', right: 'solid', bottom: 'solid', left: 'solid' }
      }
    ],
    overflow: [{ viewport: '420px', clientWidth: 420, scrollWidth: 420 }],
    siblingGroups: [
      {
        viewport: '420px',
        group: 'bot-head:b1',
        items: [
          { label: 'a', position: 'static', rect: { left: 0, top: 0, right: 100, bottom: 40 } },
          { label: 'b', position: 'static', rect: { left: 100, top: 0, right: 200, bottom: 40 } }
        ]
      }
    ],
    ...overrides
  }
}

function ganttBlock(overrides = {}) {
  return {
    viewport: '420px',
    theme: 'dark',
    selector: '.drawer .exec-graph-gantt',
    label: 'div.exec-graph-gantt',
    rect: { left: 50, top: 200, right: 396, bottom: 480, width: 346, height: 280 },
    viewportWidth: 420,
    rowCount: 2,
    templateCount: 0,
    tooltipCount: 0,
    nativeTitles: [],
    bars: [
      { nodeId: 'worker:w1', widthPct: 28, hasTextEl: true, text: '13%', overflow: false },
      { nodeId: 'worker:w2', widthPct: 12, hasTextEl: false, text: '', overflow: false }
    ],
    labels: [
      { nodeId: 'worker:w1', text: 'R1 · Onda 1A', truncatedAscii: false },
      { nodeId: 'worker:w2', text: 'R2 · Frente B', truncatedAscii: false }
    ],
    ...overrides
  }
}

function ganttBlocksForViewports(overrides = {}) {
  return GANTT_INSPECTOR_GEOMETRY_VIEWPORTS.map((viewport, index) =>
    ganttBlock({
      viewport,
      theme: index % 2 === 0 ? 'dark' : 'light',
      ...overrides
    })
  )
}

function withGanttMutation(mutate) {
  return ganttBlocksForViewports().map((block, index) =>
    index === 0 ? { ...block, ...(mutate(block) ?? {}) } : block
  )
}

function inspectorState(overrides = {}) {
  return {
    viewport: '420px',
    theme: 'dark',
    selector: '#drawer [data-exec-graph]',
    dagRect: { left: 50, top: 200, right: 396, bottom: 700 },
    drawerRect: { left: 10, top: 0, right: 410, bottom: 900 },
    viewportWidth: 420,
    hintCount: 1,
    hintOpen: 'true',
    hintText: 'Inspetor aberto — clique no nó novamente ou em × Fechar',
    inspectorCount: 1,
    inspector: {
      nodeId: 'worker:ctx_ui143_orca_insights_w3',
      kind: 'worker',
      rect: { left: 59, top: 520, right: 387, bottom: 690, width: 328, height: 170 },
      clientWidth: 326,
      scrollWidth: 326,
      bodyOverflow: false,
      hasInlineHandler: false,
      lines: [
        { label: 'head', rect: { left: 60, top: 522, right: 386, bottom: 544 } },
        { label: 'body', rect: { left: 60, top: 548, right: 386, bottom: 686 } }
      ],
      occupiedRects: [{ label: 'gantt', rect: { left: 50, top: 240, right: 396, bottom: 500 } }]
    },
    ...overrides
  }
}

function inspectorStatesForViewports(overrides = {}) {
  return GANTT_INSPECTOR_GEOMETRY_VIEWPORTS.flatMap((viewport, index) => {
    const theme = index % 2 === 0 ? 'dark' : 'light'
    return [
      inspectorState({ viewport, theme, ...overrides }),
      inspectorState({
        viewport,
        theme,
        hintOpen: 'false',
        hintText: 'Clique em um bot ou barra para abrir o Inspetor',
        inspectorCount: 0,
        inspector: null,
        ...overrides
      })
    ]
  })
}

function withInspectorMutation(mutate) {
  return inspectorStatesForViewports().map((state, index) =>
    index === 0 ? { ...state, ...(mutate(state) ?? {}) } : state
  )
}

test('Item 188 fixtures: Drawer Gantt sem tooltip legado, Inspetor sob demanda e Auditoria Bento 420/520/560/920', () => {
  const scenarios = loadScenarios()
  const drawer = scenarios.find((scenario) => scenario.id === 'drawer-item-insights')
  const light = scenarios.find((scenario) => scenario.id === 'light-theme-and-en')
  assert.ok(drawer)
  assert.ok(light)
  assert.equal(drawer.theme, 'dark')
  assert.equal(light.theme, 'light')
  assert.deepEqual(drawer.drawerViewports, [420, 520, 560, 920])
  assert.deepEqual(light.drawerViewports, [420, 520, 560, 920])

  const drawerChecks = [
    ...(drawer.checks ?? []),
    ...(drawer.secondaryPhases ?? []).flatMap((phase) => phase.checks ?? [])
  ]
  const drawerCheckIds = drawerChecks.map((check) => check.id)
  for (const id of [
    'drawer-gantt-no-legacy-tooltip',
    'drawer-inspector-hint-open',
    'drawer-exec-inspector',
    'drawer-gantt-labels-short',
    'drawer-gantt-narrow-bars-no-text',
    'drawer-gantt-wide-bar-text',
    'drawer-gantt-no-native-title',
    'done-drawer-gantt-no-legacy-tooltip',
    'done-drawer-inspector-hint-closed',
    'done-drawer-inspector-closed',
    'done-drawer-gantt-label-short',
    'done-drawer-gantt-no-native-title',
    'drawer-insights-kpi-cards',
    'drawer-insights-reader-badge-worker',
    'drawer-insights-reader-badge-handoff',
    'drawer-insights-long-status-truncado',
    'drawer-insights-long-status-ok',
    'inspector-toggle-close-w4-closed',
    'inspector-close-button-w4-closed',
    'audit-reader-focus-worker-w1-inspector',
    'audit-reader-focus-handoff-inspector',
    'audit-reader-focus-long-read-w2-inspector'
  ]) {
    assert.ok(drawerCheckIds.includes(id), `check Item 188 ausente: ${id}`)
  }
  for (const legacyId of [
    'drawer-gantt-tooltip-csp-safe',
    'drawer-gantt-tooltip-templates',
    'done-drawer-gantt-tooltip'
  ]) {
    assert.equal(drawerCheckIds.includes(legacyId), false, `check legado ainda presente: ${legacyId}`)
  }

  const legacyCheck = drawer.checks.find((check) => check.id === 'drawer-gantt-no-legacy-tooltip')
  assert.ok(legacyCheck)
  assert.equal(legacyCheck.maxCount, 0)
  assert.ok(legacyCheck.selector.includes('.exec-gantt-tooltip'))
  const hintOpen = drawer.checks.find((check) => check.id === 'drawer-inspector-hint-open')
  assert.ok(hintOpen)
  assert.deepEqual(hintOpen.attrs, { 'data-inspector-open': 'true' })
  assert.ok(hintOpen.textIncludes.includes('Inspetor aberto — clique no nó novamente ou em × Fechar'))

  const comparison = drawer.itemInsights.skills.comparison
  assert.ok(comparison.some((skill) => skill.readers?.some((reader) => reader.kind === 'worker')))
  assert.ok(comparison.some((skill) => skill.readers?.some((reader) => reader.kind === 'handoff')))
  assert.ok(comparison.some((skill) => skill.status === 'unread'))
  const longReads = drawer.itemInsights.skills.longReads
  assert.ok(longReads.some((read) => read.truncated50k === true && read.outputBytes > 50 * 1024))
  assert.ok(longReads.some((read) => read.truncated50k === false && read.outputBytes < 50 * 1024))
  assert.ok(longReads.every((read) => Array.isArray(read.readers) && read.readers.length > 0))

  const labelsCheck = drawer.checks.find((check) => check.id === 'drawer-gantt-labels-short')
  assert.ok(labelsCheck)
  for (const label of ['W1 · Onda 1A', 'W2 · Frente B', 'W3 · Onda 2', 'W4 · Micro-fix']) {
    assert.ok(labelsCheck.textIncludes.includes(label), `shortLabel ausente: ${label}`)
  }
  assert.ok(labelsCheck.textNotIncludes.includes('4..'))
  assert.equal(drawer.checks.find((check) => check.id === 'drawer-gantt-narrow-bars-no-text').maxCount, 0)
  assert.equal(drawer.checks.find((check) => check.id === 'drawer-gantt-no-native-title').maxCount, 0)

  const doneChecks = (drawer.secondaryPhases ?? []).flatMap((phase) => phase.checks ?? [])
  const doneHint = doneChecks.find((check) => check.id === 'done-drawer-inspector-hint-closed')
  assert.ok(doneHint)
  assert.deepEqual(doneHint.attrs, { 'data-inspector-open': 'false' })
  assert.ok(doneHint.textIncludes.includes('Clique em um bot ou barra para abrir o Inspetor'))
  assert.equal(doneChecks.find((check) => check.id === 'done-drawer-inspector-closed').maxCount, 0)
  assert.equal(doneChecks.find((check) => check.id === 'done-drawer-gantt-no-native-title').maxCount, 0)

  const lightChecks = [
    ...(light.checks ?? []),
    ...(light.secondaryPhases ?? []).flatMap((phase) => phase.checks ?? [])
  ]
  const lightCheckIds = lightChecks.map((check) => check.id)
  for (const id of [
    'light-drawer-no-legacy-tooltip',
    'light-drawer-inspector-hint-closed',
    'light-drawer-inspector-closed-default',
    'light-drawer-inspector-hint-open',
    'light-drawer-reader-badges-en',
    'light-drawer-long-reads-en',
    'light-drawer-inspector-green-en'
  ]) {
    assert.ok(lightCheckIds.includes(id), `check EN Item 188 ausente: ${id}`)
  }
  const lightHint = lightChecks.find((check) => check.id === 'light-drawer-inspector-hint-closed')
  assert.ok(lightHint)
  assert.ok(lightHint.textIncludes.includes('Click a bot or bar to open the Inspector'))
  assert.equal(lightChecks.find((check) => check.id === 'light-drawer-inspector-closed-default').maxCount, 0)

  const workerTitles = drawer.itemInsights.workers.items.map((worker) => worker.title)
  assert.ok(workerTitles.some((title) => /Onda 1A/.test(title)))
  assert.ok(workerTitles.some((title) => /Frente B/.test(title)))
  assert.ok(workerTitles.some((title) => /Onda 2/.test(title)))
  assert.ok(workerTitles.some((title) => /Micro-fix/.test(title)))
})

test('Item 188 css-geometry: Inspetor sob demanda (fechado por padrão e aberto in-bounds) em 420/520/560/920 e temas claro/escuro', () => {
  assert.deepEqual(GANTT_INSPECTOR_GEOMETRY_VIEWPORTS, ['420px', '520px', '560px', '920px'])
  assert.equal(GANTT_NARROW_BAR_PCT, 14)

  const clean = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports(),
      inspectorStates: inspectorStatesForViewports()
    })
  )
  assert.equal(clean.ok, true)
  for (const id of [
    'gantt-no-legacy-tooltip',
    'gantt-inspector-hint',
    'gantt-inspector-bounds',
    'gantt-no-native-title',
    'gantt-bars-no-truncated-text',
    'gantt-labels-short',
    'gantt-inspector-viewport-coverage'
  ]) {
    assert.equal(clean.results.find((item) => item.id === id)?.ok, true, id)
  }
  const coverage = clean.results.find((item) => item.id === 'gantt-inspector-viewport-coverage')
  assert.ok(coverage?.detail.includes('temas=dark, light'))
  assert.ok(coverage?.detail.includes('abertos=4 fechados=4'))

  const legacyTooltip = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: withGanttMutation(() => ({ tooltipCount: 1 })),
      inspectorStates: inspectorStatesForViewports()
    })
  )
  assert.equal(legacyTooltip.ok, false)
  assert.ok(legacyTooltip.issues.some((issue) => issue.rule === 'gantt-no-legacy-tooltip'))

  const legacyTemplate = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: withGanttMutation(() => ({ templateCount: 2 })),
      inspectorStates: inspectorStatesForViewports()
    })
  )
  assert.equal(legacyTemplate.ok, false)
  assert.ok(legacyTemplate.issues.some((issue) => issue.rule === 'gantt-no-legacy-tooltip'))

  const missingHint = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports(),
      inspectorStates: withInspectorMutation(() => ({ hintCount: 0 }))
    })
  )
  assert.equal(missingHint.ok, false)
  assert.ok(missingHint.issues.some((issue) => issue.rule === 'gantt-inspector-hint'))

  const hintMismatch = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports(),
      inspectorStates: withInspectorMutation(() => ({ hintOpen: 'false' }))
    })
  )
  assert.equal(hintMismatch.ok, false)
  assert.ok(hintMismatch.issues.some((issue) => issue.rule === 'gantt-inspector-hint'))

  const duplicateInspector = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports(),
      inspectorStates: withInspectorMutation(() => ({ inspectorCount: 2 }))
    })
  )
  assert.equal(duplicateInspector.ok, false)
  assert.ok(duplicateInspector.issues.some((issue) => issue.rule === 'gantt-inspector-hint'))

  const inlineHandler = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports(),
      inspectorStates: withInspectorMutation((state) => ({
        inspector: { ...state.inspector, hasInlineHandler: true }
      }))
    })
  )
  assert.equal(inlineHandler.ok, false)
  assert.ok(inlineHandler.issues.some((issue) => issue.rule === 'gantt-inspector-hint'))

  const outsideDag = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports(),
      inspectorStates: withInspectorMutation((state) => ({
        inspector: {
          ...state.inspector,
          rect: { left: 30, top: 520, right: 420, bottom: 690, width: 390, height: 170 }
        }
      }))
    })
  )
  assert.equal(outsideDag.ok, false)
  assert.ok(outsideDag.issues.some((issue) => issue.rule === 'gantt-inspector-bounds'))

  const inspectorOverflow = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports(),
      inspectorStates: withInspectorMutation((state) => ({
        inspector: { ...state.inspector, scrollWidth: 340, clientWidth: 326 }
      }))
    })
  )
  assert.equal(inspectorOverflow.ok, false)
  assert.ok(inspectorOverflow.issues.some((issue) => issue.rule === 'gantt-inspector-bounds'))

  const bodyOverflow = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports(),
      inspectorStates: withInspectorMutation((state) => ({
        inspector: { ...state.inspector, bodyOverflow: true }
      }))
    })
  )
  assert.equal(bodyOverflow.ok, false)
  assert.ok(bodyOverflow.issues.some((issue) => issue.rule === 'gantt-inspector-bounds'))

  const collidingLines = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports(),
      inspectorStates: withInspectorMutation((state) => ({
        inspector: {
          ...state.inspector,
          lines: [
            { label: 'a', rect: { left: 70, top: 540, right: 376, bottom: 580 } },
            { label: 'b', rect: { left: 70, top: 560, right: 376, bottom: 600 } }
          ]
        }
      }))
    })
  )
  assert.equal(collidingLines.ok, false)
  assert.ok(
    collidingLines.issues.some(
      (issue) => issue.rule === 'gantt-inspector-bounds' && issue.message.includes('colisão entre linhas')
    )
  )

  const collidingSibling = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports(),
      inspectorStates: withInspectorMutation((state) => ({
        inspector: {
          ...state.inspector,
          occupiedRects: [{ label: 'legend', rect: { left: 50, top: 600, right: 396, bottom: 640 } }]
        }
      }))
    })
  )
  assert.equal(collidingSibling.ok, false)
  assert.ok(
    collidingSibling.issues.some(
      (issue) => issue.rule === 'gantt-inspector-bounds' && issue.message.includes('colisão com legend')
    )
  )

  const nativeTitle = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: withGanttMutation(() => ({
        nativeTitles: [{ selector: '[data-exec-gantt-row]', title: 'Concluído · Concluído' }]
      })),
      inspectorStates: inspectorStatesForViewports()
    })
  )
  assert.equal(nativeTitle.ok, false)
  assert.ok(nativeTitle.issues.some((issue) => issue.rule === 'gantt-no-native-title'))

  const narrowBarText = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: withGanttMutation(() => ({
        bars: [{ nodeId: 'worker:w2', widthPct: 12, hasTextEl: true, text: '4..', overflow: false }]
      })),
      inspectorStates: inspectorStatesForViewports()
    })
  )
  assert.equal(narrowBarText.ok, false)
  assert.ok(narrowBarText.issues.some((issue) => issue.rule === 'gantt-bars-no-truncated-text'))
  assert.ok(narrowBarText.issues.some((issue) => issue.message.includes('barra estreita')))

  const truncatedLabel = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: withGanttMutation(() => ({
        labels: [{ nodeId: 'worker:w1', text: '4..', truncatedAscii: true }]
      })),
      inspectorStates: inspectorStatesForViewports()
    })
  )
  assert.equal(truncatedLabel.ok, false)
  assert.ok(truncatedLabel.issues.some((issue) => issue.rule === 'gantt-labels-short'))

  const partialCoverage = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports(),
      inspectorStates: inspectorStatesForViewports().filter((state) => state.viewport !== '920px')
    })
  )
  assert.equal(partialCoverage.ok, false)
  assert.ok(partialCoverage.issues.some((issue) => issue.rule === 'gantt-inspector-viewport-coverage'))

  const alwaysOpen = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports(),
      inspectorStates: inspectorStatesForViewports().filter((state) => state.inspectorCount === 1)
    })
  )
  assert.equal(alwaysOpen.ok, false)
  assert.ok(
    alwaysOpen.issues.some(
      (issue) =>
        issue.rule === 'gantt-inspector-viewport-coverage' &&
        issue.message.includes('estado fechado por padrão')
    )
  )

  const neverOpen = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports(),
      inspectorStates: inspectorStatesForViewports().filter((state) => state.inspectorCount === 0)
    })
  )
  assert.equal(neverOpen.ok, false)
  assert.ok(
    neverOpen.issues.some(
      (issue) =>
        issue.rule === 'gantt-inspector-viewport-coverage' &&
        issue.message.includes('nenhum Inspetor aberto')
    )
  )
})

test('Item 182 fixtures: 7 correções cobertas por checks objetivos em drawer-item-insights e light-theme-and-en', () => {
  assert.equal(PARTICIPANT_ARROW_GEOMETRY_MIN_COUNT, 3)
  assert.equal(INSIGHTS_TIME_SUM_TOLERANCE_PCT, 0.15)
  const scenarios = loadScenarios()
  const drawer = scenarios.find((scenario) => scenario.id === 'drawer-item-insights')
  const light = scenarios.find((scenario) => scenario.id === 'light-theme-and-en')
  assert.ok(drawer)
  assert.ok(light)

  const drawerChecks = [
    ...(drawer.checks ?? []),
    ...(drawer.secondaryPhases ?? []).flatMap((phase) => phase.checks ?? [])
  ]
  const drawerCheckIds = drawerChecks.map((check) => check.id)
  for (const id of [
    'drawer-insights-skills-block',
    'drawer-insights-skill-names',
    'drawer-insights-time-block',
    'drawer-insights-time-total-100',
    'drawer-insights-audit-head',
    'drawer-done-expanded',
    'drawer-done-intro-unbadged',
    'drawer-done-intro-no-num',
    'drawer-done-title-criteria-count',
    'drawer-participants-step-wrappers',
    'drawer-participants-arrows',
    'drawer-participants-no-trailing-arrow',
    'drawer-participants-first-step-no-arrow',
    'drawer-participants-arrow-coupled-chip',
    'drawer-gantt-row-w1-cache-miss-bar',
    'drawer-gantt-row-w2-healthy-green',
    'drawer-gantt-row-w2-green-bar-no-alert',
    'drawer-gantt-row-w3-running-green',
    'drawer-gantt-row-w4-52pct-amber',
    'drawer-gantt-row-w4-amber-bar-alert',
    'inspector-w1-cache-miss-amber-badge',
    'inspector-w2-34pct-green-badge',
    'inspector-w4-52pct-amber-badge',
    'done-drawer-participants-step-wrappers',
    'done-drawer-participants-arrows',
    'done-drawer-participants-no-trailing-arrow',
    'done-drawer-participants-arrow-coupled-chip',
    'done-insights-audit-head',
    'done-insights-pending-no-ci',
    'done-insights-time-no-ci',
    'done-insights-skills-no-false-positives'
  ]) {
    assert.ok(drawerCheckIds.includes(id), `check Item 182 ausente: ${id}`)
  }

  const skillNames = drawerChecks.find((check) => check.id === 'drawer-insights-skill-names')
  assert.ok(skillNames)
  assert.ok(skillNames.textNotIncludes.includes('grep'))
  assert.ok(skillNames.textNotIncludes.includes('rg'))
  const auditHead = drawerChecks.find((check) => check.id === 'drawer-insights-audit-head')
  assert.ok(auditHead)
  assert.ok(auditHead.textIncludes.includes('1h34m corridos (45m em workers)'))
  assert.ok(auditHead.textNotIncludes.includes('ativo em tools'))
  const donePending = drawerChecks.find((check) => check.id === 'done-insights-pending-no-ci')
  assert.ok(donePending)
  assert.ok(donePending.textNotIncludes.includes('CI'))
  const doneTime = drawerChecks.find((check) => check.id === 'done-insights-time-no-ci')
  assert.ok(doneTime)
  assert.ok(doneTime.textNotIncludes.includes('CI'))
  assert.ok(doneTime.textNotIncludes.includes('Pendentes:'))
  const trailingArrow = drawerChecks.find(
    (check) => check.id === 'drawer-participants-no-trailing-arrow'
  )
  assert.ok(trailingArrow)
  assert.equal(trailingArrow.maxCount, 0)
  assert.ok(String(trailingArrow.selector).includes(':last-child'))
  const introNoNum = drawerChecks.find((check) => check.id === 'drawer-done-intro-no-num')
  assert.ok(introNoNum)
  assert.equal(introNoNum.maxCount, 0)
  const w2Green = drawerChecks.find((check) => check.id === 'drawer-gantt-row-w2-healthy-green')
  assert.ok(w2Green)
  assert.equal(w2Green.attrs?.['data-tone'], 'green')
  const w4Amber = drawerChecks.find((check) => check.id === 'drawer-gantt-row-w4-52pct-amber')
  assert.ok(w4Amber)
  assert.equal(w4Amber.attrs?.['data-tone'], 'amber')

  const lightChecks = [
    ...(light.checks ?? []),
    ...(light.secondaryPhases ?? []).flatMap((phase) => phase.checks ?? [])
  ]
  const lightCheckIds = lightChecks.map((check) => check.id)
  for (const id of [
    'light-drawer-audit-head-en',
    'light-drawer-skills-en',
    'light-drawer-skill-names-en',
    'light-drawer-time-en',
    'light-drawer-gantt-row-green-en',
    'light-drawer-gantt-bar-green-en',
    'light-drawer-inspector-green-en'
  ]) {
    assert.ok(lightCheckIds.includes(id), `check EN Item 182 ausente: ${id}`)
  }
  const lightHead = lightChecks.find((check) => check.id === 'light-drawer-audit-head-en')
  assert.ok(lightHead)
  assert.ok(lightHead.textIncludes.includes('25m elapsed (7m in workers)'))
  assert.ok(lightHead.textNotIncludes.includes('em workers'))
  const lightSkills = lightChecks.find((check) => check.id === 'light-drawer-skill-names-en')
  assert.ok(lightSkills)
  assert.ok(lightSkills.textNotIncludes.includes('grep'))
  assert.ok(lightSkills.textNotIncludes.includes('rg'))

  const lightInsights = light.itemInsightsByNumber['401']
  assert.ok(lightInsights)
  assertJsonPure(lightChecks)
  assertJsonPure(light.itemInsightsByNumber)
  assert.equal(lightInsights.time.executionDurationMs, 1_500_000)
  assert.equal(lightInsights.time.toolActiveDurationMs, 420_000)
  assert.equal(
    lightInsights.time.buckets.reduce((sum, bucket) => sum + (bucket.ms ?? 0), 0),
    lightInsights.time.totalMs
  )
  assert.ok(lightInsights.time.totalMs <= lightInsights.time.executionDurationMs)
  assert.ok(
    lightInsights.time.buckets.reduce((sum, bucket) => sum + (bucket.pct ?? 0), 0) <=
      100 + INSIGHTS_TIME_SUM_TOLERANCE_PCT
  )
  assert.equal(lightInsights.time.pendingPhases.includes('ci'), true)
  assert.ok(
    lightInsights.skills.comparison.every((skill) => !['grep', 'rg'].includes(skill.name))
  )
})

test('Item 192 css-geometry: borda direita do Drawer sem overflow e sem colisão entre controles adjacentes', () => {
  const drawerRect = { left: 20, top: 0, right: 400, bottom: 900, width: 380, height: 900 }
  const edge = (kind, overrides = {}) => ({
    viewport: '420px',
    kind,
    selector: `.drawer .${kind}`,
    label: kind,
    rect: { left: 40, top: 10, right: 390, bottom: 30, width: 350, height: 20 },
    drawerRect,
    viewportWidth: 420,
    ...overrides
  })
  const elements = [
    edge('close', { rect: { left: 360, top: 8, right: 392, bottom: 24, width: 32, height: 16 } }),
    edge('status-badge', { rect: { left: 300, top: 60, right: 392, bottom: 78, width: 92, height: 18 } }),
    edge('meta-card', { rect: { left: 210, top: 120, right: 392, bottom: 190, width: 182, height: 70 } }),
    edge('footer-button', { rect: { left: 310, top: 850, right: 392, bottom: 872, width: 82, height: 22 } })
  ]
  const clean = evaluateCssGeometry(
    geometryInput({ drawerEdgeElements: elements, siblingGroups: [] })
  )
  assert.equal(clean.ok, true)
  for (const id of ['drawer-edge-no-overflow', 'drawer-edge-no-collision', 'drawer-edge-coverage']) {
    assert.equal(clean.results.find((result) => result.id === id)?.ok, true, id)
  }

  const overflow = evaluateCssGeometry(
    geometryInput({
      drawerEdgeElements: elements.map((entry, index) =>
        index === 2
          ? { ...entry, rect: { ...entry.rect, right: 402, width: 192 } }
          : entry
      ),
      siblingGroups: []
    })
  )
  assert.equal(overflow.ok, false)
  assert.ok(overflow.issues.some((issue) => issue.rule === 'drawer-edge-no-overflow'))

  const collision = evaluateCssGeometry(
    geometryInput({
      drawerEdgeElements: elements,
      siblingGroups: [
        {
          viewport: '420px',
          group: 'drawer-edge:inspector-top',
          items: [
            { label: 'actions', position: 'static', rect: { left: 40, top: 8, right: 360, bottom: 24 } },
            { label: 'close', position: 'static', rect: { left: 350, top: 8, right: 392, bottom: 24 } }
          ]
        }
      ]
    })
  )
  assert.equal(collision.ok, false)
  assert.ok(
    collision.issues.some(
      (issue) => issue.rule === 'drawer-edge-no-collision' && issue.message.includes('inspector-top')
    )
  )

  const missingKind = evaluateCssGeometry(
    geometryInput({
      drawerEdgeElements: elements.filter((entry) => entry.kind !== 'footer-button'),
      siblingGroups: []
    })
  )
  assert.equal(missingKind.ok, false)
  assert.ok(missingKind.issues.some((issue) => issue.rule === 'drawer-edge-coverage'))
})

test('Item 185 css-geometry: seta acoplada após o chip anterior (3+) sem seta órfã no início da linha e Distribuição de tempo <= 100%', () => {
  const step = (index: number, overrides: Record<string, unknown> = {}) => {
    const left = index * 124
    const hasArrow = index < 2
    return {
      viewport: '420px',
      container: 'drawer-participants',
      participantCount: 3,
      stepCount: 3,
      index,
      label: `step-${index}`,
      stepRect: { left, top: 10, right: left + 116, bottom: 30, width: 116, height: 20 },
      containerRect: { left: 0, top: 0, right: 372, bottom: 80, width: 372, height: 80 },
      hasArrow,
      arrowRect: hasArrow
        ? { left: left + 106, top: 10, right: left + 114, bottom: 30, width: 8, height: 20 }
        : null,
      chipRect: { left, top: 10, right: left + 102, bottom: 30, width: 102, height: 20 },
      arrowBeforeChip: hasArrow ? false : null,
      arrowAfterChip: hasArrow ? true : null,
      arrowIsLastChild: hasArrow ? true : null,
      chipInsideStep: true,
      ...overrides
    }
  }
  const cleanSteps = [step(0), step(1), step(2)]
  const clean = evaluateCssGeometry(geometryInput({ participantSteps: cleanSteps }))
  assert.equal(clean.ok, true)
  const cleanRule = clean.results.find((result) => result.id === 'participant-arrow-coupled')
  assert.ok(cleanRule?.ok)
  assert.ok(cleanRule?.detail.includes('3 passo(s)'))

  const orphanStart = evaluateCssGeometry(
    geometryInput({
      participantSteps: [
        step(0),
        step(1, {
          hasArrow: true,
          stepRect: { left: 0, top: 40, right: 116, bottom: 60, width: 116, height: 20 },
          arrowRect: { left: 0, top: 40, right: 8, bottom: 60, width: 8, height: 20 },
          chipRect: { left: 14, top: 40, right: 116, bottom: 60, width: 102, height: 20 },
          arrowBeforeChip: true,
          arrowAfterChip: false,
          arrowIsLastChild: false
        }),
        step(2)
      ]
    })
  )
  assert.equal(orphanStart.ok, false)
  assert.ok(
    orphanStart.issues.some(
      (issue) => issue.rule === 'participant-arrow-coupled' && issue.message.includes('precede o chip')
    )
  )
  assert.ok(
    orphanStart.issues.some(
      (issue) => issue.rule === 'participant-arrow-coupled' && issue.message.includes('inicia a linha')
    )
  )

  const arrowBeforeChipDom = evaluateCssGeometry(
    geometryInput({
      participantSteps: [
        step(0),
        step(1, { arrowBeforeChip: true, arrowAfterChip: false, arrowIsLastChild: false }),
        step(2)
      ]
    })
  )
  assert.equal(arrowBeforeChipDom.ok, false)
  assert.ok(
    arrowBeforeChipDom.issues.some(
      (issue) => issue.rule === 'participant-arrow-coupled' && issue.message.includes('sucede o chip')
    )
  )

  const arrowLastChild = evaluateCssGeometry(
    geometryInput({
      participantSteps: [step(0), step(1, { arrowIsLastChild: false }), step(2)]
    })
  )
  assert.equal(arrowLastChild.ok, false)
  assert.ok(
    arrowLastChild.issues.some(
      (issue) => issue.rule === 'participant-arrow-coupled' && issue.message.includes('último elemento do wrapper')
    )
  )

  const overlap = evaluateCssGeometry(
    geometryInput({
      participantSteps: [
        step(0),
        step(1, {
          arrowRect: { left: 220, top: 10, right: 228, bottom: 30, width: 8, height: 20 },
          chipRect: { left: 124, top: 10, right: 226, bottom: 30, width: 102, height: 20 }
        }),
        step(2)
      ]
    })
  )
  assert.equal(overlap.ok, false)
  assert.ok(
    overlap.issues.some(
      (issue) => issue.rule === 'participant-arrow-coupled' && issue.message.includes('sobrepõe o chip')
    )
  )

  const wrapped = evaluateCssGeometry(
    geometryInput({
      participantSteps: [
        step(0),
        step(1, {
          arrowRect: { left: 230, top: 10, right: 238, bottom: 14, width: 8, height: 4 },
          chipRect: { left: 124, top: 18, right: 226, bottom: 30, width: 102, height: 12 }
        }),
        step(2)
      ]
    })
  )
  assert.equal(wrapped.ok, false)
  assert.ok(
    wrapped.issues.some(
      (issue) =>
        issue.rule === 'participant-arrow-coupled' && issue.message.includes('linhas diferentes')
    )
  )

  const missingArrow = evaluateCssGeometry(
    geometryInput({
      participantSteps: [step(0), step(1, { hasArrow: false, arrowRect: null }), step(2)]
    })
  )
  assert.equal(missingArrow.ok, false)
  assert.ok(
    missingArrow.issues.some(
      (issue) =>
        issue.rule === 'participant-arrow-coupled' && issue.message.includes('ausente no passo 2')
    )
  )

  const lastWithArrow = evaluateCssGeometry(
    geometryInput({
      participantSteps: [step(0), step(1), step(2, { hasArrow: true })]
    })
  )
  assert.equal(lastWithArrow.ok, false)
  assert.ok(
    lastWithArrow.issues.some(
      (issue) =>
        issue.rule === 'participant-arrow-coupled' && issue.message.includes('presente no passo 3')
    )
  )

  const missingWrapper = evaluateCssGeometry(
    geometryInput({
      participantSteps: [step(0, { stepCount: 2 }), step(1, { stepCount: 2 })]
    })
  )
  assert.equal(missingWrapper.ok, false)
  assert.ok(
    missingWrapper.issues.some(
      (issue) => issue.rule === 'participant-arrow-coupled' && issue.message.includes('wrappers insuficientes')
    )
  )

  const overflow = evaluateCssGeometry(
    geometryInput({
      participantSteps: [
        step(0),
        step(1, {
          stepRect: { left: 310, top: 10, right: 430, bottom: 30, width: 120, height: 20 },
          chipRect: { left: 310, top: 10, right: 412, bottom: 30, width: 102, height: 20 },
          arrowRect: { left: 416, top: 10, right: 424, bottom: 30, width: 8, height: 20 }
        }),
        step(2)
      ]
    })
  )
  assert.equal(overflow.ok, false)
  assert.ok(
    overflow.issues.some(
      (issue) =>
        issue.rule === 'participant-arrow-coupled' && issue.message.includes('estoura o container')
    )
  )

  const twoParticipants = evaluateCssGeometry(
    geometryInput({
      participantSteps: [
        step(0, { participantCount: 2, stepCount: 2 }),
        step(1, { participantCount: 2, stepCount: 2, hasArrow: false, arrowRect: null, arrowBeforeChip: null, arrowAfterChip: null, arrowIsLastChild: null })
      ]
    })
  )
  assert.equal(twoParticipants.ok, true)
  assert.ok(
    twoParticipants.results
      .find((result) => result.id === 'participant-arrow-coupled')
      ?.detail.includes('0 passo(s)')
  )

  const timeBlock = (overrides: Record<string, unknown> = {}) => ({
    viewport: '420px',
    selector: '.drawer .insights-time-bar',
    segments: [
      { bucket: 'workers', renderedWidthPct: 66, styleWidthPct: 66, title: 'Workers concluídos: 33m · 66,0%' },
      { bucket: 'inProgress', renderedWidthPct: 24, styleWidthPct: 24, title: 'Em curso: 12m · 24,0%' },
      { bucket: 'coordination', renderedWidthPct: 10, styleWidthPct: 10, title: 'Coordenação: 5m · 10,0%' }
    ],
    rows: [
      { bucket: 'workers', text: '33m · 66,0%' },
      { bucket: 'inProgress', text: '12m · 24,0%' },
      { bucket: 'coordination', text: '5m · 10,0%' }
    ],
    ...overrides
  })
  const cleanTime = evaluateCssGeometry(geometryInput({ insightsTimeBars: [timeBlock()] }))
  assert.equal(cleanTime.ok, true)
  assert.ok(cleanTime.results.find((result) => result.id === 'insights-time-sum-100')?.ok)

  const widthOver = evaluateCssGeometry(
    geometryInput({
      insightsTimeBars: [
        timeBlock({
          segments: [
            { bucket: 'workers', renderedWidthPct: 66, styleWidthPct: 66, title: '' },
            { bucket: 'inProgress', renderedWidthPct: 24, styleWidthPct: 24, title: '' },
            { bucket: 'coordination', renderedWidthPct: 20, styleWidthPct: 20, title: '' }
          ]
        })
      ]
    })
  )
  assert.equal(widthOver.ok, false)
  assert.ok(
    widthOver.issues.some(
      (issue) =>
        issue.rule === 'insights-time-sum-100' && issue.message.includes('soma das larguras das fatias')
    )
  )

  const pctOver = evaluateCssGeometry(
    geometryInput({
      insightsTimeBars: [
        timeBlock({
          rows: [
            { bucket: 'workers', text: '33m · 66,0%' },
            { bucket: 'inProgress', text: '12m · 24,0%' },
            { bucket: 'coordination', text: '5m · 10,5%' }
          ]
        })
      ]
    })
  )
  assert.equal(pctOver.ok, false)
  assert.ok(
    pctOver.issues.some(
      (issue) =>
        issue.rule === 'insights-time-sum-100' && issue.message.includes('soma dos percentuais')
    )
  )

  const roundingWithinTolerance = evaluateCssGeometry(
    geometryInput({
      insightsTimeBars: [
        timeBlock({
          rows: [
            { bucket: 'workers', text: '33m · 66,1%' },
            { bucket: 'inProgress', text: '12m · 24,0%' },
            { bucket: 'coordination', text: '5m · 10,0%' }
          ]
        })
      ]
    })
  )
  assert.equal(roundingWithinTolerance.ok, true)

  const mismatch = evaluateCssGeometry(
    geometryInput({
      insightsTimeBars: [
        timeBlock({
          segments: [
            { bucket: 'workers', renderedWidthPct: 60, styleWidthPct: 66, title: '' },
            { bucket: 'inProgress', renderedWidthPct: 24, styleWidthPct: 24, title: '' },
            { bucket: 'coordination', renderedWidthPct: 10, styleWidthPct: 10, title: '' }
          ]
        })
      ]
    })
  )
  assert.equal(mismatch.ok, false)
  assert.ok(
    mismatch.issues.some(
      (issue) =>
        issue.rule === 'insights-time-sum-100' && issue.message.includes('difere da declarada')
    )
  )

  const notClosing = evaluateCssGeometry(
    geometryInput({
      insightsTimeBars: [
        timeBlock({
          segments: [
            { bucket: 'workers', renderedWidthPct: 60, styleWidthPct: 60, title: '' },
            { bucket: 'inProgress', renderedWidthPct: 24, styleWidthPct: 24, title: '' },
            { bucket: 'coordination', renderedWidthPct: 10, styleWidthPct: 10, title: '' }
          ],
          rows: [
            { bucket: 'workers', text: '33m · 60,0%' },
            { bucket: 'inProgress', text: '12m · 24,0%' },
            { bucket: 'coordination', text: '5m · 16,0%' }
          ]
        })
      ]
    })
  )
  assert.equal(notClosing.ok, false)
  assert.ok(
    notClosing.issues.some(
      (issue) =>
        issue.rule === 'insights-time-sum-100' && issue.message.includes('barra não fecha 100%')
    )
  )
})
