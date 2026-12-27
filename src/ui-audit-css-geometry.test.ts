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

test('css-geometry: overflow do Drawer aponta seletor e colisão dentro dos insights falha', () => {
  const overflow = evaluateCssGeometry(
    geometryInput({
      overflow: [
        { viewport: '420px', clientWidth: 420, scrollWidth: 420 },
        {
          viewport: '560px',
          selector: '.drawer .insights-section',
          clientWidth: 416,
          scrollWidth: 444
        }
      ]
    })
  )
  assert.equal(overflow.ok, false)
  assert.ok(overflow.issues.some((issue) => issue.message.includes('.drawer .insights-section')))

  const collision = evaluateCssGeometry(
    geometryInput({
      siblingGroups: [
        {
          viewport: '420px',
          group: 'drawer-insights-time-row:workers',
          items: [
            { label: 'swatch', position: 'static', rect: { left: 0, top: 0, right: 8, bottom: 8 } },
            { label: 'label', position: 'static', rect: { left: 6, top: 0, right: 90, bottom: 14 } }
          ]
        }
      ]
    })
  )
  assert.equal(collision.ok, false)
  assert.equal(collision.results.find((item) => item.id === 'no-sibling-collision').ok, false)
})

test('css-geometry: Item 178 grade 2×2 do Drawer exige 4 cards sem colisão, overflow ou fora da grade', () => {
  const card = (left: number, top: number, right: number, bottom: number, label: string) => ({
    label,
    rect: { left, top, right, bottom, width: right - left, height: bottom - top }
  })
  const cleanGrid = {
    viewport: '560px',
    columns: 2,
    containerRect: { left: 0, top: 0, right: 400, bottom: 200, width: 400, height: 200 },
    clientWidth: 400,
    scrollWidth: 400,
    cards: [
      card(0, 0, 196, 96, 'clock'),
      card(204, 0, 400, 96, 'tokens'),
      card(0, 104, 196, 200, 'pr'),
      card(204, 104, 400, 200, 'flow')
    ]
  }
  const clean = evaluateCssGeometry(geometryInput({ drawerGrids: [cleanGrid] }))
  assert.equal(clean.ok, true)
  assert.equal(clean.results.find((item) => item.id === 'drawer-grid-2x2').ok, true)

  const colliding = evaluateCssGeometry(
    geometryInput({
      drawerGrids: [
        {
          ...cleanGrid,
          cards: [
            card(0, 0, 200, 96, 'clock'),
            card(196, 0, 400, 96, 'tokens'),
            card(0, 104, 196, 200, 'pr'),
            card(204, 104, 400, 200, 'flow')
          ]
        }
      ]
    })
  )
  assert.equal(colliding.ok, false)
  assert.ok(colliding.issues.some((issue) => issue.rule === 'drawer-grid-2x2'))

  const overflow = evaluateCssGeometry(
    geometryInput({ drawerGrids: [{ ...cleanGrid, scrollWidth: 440 }] })
  )
  assert.equal(overflow.ok, false)
  assert.ok(overflow.issues.some((issue) => issue.rule === 'drawer-grid-2x2' && issue.message.includes('overflow')))

  const missingCard = evaluateCssGeometry(
    geometryInput({ drawerGrids: [{ ...cleanGrid, cards: cleanGrid.cards.slice(0, 3) }] })
  )
  assert.equal(missingCard.ok, false)
  assert.ok(missingCard.issues.some((issue) => issue.message.includes('cards=3')))
})

test('css-geometry: host-filter da bots-toolbar sem overflow/colisão em 420/560/920 e falha quando estoura', () => {
  assert.deepEqual(HOST_FILTER_TOOLBAR_SELECTORS, ['.bots-toolbar', '.bots-host-filter'])
  assert.deepEqual(HOST_FILTER_GEOMETRY_VIEWPORTS, ['420px', '560px', '920px'])
  const cleanOverflow = [
    { viewport: '420px', selector: '.bots-toolbar', clientWidth: 380, scrollWidth: 380 },
    { viewport: '420px', selector: '.bots-host-filter', clientWidth: 300, scrollWidth: 300 },
    { viewport: '560px', selector: '.bots-toolbar', clientWidth: 520, scrollWidth: 520 },
    { viewport: '560px', selector: '.bots-host-filter', clientWidth: 360, scrollWidth: 360 },
    { viewport: '920px', selector: '.bots-toolbar', clientWidth: 640, scrollWidth: 640 },
    { viewport: '920px', selector: '.bots-host-filter', clientWidth: 420, scrollWidth: 420 }
  ]
  const cleanGroups = [
    {
      viewport: '420px',
      group: 'bots-toolbar',
      items: [
        { label: 'order', position: 'static', rect: { left: 0, top: 0, right: 80, bottom: 20 } },
        { label: 'host', position: 'static', rect: { left: 84, top: 0, right: 240, bottom: 20 } }
      ]
    },
    {
      viewport: '420px',
      group: 'bots-host-filter',
      items: [
        { label: 'all', position: 'static', rect: { left: 0, top: 0, right: 60, bottom: 20 } },
        { label: 'local', position: 'static', rect: { left: 62, top: 0, right: 130, bottom: 20 } }
      ]
    }
  ]
  const clean = evaluateHostFilterGeometry({
    overflow: cleanOverflow,
    siblingGroups: cleanGroups,
    viewports: [NARROW_WIDTH, DRAWER_MID_WIDTH, WIDE_WIDTH]
  })
  assert.equal(clean.ok, true)
  assert.deepEqual(clean.viewports, ['420px', '560px', '920px'])

  const overflow = evaluateHostFilterGeometry({
    overflow: [
      ...cleanOverflow,
      { viewport: '560px', selector: '.bots-host-filter', clientWidth: 300, scrollWidth: 330 }
    ],
    siblingGroups: cleanGroups,
    viewports: [NARROW_WIDTH, DRAWER_MID_WIDTH, WIDE_WIDTH]
  })
  assert.equal(overflow.ok, false)
  assert.equal(overflow.results.find((result) => result.id === 'host-filter-no-overflow').ok, false)
  assert.ok(overflow.issues.some((issue) => issue.message.includes('[560px]')))

  const collision = evaluateHostFilterGeometry({
    overflow: cleanOverflow,
    siblingGroups: [
      ...cleanGroups,
      {
        viewport: '920px',
        group: 'bots-toolbar',
        items: [
          { label: 'host', position: 'static', rect: { left: 0, top: 0, right: 120, bottom: 20 } },
          { label: 'focus', position: 'static', rect: { left: 110, top: 0, right: 190, bottom: 20 } }
        ]
      }
    ],
    viewports: [NARROW_WIDTH, DRAWER_MID_WIDTH, WIDE_WIDTH]
  })
  assert.equal(collision.ok, false)
  assert.equal(collision.results.find((result) => result.id === 'host-filter-no-collision').ok, false)

  const missing = evaluateHostFilterGeometry({
    overflow: cleanOverflow.filter((entry) => entry.viewport !== '560px'),
    siblingGroups: cleanGroups,
    viewports: [NARROW_WIDTH, DRAWER_MID_WIDTH, WIDE_WIDTH]
  })
  assert.equal(missing.ok, false)
  assert.ok(missing.issues.some((issue) => issue.message.includes('560px')))
})

test('css-geometry: Item 185 topbar 1 linha em >=560 e sem overflow/colisão em 420/520/560/920', () => {
  assert.deepEqual(TOPBAR_GEOMETRY_SELECTORS, ['.pa-top', '.pa-top-drawers', '.top-drawer-btn', '.pa-hud'])
  assert.deepEqual(TOPBAR_GEOMETRY_VIEWPORTS, ['420px', '520px', '560px', '920px'])
  assert.equal(TOPBAR_SINGLE_LINE_MIN_VIEWPORT, 560)
  const cleanOverflow = TOPBAR_GEOMETRY_VIEWPORTS.flatMap((viewport) =>
    TOPBAR_GEOMETRY_SELECTORS.map((selector) => ({
      viewport,
      selector,
      clientWidth: 400,
      scrollWidth: 400
    }))
  )
  const cleanGroups = [
    {
      viewport: '420px',
      group: 'topbar:pa-top',
      items: [
        { label: 'left', position: 'static', rect: { left: 10, top: 0, right: 210, bottom: 32 } },
        { label: 'hud', position: 'static', rect: { left: 212, top: 0, right: 410, bottom: 32 } }
      ]
    },
    {
      viewport: '420px',
      group: 'topbar:pa-top-drawers',
      items: [
        { label: 'filters', position: 'static', rect: { left: 80, top: 0, right: 160, bottom: 24 } },
        { label: 'esteira', position: 'static', rect: { left: 165, top: 0, right: 250, bottom: 24 } }
      ]
    }
  ]
  const topbarLine = (viewport: string, overrides: Record<string, unknown> = {}) => ({
    viewport,
    selector: '.pa-top',
    label: 'div.pa-top',
    rootRect: { left: 0, top: 0, right: 420, bottom: 44, width: 420, height: 26 },
    elements: [
      { selector: '.pa-brand', label: 'brand', rect: { left: 10, top: 8, right: 90, bottom: 28, width: 80, height: 20 } },
      { selector: '.top-drawer-btn', label: 'filters', rect: { left: 100, top: 6, right: 170, bottom: 32, width: 70, height: 26 } },
      { selector: '.pa-hud-chip', label: 'local', rect: { left: 220, top: 9, right: 270, bottom: 29, width: 50, height: 20 } },
      { selector: '.sys-chip', label: 'sys', rect: { left: 280, top: 9, right: 400, bottom: 29, width: 120, height: 20 } }
    ],
    ...overrides
  })
  const cleanLines = [topbarLine('560px'), topbarLine('920px')]
  const clean = evaluateTopBarGeometry({
    overflow: cleanOverflow,
    siblingGroups: cleanGroups,
    topBarLines: cleanLines,
    viewports: [420, 520, 560, 920]
  })
  assert.equal(clean.ok, true)
  assert.deepEqual(clean.viewports, TOPBAR_GEOMETRY_VIEWPORTS)
  assert.ok(clean.results.every((result) => result.ok))
  const singleLineClean = clean.results.find((result) => result.id === 'topbar-single-line')
  assert.ok(singleLineClean?.ok)
  assert.ok(singleLineClean?.detail.includes('560px'))

  const overflow = evaluateTopBarGeometry({
    overflow: [
      ...cleanOverflow,
      { viewport: '520px', selector: '.pa-top-drawers', clientWidth: 360, scrollWidth: 390 }
    ],
    siblingGroups: cleanGroups,
    topBarLines: cleanLines,
    viewports: [420, 520, 560, 920]
  })
  assert.equal(overflow.ok, false)
  assert.equal(overflow.results.find((result) => result.id === 'topbar-no-overflow').ok, false)
  assert.ok(overflow.issues.some((issue) => issue.message.includes('[520px]') && issue.message.includes('.pa-top-drawers')))

  const collision = evaluateTopBarGeometry({
    overflow: cleanOverflow,
    siblingGroups: [
      ...cleanGroups,
      {
        viewport: '920px',
        group: 'topbar:pa-hud',
        items: [
          { label: 'host', position: 'static', rect: { left: 0, top: 0, right: 120, bottom: 24 } },
          { label: 'sys', position: 'static', rect: { left: 110, top: 0, right: 200, bottom: 24 } }
        ]
      }
    ],
    topBarLines: cleanLines,
    viewports: [420, 520, 560, 920]
  })
  assert.equal(collision.ok, false)
  assert.equal(collision.results.find((result) => result.id === 'topbar-no-collision').ok, false)
  assert.ok(collision.issues.some((issue) => issue.message.includes('topbar:pa-hud')))

  const wrappedLine = topbarLine('560px', {
    elements: [
      { selector: '.pa-brand', label: 'brand', rect: { left: 10, top: 8, right: 90, bottom: 28, width: 80, height: 20 } },
      { selector: '.pa-hud-chip', label: 'local', rect: { left: 10, top: 50, right: 60, bottom: 70, width: 50, height: 20 } },
      { selector: '.sys-chip', label: 'sys', rect: { left: 70, top: 50, right: 190, bottom: 70, width: 120, height: 20 } }
    ]
  })
  const wrapped = evaluateTopBarGeometry({
    overflow: cleanOverflow,
    siblingGroups: cleanGroups,
    topBarLines: [wrappedLine, topbarLine('920px')],
    viewports: [420, 520, 560, 920]
  })
  assert.equal(wrapped.ok, false)
  assert.equal(wrapped.results.find((result) => result.id === 'topbar-single-line').ok, false)
  assert.ok(
    wrapped.issues.some(
      (issue) => issue.rule === 'topbar-single-line' && issue.message.includes('[560px]') && issue.message.includes('mais de uma linha')
    )
  )

  const missingLineData = evaluateTopBarGeometry({
    overflow: cleanOverflow,
    siblingGroups: cleanGroups,
    topBarLines: [topbarLine('920px')],
    viewports: [420, 520, 560, 920]
  })
  assert.equal(missingLineData.ok, false)
  assert.equal(missingLineData.results.find((result) => result.id === 'topbar-single-line').ok, false)
  assert.ok(
    missingLineData.issues.some(
      (issue) => issue.rule === 'topbar-single-line' && issue.message.includes('[560px]') && issue.message.includes('ausentes')
    )
  )

  const missing = evaluateTopBarGeometry({
    overflow: cleanOverflow.filter((entry) => !(entry.viewport === '920px' && entry.selector === '.top-drawer-btn')),
    siblingGroups: cleanGroups,
    topBarLines: cleanLines,
    viewports: [420, 520, 560, 920]
  })
  assert.equal(missing.ok, false)
  assert.equal(missing.results.find((result) => result.id === 'topbar-geometry-coverage').ok, false)
  assert.ok(missing.issues.some((issue) => issue.message.includes('.top-drawer-btn@920px')))
})

test('css-geometry: bot-card-visibility cobre os seletores atuais em 420/560/920 e falha em overflow/colisão/cobertura', () => {
  const elements = BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS.flatMap((selector) =>
    BOT_CARD_VISIBILITY_GEOMETRY_VIEWPORTS.map((viewport) => ({
      viewport,
      selector,
      label: selector,
      rect: { left: 10, top: 10, right: 200, bottom: 40 },
      cardRect: { left: 0, top: 0, right: 420, bottom: 600 },
      viewportWidth: Number(viewport.replace('px', ''))
    }))
  )
  const clean = evaluateBotCardVisibilityGeometry({
    elements,
    siblingGroups: [
      {
        viewport: '420px',
        group: 'bot-card-visibility:.bot-activity-head:b1:0',
        items: [
          { label: 'pill-home', position: 'static', rect: { left: 0, top: 0, right: 90, bottom: 16 } },
          { label: 'pill-worker', position: 'static', rect: { left: 90, top: 0, right: 200, bottom: 16 } }
        ]
      }
    ],
    selectors: BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS,
    viewports: BOT_CARD_VISIBILITY_GEOMETRY_VIEWPORTS
  })
  assert.equal(clean.ok, true)
  assert.equal(clean.results.find((item) => item.id === 'bot-card-visibility-no-overflow').ok, true)
  assert.equal(clean.results.find((item) => item.id === 'bot-card-visibility-no-collision').ok, true)
  assert.equal(clean.results.find((item) => item.id === 'bot-card-visibility-geometry-coverage').ok, true)

  const overflow = evaluateBotCardVisibilityGeometry({
    elements: [
      {
        viewport: '420px',
        selector: '.thread.is-worker-active',
        label: 'worker-thread',
        rect: { left: 10, top: 10, right: 430, bottom: 40 },
        cardRect: { left: 0, top: 0, right: 420, bottom: 600 },
        viewportWidth: 420
      }
    ],
    siblingGroups: [],
    selectors: [],
    viewports: []
  })
  assert.equal(overflow.ok, false)
  assert.ok(overflow.issues.some((issue) => issue.rule === 'bot-card-visibility-no-overflow'))

  const cardOverflow = evaluateBotCardVisibilityGeometry({
    elements: [
      {
        viewport: '420px',
        selector: '.bot-home-collapse-toggle',
        label: 'home-toggle',
        rect: { left: 100, top: 10, right: 340, bottom: 30 },
        cardRect: { left: 0, top: 0, right: 320, bottom: 600 },
        viewportWidth: 420
      }
    ],
    siblingGroups: [],
    selectors: [],
    viewports: []
  })
  assert.equal(cardOverflow.ok, false)
  assert.ok(cardOverflow.issues.some((issue) => issue.rule === 'bot-card-visibility-no-overflow'))

  const collision = evaluateBotCardVisibilityGeometry({
    elements: [],
    siblingGroups: [
      {
        viewport: '560px',
        group: 'bot-card-visibility:.bot-delegation-toggle:b1:0',
        items: [
          { label: 'prefix', position: 'static', rect: { left: 0, top: 0, right: 120, bottom: 20 } },
          { label: 'target', position: 'static', rect: { left: 100, top: 0, right: 240, bottom: 20 } }
        ]
      }
    ],
    selectors: [],
    viewports: []
  })
  assert.equal(collision.ok, false)
  assert.ok(collision.issues.some((issue) => issue.rule === 'bot-card-visibility-no-collision'))

  const coverage = evaluateBotCardVisibilityGeometry({
    elements: elements.filter((entry) => entry.viewport === '420px'),
    siblingGroups: [],
    selectors: BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS,
    viewports: BOT_CARD_VISIBILITY_GEOMETRY_VIEWPORTS
  })
  assert.equal(coverage.ok, false)
  assert.ok(coverage.issues.some((issue) => issue.rule === 'bot-card-visibility-geometry-coverage'))
})

test('Item 177/180 css-geometry: barra-pai → .bot-chat-children abaixo passa', () => {
  const clean = evaluateCssGeometry(
    geometryInput({
      treeContinuity: [
        {
          viewport: '420px',
          chatNode: 'session:bot-a:chat-1',
          parentBarRect: { left: 0, top: 0, right: 300, bottom: 40 },
          childrenRect: { left: 16, top: 46, right: 300, bottom: 140 }
        }
      ],
      tasksAlignments: [
        {
          viewport: '420px',
          scope: 'parent-bar',
          parentKey: 'chat-1',
          slot: { left: 1, top: 24, right: 299, bottom: 40 },
          bar: { left: 0, top: 0, right: 300, bottom: 40 },
          childrenTop: 46
        }
      ],
      workerTreeStatus: [
        {
          viewport: '420px',
          childKey: 'ctx_done',
          threadKey: 'ctx_done',
          threadClass: 'thread st-done is-worker-linked',
          row1Text: '⚡ WORKER Finalizar retorno ● Concluído',
          row2Wait: true
        }
      ]
    })
  )
  assert.equal(clean.ok, true)
  assert.equal(clean.results.find((item) => item.id === 'tree-continuity-order').ok, true)
  assert.equal(clean.results.find((item) => item.id === 'parent-tasks-in-bar').ok, true)
  assert.equal(clean.results.find((item) => item.id === 'worker-done-status-hygiene').ok, true)
})

test('Item 177/180 css-geometry: fio vertical quebrado ou barra sobreposta aos workers falha', () => {
  const brokenWire = evaluateCssGeometry(
    geometryInput({
      treeContinuity: [
        {
          viewport: '420px',
          chatNode: 'session:bot-a:chat-1',
          parentBarRect: { left: 0, top: 0, right: 300, bottom: 40 },
          childrenRect: { left: 16, top: 80, right: 300, bottom: 140 }
        }
      ]
    })
  )
  assert.equal(brokenWire.ok, false)
  assert.ok(
    brokenWire.issues.some(
      (issue) => issue.rule === 'tree-continuity-order' && issue.message.includes('fio vertical contínuo')
    )
  )

  const overlappingBar = evaluateCssGeometry(
    geometryInput({
      treeContinuity: [
        {
          viewport: '420px',
          chatNode: 'session:bot-a:chat-1',
          parentBarRect: { left: 0, top: 0, right: 300, bottom: 40 },
          childrenRect: { left: 16, top: 32, right: 300, bottom: 140 }
        }
      ]
    })
  )
  assert.equal(overlappingBar.ok, false)
  assert.equal(overlappingBar.results.find((item) => item.id === 'tree-continuity-order').ok, false)
})

test('Item 177 css-geometry: worker concluído com st-worker-active ou Aguardando na L1 falha', () => {
  const activeClass = evaluateCssGeometry(
    geometryInput({
      workerTreeStatus: [
        {
          viewport: '420px',
          childKey: 'ctx_done',
          threadClass: 'thread st-done st-worker-active is-worker-linked',
          row1Text: '● Concluído',
          row2Wait: true
        }
      ]
    })
  )
  assert.equal(activeClass.ok, false)
  assert.equal(activeClass.results.find((item) => item.id === 'worker-done-status-hygiene').ok, false)
  assert.ok(activeClass.issues.some((issue) => issue.rule === 'worker-done-status-hygiene'))

  const waitingL1 = evaluateCssGeometry(
    geometryInput({
      workerTreeStatus: [
        {
          viewport: '420px',
          childKey: 'ctx_done',
          threadClass: 'thread st-done is-worker-linked',
          row1Text: '● Concluído ⏳ Aguardando',
          row2Wait: true
        }
      ]
    })
  )
  assert.equal(waitingL1.ok, false)
  assert.equal(waitingL1.results.find((item) => item.id === 'worker-done-status-hygiene').ok, false)

  const activeWithWaitingL2 = evaluateCssGeometry(
    geometryInput({
      workerTreeStatus: [
        {
          viewport: '420px',
          childKey: 'ctx_done',
          threadClass: 'thread st-worker-active is-worker-linked',
          row1Text: '● rodando · 12s',
          row2Wait: true
        }
      ]
    })
  )
  assert.equal(activeWithWaitingL2.ok, false)
  assert.equal(
    activeWithWaitingL2.results.find((item) => item.id === 'worker-done-status-hygiene').ok,
    false
  )
})

test('Item 176 css-geometry: L1 do worker sem colisão de título/badges em 420/520/560px', () => {
  for (const viewport of ['420px', '520px', '560px']) {
    const collision = evaluateCssGeometry(
      geometryInput({
        siblingGroups: [
          {
            viewport,
            group: 'thread-row-1:bot-a:ctx_1',
            items: [
              { label: 'title-row', position: 'static', rect: { left: 10, top: 4, right: 260, bottom: 22 } },
              { label: 'head-meta', position: 'static', rect: { left: 254, top: 4, right: 360, bottom: 22 } }
            ]
          }
        ]
      })
    )
    assert.equal(collision.ok, false, `título × badges L1 em ${viewport} deveria falhar`)
    assert.equal(collision.results.find((item) => item.id === 'no-sibling-collision').ok, false)

    const metaCollision = evaluateCssGeometry(
      geometryInput({
        siblingGroups: [
          {
            viewport,
            group: 'thread-head-meta:bot-a:ctx_1',
            items: [
              { label: 'host', position: 'static', rect: { left: 280, top: 4, right: 320, bottom: 20 } },
              { label: 'thread-state', position: 'static', rect: { left: 316, top: 4, right: 380, bottom: 20 } }
            ]
          }
        ]
      })
    )
    assert.equal(metaCollision.ok, false, `badges do canto direito da L1 em ${viewport} deveriam falhar`)
    assert.ok(metaCollision.issues.some((issue) => issue.rule === 'no-sibling-collision'))

    const clean = evaluateCssGeometry(
      geometryInput({
        siblingGroups: [
          {
            viewport,
            group: 'thread-row-1:bot-a:ctx_1',
            items: [
              { label: 'title-row', position: 'static', rect: { left: 10, top: 4, right: 260, bottom: 22 } },
              { label: 'head-meta', position: 'static', rect: { left: 266, top: 4, right: 360, bottom: 22 } }
            ]
          }
        ]
      })
    )
    assert.equal(clean.ok, true, `L1 limpa em ${viewport} deveria passar`)
  }
})

test('Item 176 css-geometry: cada .bot-chat-child tem 1 dot visível e ::before display none (rodando e concluído)', () => {
  const clean = evaluateCssGeometry(
    geometryInput({
      chatChildDots: [
        {
          viewport: '420px',
          childKey: 'ctx_running',
          dotCount: 1,
          workerLinked: true,
          pseudoBeforeDisplay: 'none'
        },
        {
          viewport: '420px',
          childKey: 'ctx_done',
          dotCount: 1,
          workerLinked: true,
          pseudoBeforeDisplay: 'none'
        }
      ]
    })
  )
  assert.equal(clean.ok, true)
  assert.equal(clean.results.find((item) => item.id === 'clean-tree-single-dot').ok, true)

  for (const viewport of ['420px', '520px', '560px']) {
    const doubleDot = evaluateCssGeometry(
      geometryInput({
        chatChildDots: [
          {
            viewport,
            childKey: 'ctx_done',
            dotCount: 2,
            workerLinked: true,
            pseudoBeforeDisplay: 'none'
          }
        ]
      })
    )
    assert.equal(doubleDot.ok, false, `dot duplo em ${viewport} deveria falhar`)
    assert.ok(doubleDot.issues.some((issue) => issue.rule === 'clean-tree-single-dot'))

    const legacyBefore = evaluateCssGeometry(
      geometryInput({
        chatChildDots: [
          {
            viewport,
            childKey: 'ctx_done',
            dotCount: 1,
            workerLinked: true,
            pseudoBeforeDisplay: 'block'
          }
        ]
      })
    )
    assert.equal(legacyBefore.ok, false, `::before legado em ${viewport} deveria falhar`)
    assert.ok(legacyBefore.issues.some((issue) => issue.rule === 'clean-tree-single-dot'))

    const unlinked = evaluateCssGeometry(
      geometryInput({
        chatChildDots: [
          {
            viewport,
            childKey: 'ctx_done',
            dotCount: 1,
            workerLinked: false,
            pseudoBeforeDisplay: 'none'
          }
        ]
      })
    )
    assert.equal(unlinked.ok, false)
  }
})

test('Item 179 css-geometry: Tarefas do chat-pai na 2ª linha da barra-pai em 420/520/560px (delta <= 2px)', () => {
  for (const viewport of ['420px', '520px', '560px']) {
    for (const left of [1, 32]) {
      const aligned = evaluateCssGeometry(
        geometryInput({
          tasksAlignments: [
            {
              viewport,
              scope: 'parent-bar',
              parentKey: 'chat-1',
              slot: { left, top: 70, right: 380, bottom: 110 },
              bar: { left: left - 1.5, top: 40, right: 380, bottom: 110 },
              childrenTop: 140
            }
          ]
        })
      )
      assert.equal(aligned.ok, true, `${viewport} delta 1.5px deveria passar`)
      assert.equal(aligned.results.find((item) => item.id === 'parent-tasks-in-bar').ok, true)
    }

    for (const delta of [-3, 3]) {
      const misaligned = evaluateCssGeometry(
        geometryInput({
          tasksAlignments: [
            {
              viewport,
              scope: 'parent-bar',
              parentKey: 'chat-1',
              slot: { left: delta, top: 70, right: 380, bottom: 110 },
              bar: { left: 0, top: 40, right: 380, bottom: 110 },
              childrenTop: 140
            }
          ]
        })
      )
      assert.equal(misaligned.ok, false, `${viewport} delta ${delta}px deveria falhar`)
      assert.ok(misaligned.issues.some((issue) => issue.rule === 'parent-tasks-in-bar'))
    }

    const belowWorkers = evaluateCssGeometry(
      geometryInput({
        tasksAlignments: [
          {
            viewport,
            scope: 'parent-bar',
            parentKey: 'chat-1',
            slot: { left: 1, top: 70, right: 380, bottom: 150 },
            bar: { left: 0, top: 40, right: 380, bottom: 150 },
            childrenTop: 120
          }
        ]
      })
    )
    assert.equal(belowWorkers.ok, false, `${viewport} Tarefas abaixo dos workers deveria falhar`)
    assert.ok(belowWorkers.issues.some((issue) => issue.rule === 'parent-tasks-in-bar'))
  }
})

test('css-geometry: árvore limpa valida dot dentro do wrapper e sem colisão com avatar/subcard', () => {
  const dot = { left: 14, top: 14, right: 22, bottom: 22, width: 8, height: 8 }
  const child = { left: 0, top: 0, right: 340, bottom: 80, width: 340, height: 80 }
  const card = { left: 34, top: 0, right: 340, bottom: 80, width: 306, height: 80 }
  const avatar = { left: 8, top: -40, right: 28, bottom: -20, width: 20, height: 20 }
  const treeElements = (overrides = {}) => [
    {
      viewport: '420px',
      selector: '.bot-chat-child',
      label: 'div.bot-chat-child [chat-child:ctx_1]',
      rect: overrides.child ?? child
    },
    {
      viewport: '420px',
      selector: '.bot-chat-dot',
      label: 'span.bot-chat-dot [chat-dot:ctx_1]',
      rect: overrides.dot ?? dot
    },
    {
      viewport: '420px',
      selector: '.bot-chat-child .thread.is-worker-linked',
      label: 'div.thread [ctx_1]',
      rect: overrides.card ?? card
    },
    {
      viewport: '420px',
      selector: '.bot-chat-node .chat-origin-avatar',
      label: 'span.avatar.chat-origin-avatar',
      rect: overrides.avatar ?? avatar
    }
  ]
  assert.ok(CLEAN_TREE_GEOMETRY_SELECTORS.includes('.bot-chat-dot'))
  assert.ok(CLEAN_TREE_GEOMETRY_SELECTORS.includes('.bot-chat-child'))

  const clean = evaluateCssGeometry(geometryInput({ visibilityElements: treeElements() }))
  assert.equal(clean.ok, true)
  assert.equal(clean.results.find((item) => item.id === 'clean-tree-no-overlap').ok, true)

  const dotOverlap = evaluateCssGeometry(
    geometryInput({
      visibilityElements: treeElements({ dot: { left: 30, top: 14, right: 38, bottom: 22, width: 8, height: 8 } })
    })
  )
  assert.equal(dotOverlap.ok, false)
  assert.ok(dotOverlap.issues.some((issue) => issue.rule === 'clean-tree-dot-overlap'))

  const dotOutside = evaluateCssGeometry(
    geometryInput({
      visibilityElements: treeElements({ dot: { left: 336, top: 14, right: 344, bottom: 22, width: 8, height: 8 } })
    })
  )
  assert.equal(dotOutside.ok, false)
  assert.ok(dotOutside.issues.some((issue) => issue.rule === 'clean-tree-dot-in-child'))

  const avatarOverlap = evaluateCssGeometry(
    geometryInput({
      visibilityElements: treeElements({ avatar: { left: 10, top: 10, right: 30, bottom: 30, width: 20, height: 20 } })
    })
  )
  assert.equal(avatarOverlap.ok, false)
  assert.ok(avatarOverlap.issues.some((issue) => issue.rule === 'clean-tree-avatar-overlap'))
})

test('css-geometry Item 180: regras órfãs de Retorno/Detalhes e texto de Retorno foram removidas', () => {
  const legacyInput = evaluateCssGeometry(
    geometryInput({
      sessionToggleAlignments: [
        {
          viewport: '420px',
          scope: 'subcard',
          toggleKey: 'session:bot-a:chat-1',
          toggle: { left: 50, top: 10, right: 150, bottom: 30 },
          reference: { left: 34, top: 50, right: 300, bottom: 90 },
          referenceLabel: '.thread.is-worker-linked'
        }
      ],
      returnTextHygiene: [
        {
          viewport: '420px',
          selector: '.pedido-mail-extra',
          label: 'span.pedido-mail-extra',
          text: 'hash 94b…',
          fullText: 'hash 94bca6b detalhe longo do retorno'
        }
      ]
    })
  )
  assert.equal(legacyInput.ok, true)
  const resultIds = legacyInput.results.map((item) => item.id)
  assert.equal(resultIds.includes('return-toggle-aligned-left'), false)
  assert.equal(resultIds.includes('return-text-hygiene'), false)
})
