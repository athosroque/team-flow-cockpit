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
  GANTT_TOOLTIP_GEOMETRY_VIEWPORTS,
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
    templateCount: 2,
    templateKeys: ['worker:w1', 'worker:w2'],
    tooltipCount: 1,
    tooltip: {
      selector: '.drawer .exec-graph-gantt > .exec-gantt-tooltip',
      nodeId: 'worker:w1',
      role: 'status',
      ariaLive: 'polite',
      hasInlineHandler: false,
      nativeTitle: false,
      rect: { left: 59, top: 360, right: 387, bottom: 470, width: 328, height: 110 },
      clientWidth: 326,
      scrollWidth: 326,
      lines: [
        { label: 'head', rect: { left: 70, top: 368, right: 376, bottom: 396 } },
        { label: 'meta', rect: { left: 70, top: 401, right: 376, bottom: 416 } },
        { label: 'context', rect: { left: 70, top: 420, right: 376, bottom: 450 } }
      ],
      occupiedRects: [{ label: 'row', rect: { left: 60, top: 210, right: 380, bottom: 230 } }]
    },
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
  return GANTT_TOOLTIP_GEOMETRY_VIEWPORTS.map((viewport, index) =>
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

test('Item 181 fixtures: Drawer Gantt cobre tooltip CSP-safe, multi-ondas, sem title nativo e temas claro/escuro 420/520/560/920', () => {
  const scenarios = loadScenarios()
  const drawer = scenarios.find((scenario) => scenario.id === 'drawer-item-insights')
  const light = scenarios.find((scenario) => scenario.id === 'light-theme-and-en')
  assert.ok(drawer)
  assert.ok(light)
  assert.equal(drawer.theme, 'dark')
  assert.equal(light.theme, 'light')
  assert.deepEqual(drawer.drawerViewports, [420, 440, 520, 560, 920])
  assert.deepEqual(light.drawerViewports, [420, 520, 560, 920])

  const drawerCheckIds = [
    ...(drawer.checks ?? []),
    ...(drawer.secondaryPhases ?? []).flatMap((phase) => phase.checks ?? [])
  ].map((check) => check.id)
  for (const id of [
    'drawer-gantt-tooltip-csp-safe',
    'drawer-gantt-tooltip-templates',
    'drawer-gantt-labels-short',
    'drawer-gantt-narrow-bars-no-text',
    'drawer-gantt-wide-bar-text',
    'drawer-gantt-no-native-title',
    'done-drawer-gantt-tooltip',
    'done-drawer-gantt-label-short',
    'done-drawer-gantt-no-native-title'
  ]) {
    assert.ok(drawerCheckIds.includes(id), `check Item 181 ausente: ${id}`)
  }

  const tooltipCheck = drawer.checks.find((check) => check.id === 'drawer-gantt-tooltip-csp-safe')
  assert.ok(tooltipCheck)
  assert.ok(tooltipCheck.selector.includes('.exec-graph-gantt > .exec-gantt-tooltip[data-exec-gantt-tooltip="1"]'))
  assert.deepEqual(tooltipCheck.attrs, {
    role: 'status',
    'aria-live': 'polite',
    'data-tooltip-node': 'worker:ctx_ui143_orca_insights_w3'
  })
  assert.ok(tooltipCheck.textIncludes.includes('R4 · Micro-fix'))
  assert.ok(tooltipCheck.textNotIncludes.includes('Concluído · Concluído'))

  const labelsCheck = drawer.checks.find((check) => check.id === 'drawer-gantt-labels-short')
  assert.ok(labelsCheck)
  for (const label of ['R1 · Onda 1A', 'R2 · Frente B', 'R3 · Onda 2', 'R4 · Micro-fix']) {
    assert.ok(labelsCheck.textIncludes.includes(label), `shortLabel ausente: ${label}`)
  }
  assert.ok(labelsCheck.textNotIncludes.includes('4..'))
  assert.equal(drawer.checks.find((check) => check.id === 'drawer-gantt-narrow-bars-no-text').maxCount, 0)
  assert.equal(drawer.checks.find((check) => check.id === 'drawer-gantt-no-native-title').maxCount, 0)

  const doneChecks = (drawer.secondaryPhases ?? []).flatMap((phase) => phase.checks ?? [])
  const doneTooltip = doneChecks.find((check) => check.id === 'done-drawer-gantt-tooltip')
  assert.ok(doneTooltip)
  assert.ok(doneTooltip.textIncludes.includes('Concluído'))
  assert.ok(doneTooltip.textNotIncludes.includes('Concluído · Concluído'))
  assert.equal(doneChecks.find((check) => check.id === 'done-drawer-gantt-no-native-title').maxCount, 0)

  const lightPhase = (light.secondaryPhases ?? []).find(
    (phase) => phase.id === 'drawer-gantt-tooltip-en'
  )
  assert.ok(lightPhase)
  assert.deepEqual(lightPhase.clicks, ['[data-open-item="local:bot-platform-dev:401"]'])
  const lightTooltip = lightPhase.checks.find((check) => check.id === 'light-drawer-gantt-tooltip-en')
  assert.ok(lightTooltip)
  assert.ok(lightTooltip.textIncludes.includes('R1 · Worker #1'))
  assert.ok(lightTooltip.textIncludes.includes('● Working'))
  assert.ok(lightTooltip.textNotIncludes.includes('Executando'))
  assert.equal(lightPhase.checks.find((check) => check.id === 'light-drawer-gantt-no-native-title').maxCount, 0)

  const workerTitles = drawer.itemInsights.workers.items.map((worker) => worker.title)
  assert.ok(workerTitles.some((title) => /Onda 1A/.test(title)))
  assert.ok(workerTitles.some((title) => /Frente B/.test(title)))
  assert.ok(workerTitles.some((title) => /Onda 2/.test(title)))
  assert.ok(workerTitles.some((title) => /Micro-fix/.test(title)))
})

test('Item 181 css-geometry: tooltip Gantt CSP-safe/in-bounds em 420/520/560/920 e temas claro/escuro', () => {
  assert.deepEqual(GANTT_TOOLTIP_GEOMETRY_VIEWPORTS, ['420px', '520px', '560px', '920px'])
  assert.equal(GANTT_NARROW_BAR_PCT, 14)

  const clean = evaluateCssGeometry(geometryInput({ ganttBlocks: ganttBlocksForViewports() }))
  assert.equal(clean.ok, true)
  for (const id of [
    'gantt-tooltip-csp-safe',
    'gantt-tooltip-in-bounds',
    'gantt-no-native-title',
    'gantt-bars-no-truncated-text',
    'gantt-labels-short',
    'gantt-tooltip-viewport-coverage'
  ]) {
    assert.equal(clean.results.find((item) => item.id === id)?.ok, true, id)
  }
  assert.ok(
    clean.results.find((item) => item.id === 'gantt-tooltip-viewport-coverage')?.detail.includes('temas=dark, light')
  )

  const missingTooltip = evaluateCssGeometry(
    geometryInput({ ganttBlocks: withGanttMutation(() => ({ tooltipCount: 0, tooltip: null })) })
  )
  assert.equal(missingTooltip.ok, false)
  assert.ok(missingTooltip.issues.some((issue) => issue.rule === 'gantt-tooltip-csp-safe'))

  const inlineHandler = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports().map((block, index) =>
        index === 0 ? { ...block, tooltip: { ...block.tooltip, hasInlineHandler: true } } : block
      )
    })
  )
  assert.equal(inlineHandler.ok, false)
  assert.ok(inlineHandler.issues.some((issue) => issue.rule === 'gantt-tooltip-csp-safe'))

  const outsideContainer = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports().map((block, index) =>
        index === 0
          ? {
              ...block,
              tooltip: {
                ...block.tooltip,
                rect: { left: 30, top: 360, right: 420, bottom: 470, width: 390, height: 110 }
              }
            }
          : block
      )
    })
  )
  assert.equal(outsideContainer.ok, false)
  assert.ok(outsideContainer.issues.some((issue) => issue.rule === 'gantt-tooltip-in-bounds'))

  const tooltipOverflow = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports().map((block, index) =>
        index === 0
          ? { ...block, tooltip: { ...block.tooltip, scrollWidth: 340, clientWidth: 326 } }
          : block
      )
    })
  )
  assert.equal(tooltipOverflow.ok, false)
  assert.ok(tooltipOverflow.issues.some((issue) => issue.rule === 'gantt-tooltip-in-bounds'))

  const collidingLines = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports().map((block, index) =>
        index === 0
          ? {
              ...block,
              tooltip: {
                ...block.tooltip,
                lines: [
                  { label: 'a', rect: { left: 70, top: 368, right: 376, bottom: 400 } },
                  { label: 'b', rect: { left: 70, top: 390, right: 376, bottom: 420 } }
                ]
              }
            }
          : block
      )
    })
  )
  assert.equal(collidingLines.ok, false)
  assert.ok(collidingLines.issues.some((issue) => issue.rule === 'gantt-tooltip-in-bounds'))

  const nativeTitle = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: withGanttMutation(() => ({
        nativeTitles: [{ selector: '[data-exec-gantt-row]', title: 'Concluído · Concluído' }]
      }))
    })
  )
  assert.equal(nativeTitle.ok, false)
  assert.ok(nativeTitle.issues.some((issue) => issue.rule === 'gantt-no-native-title'))

  const narrowBarText = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: withGanttMutation(() => ({
        bars: [{ nodeId: 'worker:w2', widthPct: 12, hasTextEl: true, text: '4..', overflow: false }]
      }))
    })
  )
  assert.equal(narrowBarText.ok, false)
  assert.ok(narrowBarText.issues.some((issue) => issue.rule === 'gantt-bars-no-truncated-text'))
  assert.ok(narrowBarText.issues.some((issue) => issue.message.includes('barra estreita')))

  const truncatedLabel = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: withGanttMutation(() => ({
        labels: [{ nodeId: 'worker:w1', text: '4..', truncatedAscii: true }]
      }))
    })
  )
  assert.equal(truncatedLabel.ok, false)
  assert.ok(truncatedLabel.issues.some((issue) => issue.rule === 'gantt-labels-short'))

  const partialCoverage = evaluateCssGeometry(
    geometryInput({
      ganttBlocks: ganttBlocksForViewports().filter((block) => block.viewport !== '920px')
    })
  )
  assert.equal(partialCoverage.ok, false)
  assert.ok(partialCoverage.issues.some((issue) => issue.rule === 'gantt-tooltip-viewport-coverage'))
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
  assert.ok(doneTime.textNotIncludes.includes('Pendentes: CI'))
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
