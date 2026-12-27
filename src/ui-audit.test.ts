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

const EXPECTED_SCENARIO_IDS = [
  'clean-home-idle',
  'worker-plus-chat-running',
  'parallel-chat-running',
  'home-active-with-chart',
  'narrow-vs-wide',
  'light-theme-and-en',
  'drawer-item-insights',
  'bot-card-visibility'
]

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

test('fixtures: 8 cenários determinísticos, ids corretos, JSON puro e abaixo de 256 KiB', () => {
  const first = loadScenarios()
  const second = loadScenarios()

  assert.equal(NOW_ISO, '2026-12-23T15:00:00-03:00')
  assert.equal(NOW_MS, Date.parse(NOW_ISO))
  assert.equal(NARROW_WIDTH, 420)
  assert.equal(DRAWER_MID_WIDTH, 560)
  assert.equal(WIDE_WIDTH, 920)
  assert.equal(SNAPSHOT_BYTE_LIMIT, 262144)
  assert.deepEqual(first.map((scenario) => scenario.id), EXPECTED_SCENARIO_IDS)
  assert.notEqual(first, second)
  assert.deepEqual(
    JSON.parse(JSON.stringify(first)),
    JSON.parse(JSON.stringify(second))
  )
  assert.equal(BATTERY_IDS.length, 4)

  for (const scenario of first) {
    assert.equal(scenario.width, scenario.id === 'narrow-vs-wide' ? WIDE_WIDTH : NARROW_WIDTH)
    assert.equal(scenario.height, 900)
    assert.equal(scenario.narrowWidth, NARROW_WIDTH)
    assert.equal(scenario.wideWidth, WIDE_WIDTH)
    assert.equal(scenario.nowMs, NOW_MS)
    assert.ok(['dark', 'light'].includes(scenario.theme))
    assert.ok(['pt-BR', 'en'].includes(scenario.lang))
    assert.ok(Array.isArray(scenario.expectedBotIds) && scenario.expectedBotIds.length > 0)
    assert.ok(Array.isArray(scenario.checks) && scenario.checks.length > 0)
    assert.ok(getClickProbes(scenario.id).length > 0, `${scenario.id} sem cliques reais`)

    const serialized = JSON.stringify(scenario.snapshot)
    assert.equal(typeof serialized, 'string')
    assert.deepEqual(JSON.parse(serialized), scenario.snapshot)
    assertJsonPure(scenario.snapshot)
    const bytes = utf8ByteLength(serialized)
    assert.ok(bytes > 0 && bytes < SNAPSHOT_BYTE_LIMIT, `${scenario.id}: ${bytes} B`)
  }

  const workerScenario = first.find((scenario) => scenario.id === 'worker-plus-chat-running')
  const worker = workerScenario.snapshot.bots[0].activeWorkers.find(
    (entry) => entry.dispatchId === 'ctx_ui153_orca_dev_w2'
  )
  assert.ok(worker)
  assert.ok(notesEquivalent(worker.lastMessage, worker.progressHint))
  assert.equal(
    getClickProbes('worker-plus-chat-running').some((probe) => probe.id === 'worker2-toggle-final-open'),
    false
  )
  assert.equal(
    getClickProbes('worker-plus-chat-running').some((probe) =>
      String(probe.selector).includes('ctx_ui153_orca_dev_w2 .thread-toggle')
    ),
    false
  )
})

test('fixtures modularizadas: ids únicos, cenários não vazios/nulos e snapshots dentro do limite', () => {
  const scenarios = loadScenarios()
  assert.equal(scenarios.length, 8)
  assert.equal(new Set(scenarios.map((scenario) => scenario.id)).size, scenarios.length)
  assert.deepEqual(
    scenarios.map((scenario) => scenario.id),
    EXPECTED_SCENARIO_IDS
  )
  for (const scenario of scenarios) {
    assert.ok(scenario && typeof scenario === 'object', `${scenario.id} inválido`)
    assert.ok(scenario.title && scenario.purpose, `${scenario.id} vazio`)
    assert.ok(Array.isArray(scenario.checks) && scenario.checks.length > 0, `${scenario.id} sem checks`)
    const bytes = utf8ByteLength(JSON.stringify(scenario.snapshot))
    assert.ok(bytes <= SNAPSHOT_BYTE_LIMIT, `${scenario.id}: ${bytes} B`)
  }
})

test('fixtures: narrow-vs-wide cobre bots remotos universais e host-filter em 420/560/920', () => {
  const scenario = loadScenarios().find((entry) => entry.id === 'narrow-vs-wide')
  assert.ok(scenario)
  assert.deepEqual(scenario.geometryViewports, [420, 520, 560, WIDE_WIDTH])
  const remoteBots = scenario.snapshot.bots.filter((bot) => bot.hostKind === 'ssh')
  assert.ok(remoteBots.some((bot) => bot.hostEnvironment === 'remote-studio'))
  assert.ok(remoteBots.some((bot) => bot.hostEnvironment === 'eu-runner-long-environment-name'))
  assert.ok(remoteBots.some((bot) => !bot.hostEnvironment && !bot.hostDetail && !bot.hostId))
  assert.ok(scenario.checks.some((check) => check.id === 'host-filter-control'))
  assert.ok(scenario.checks.some((check) => check.id === 'host-filter-env-options'))
})

test('fixtures: drawer-item-insights cobre o Drawer redesenhado, checklist 1/2 e viewports 420/560/920', () => {
  const scenario = loadScenarios().find((entry) => entry.id === 'drawer-item-insights')
  assert.ok(scenario)
  assert.equal(scenario.width, NARROW_WIDTH)
  assert.deepEqual(scenario.drawerViewports, [NARROW_WIDTH, 440, 520, DRAWER_MID_WIDTH, WIDE_WIDTH])
  assertJsonPure(scenario.itemInsights)
  assertJsonPure(scenario.itemInsightsByNumber)

  const insights = scenario.itemInsights
  assert.equal(insights.itemNumber, 143)
  assert.equal(insights.found, true)
  assert.equal(insights.ownerBotName, 'Orca-Insights')
  assert.equal(insights.flow.hasHandoff, true)
  assert.equal(insights.flow.executorBotName, 'Orca-Dev')
  assert.equal(insights.handoffs.length, 1)
  assert.equal(insights.handoffs[0].targetBotName, 'Orca-Dev')
  assert.equal(insights.handoffs[0].workers.length, 2)
  assert.equal(insights.workers.total, 4)
  assert.equal(insights.workers.highContextCount, 1)
  assert.equal(insights.workers.items.length, 4)
  assert.ok(insights.workers.items.every((item) => item.workerLabel && item.cleanTitle && item.ordinal))
  assert.ok(
    insights.workers.items.some(
      (item) =>
        item.dispatchId === 'ctx_ui143_orca_insights_w2' &&
        item.peakContextTokens === 342_000 &&
        item.contextAlert === true
    )
  )
  assert.ok(
    insights.workers.items.some(
      (item) =>
        item.dispatchId === 'ctx_ui143_orca_insights_w4' &&
        item.peakContextTokens === 520_000 &&
        item.contextAlert === false
    )
  )
  assert.equal(insights.triage.found, false)
  assert.equal(insights.triage.hasFormalManifesto, false)
  assert.equal(insights.triage.detectedStagesCount, 3)
  assert.equal(insights.triage.detectedWorkersCount, 4)
  assert.ok(insights.skills.comparison.some((skill) => skill.status === 'read' && skill.truncated50k === true))
  assert.ok(insights.skills.comparison.some((skill) => skill.status === 'unread'))
  assert.ok(insights.skills.comparison.some((skill) => skill.status === 'extra' && skill.partial === true))
  assert.ok(
    insights.skills.comparison.every((skill) => !['grep', 'rg', 'Grep', 'RG'].includes(skill.name)),
    'skills não podem listar CLI falso-positivo'
  )
  assert.equal(insights.skills.longReads.length, 2)
  assert.ok(insights.skills.longReads.every((read) => read.outputBytes >= 32 * 1024))
  assert.ok(insights.skills.longReads.some((read) => read.truncated50k === true))
  assert.equal(insights.skills.longReads[0].count, 2)
  assert.deepEqual(insights.skills.longReads[0].sources, ['W#1', 'W#2'])
  assert.equal(insights.time.overlapsResolvedByUnion, true)
  assert.equal(insights.time.totalMs, 3_000_000)
  assert.equal(insights.time.executionDurationMs, 94 * 60_000)
  assert.equal(insights.time.toolActiveDurationMs, 45 * 60_000)
  assert.equal(insights.time.workersCompletedMs, 1_980_000)
  assert.equal(insights.time.inProgressMs, 720_000)
  assert.equal(insights.time.coordinationMs, 300_000)
  assert.deepEqual(insights.time.pendingPhases, ['validator', 'ci'])
  const buckets = Object.fromEntries(insights.time.buckets.map((bucket) => [bucket.key, bucket]))
  assert.equal(buckets.workers.ms, 1_980_000)
  assert.equal(buckets.inProgress.ms, 720_000)
  assert.equal(buckets.coordination.ms, 300_000)
  assert.equal(buckets.workers.pct, 66)
  assert.equal(buckets.inProgress.pct, 24)
  assert.equal(buckets.ci.unavailable, true)
  assert.equal(buckets.coordination.pct, 10)
  const bucketMsSum = insights.time.buckets.reduce((sum, bucket) => sum + (bucket.ms ?? 0), 0)
  const bucketPctSum = insights.time.buckets.reduce((sum, bucket) => sum + (bucket.pct ?? 0), 0)
  assert.equal(bucketMsSum, insights.time.totalMs, 'fatias devem cobrir 100% do tempo da janela')
  assert.ok(bucketMsSum <= insights.time.executionDurationMs, 'fatias não podem exceder effectiveMs')
  assert.ok(bucketPctSum <= 100 + INSIGHTS_TIME_SUM_TOLERANCE_PCT, 'percentuais não podem exceder 100%')

  const doneInsights = scenario.itemInsightsByNumber['172']
  assert.ok(doneInsights)
  assert.equal(doneInsights.itemNumber, 172)
  assert.equal(doneInsights.time.pendingPhases.includes('ci'), false, 'CI suprimido em item concluído/PR MERGED')
  assert.equal(doneInsights.time.pendingPhases.includes('validator'), true)
  assert.equal(doneInsights.time.toolActiveDurationMs, 3_000_000)
  assert.equal(doneInsights.time.executionDurationMs, 5_400_000)
  const doneBucketMsSum = doneInsights.time.buckets.reduce(
    (sum, bucket) => sum + (bucket.ms ?? 0),
    0
  )
  const donePctSum = doneInsights.time.buckets.reduce((sum, bucket) => sum + (bucket.pct ?? 0), 0)
  assert.equal(doneBucketMsSum, doneInsights.time.totalMs)
  assert.ok(doneBucketMsSum <= doneInsights.time.executionDurationMs)
  assert.ok(donePctSum <= 100 + INSIGHTS_TIME_SUM_TOLERANCE_PCT)

  const item = scenario.snapshot.items[0]
  assert.equal(scenario.snapshot.bots.length, 3)
  assert.ok(scenario.snapshot.bots.some((bot) => bot.id === 'bot-orca-validador'))
  assert.equal(item.number, 143)
  assert.equal(item.tasks.done, 1)
  assert.equal(item.tasks.total, 2)
  assert.equal(item.handoffTargetName, 'Orca-Dev')
  assert.equal(parseDoneMeans(item.doneMeans).intro, 'Entrega do Drawer (Onda 2):')
  assert.equal(parseDoneMeans(item.doneMeans).criteria.length, 3)
  assert.equal(item.usage.tokens.cacheRead, 17_900_000)
  assert.equal(item.usage.executionDurationMs, 94 * 60_000)
  assert.equal(item.usage.queueDurationMs, (17 * 60 + 8) * 60_000)
  assert.equal(item.usage.dispatches.ctx_ui143_orca_insights_w1.rounds.missCount, 1)
  assert.equal(item.usage.dispatches.ctx_ui143_orca_insights_w4.rounds.peakContext, 520_000)
  assert.equal(insights.time.executionDurationMs, 94 * 60_000)
  assert.equal(insights.time.queueDurationMs, (17 * 60 + 8) * 60_000)
  assert.equal(scenario.snapshot.assetsVersion, 's5-ui143')
  assert.equal(scenario.assets.assetsVersion, 's5-ui143')
  assert.equal(scenario.assets.bots['bot-orca-insights'].avatar, 'assets/bot-mascots/D1.svg')
  assert.ok(scenario.setup.clickAfterProbes.includes('[data-toggle-drawer-done="1"]'))
  assert.ok(scenario.setup.clickAfterProbes.includes('[data-toggle-drawer-audit="1"]'))
  assert.deepEqual(scenario.expectedBotIds, ['bot-orca-insights', 'bot-orca-dev', 'bot-orca-validador'])
  assert.ok(scenario.checks.some((check) => check.id === 'drawer-participants-cell'))
  assert.ok(scenario.checks.some((check) => check.id === 'drawer-exec-handoff-card'))
  assert.ok(scenario.checks.some((check) => check.id === 'drawer-exec-graph-validator-nodes'))
  assert.ok(scenario.checks.some((check) => check.id === 'drawer-insights-time-pending'))
  for (const id of [
    'drawer-exec-graph-chain',
    'drawer-exec-graph-gantt',
    'drawer-exec-graph-s5-root-avatar',
    'drawer-exec-graph-s5-handoff-avatar',
    'drawer-exec-graph-s5-validator-avatar',
    'drawer-meta-time-effective',
    'drawer-meta-time-queue'
  ]) {
    assert.ok(scenario.checks.some((check) => check.id === id), `check do Drawer ausente: ${id}`)
  }
  const secondaryCheckIds = scenario.checks.map((check) => check.id)
  assert.equal(secondaryCheckIds.includes('drawer-exec-graph-svg'), false)

  assertJsonPure(scenario.doneHistoryItems)
  assert.equal(scenario.doneHistoryItems.length, 2)
  assert.equal(scenario.doneHistoryItems[0].number, 172)
  assert.equal(scenario.doneHistoryItems[0].linkedPrState, 'MERGED')
  assert.equal(scenario.doneHistoryItems[0].linkedPrChecks, 'pending')
  assert.ok(scenario.doneHistoryItems[0].usage.delegatedSessions.length >= 3)
  assert.ok(Array.isArray(scenario.secondaryPhases) && scenario.secondaryPhases.length >= 3)
  const phaseCheckIds = scenario.secondaryPhases.flatMap((phase) => (phase.checks ?? []).map((check) => check.id))
  for (const id of [
    'finalizados-window-12h-active',
    'finalizados-no-30d',
    'finalizados-participants-stack',
    'finalizados-duration',
    'done-drawer-stepper-4-4',
    'done-drawer-pr-merged-ci',
    'done-drawer-exec-graph-delegated-ctx',
    'done-drawer-exec-graph-s5-avatars',
    'done-drawer-no-next-step',
    'done-drawer-no-proximo-passo',
    'done-drawer-no-live-badge',
    'done-drawer-no-ao-vivo',
    'done-drawer-validator-inspector',
    'done-drawer-validator-no-live'
  ]) {
    assert.ok(phaseCheckIds.includes(id), `check secundário ausente: ${id}`)
  }
  const listPhase = scenario.secondaryPhases.find((phase) => phase.id === 'drawer-list-validators')
  assert.ok(listPhase)
  assert.deepEqual(listPhase.clicks, ['.drawer [data-exec-view="list"]'])
  const listPhaseIds = (listPhase.checks ?? []).map((check) => check.id)
  assert.deepEqual(listPhaseIds, [
    'drawer-list-validator-r1',
    'drawer-list-validator-r2',
    'drawer-list-validator-no-worker-shortcut'
  ])
  assert.ok(scenario.checks.some((check) => check.id === 'drawer-exec-graph-worker-agent-icons'))
  assert.ok(scenario.checks.some((check) => check.id === 'drawer-exec-graph-worker-no-owner-avatar'))
  const workerIconCheck = scenario.checks.find((check) => check.id === 'drawer-exec-graph-worker-agent-icons')
  assert.equal(workerIconCheck.count, 4)
  assert.equal(workerIconCheck.attrIncludes.src, '../assets/agent-icons/opencode.png')
  assert.ok(getClickProbes('drawer-item-insights').some((probe) => probe.id === 'exec-graph-click-validator-r1'))
  const probes = getClickProbes('drawer-item-insights')
  const drawerProbe = probes.find((probe) => probe.kind === 'open-item-drawer')
  assert.ok(drawerProbe)
  assert.ok(drawerProbe.waitFor.includes('drawer-insights'))
  assert.equal(drawerProbe.expected.itemNumber, 143)
})

test('fixtures: bot-card-visibility cobre Opção A + Adendo + Opção B, anti-regressão e geometria 420/560/920', () => {
  const scenario = loadScenarios().find((entry) => entry.id === 'bot-card-visibility')
  assert.ok(scenario)
  assert.equal(scenario.width, NARROW_WIDTH)
  assert.deepEqual(scenario.geometryViewports, [420, 520, 560, WIDE_WIDTH])
  assert.deepEqual(scenario.visibilityGeometrySelectors, BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS)
  assert.deepEqual(BOT_CARD_VISIBILITY_GEOMETRY_VIEWPORTS, ['420px', '520px', '560px', '920px'])
  assert.ok(BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS.includes('.bot-delegation-toggle'))
  assert.ok(BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS.includes('.bot-delegation-dropdown'))
  assert.ok(BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS.includes('.thread-row-1 .thread-head-meta'))
  assert.ok(BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS.includes('.bot-chat-parent'))
  assert.ok(BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS.includes('.bot-chat-parent-main'))
  assert.ok(BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS.includes('.bot-chat-parent-tasks'))
  assert.ok(BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS.includes('.bot-chat-parent-tasks-summary'))
  assert.equal(BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS.includes('.task-checklist-slot.bot-chat-tasks-aligned'), false)
  assert.deepEqual(scenario.expectedBotIds, [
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
  ])

  const checkIds = scenario.checks.map((check) => check.id)
  for (const id of [
    'global-no-clean-home-class',
    'recent-idle-toggle',
    'recent-idle-header',
    'recent-idle-home-zero',
    'recent-idle-no-worker-or-delegation',
    'recent-idle-no-main-chat-row',
    'recent-idle-no-clean-legacy',
    'chat-active-pill',
    'chat-no-scope-pill',
    'chat-active-row-blue',
    'chat-home-collapsed-zero',
    'chat-no-worker-lines',
    'worker-pill',
    'worker-header-no-ativo-agora',
    'worker-no-scope-pill',
    'worker-home-collapsed-zero',
    'worker-sub-line',
    'worker-sub-line-no-duplicate',
    'worker-sub-line-no-green-st-work',
    'worker-sub-tag',
    'worker-miss-suppressed',
    'worker-no-delegation',
    'home-active-pills',
    'home-active-no-scope-pill',
    'home-active-expanded',
    'home-active-readout',
    'home-active-worker-sub-line',
    'home-active-worker-no-duplicate-sub-line',
    'home-active-worker-no-green-st-work',
    'delegation-pill',
    'delegation-arrow',
    'delegation-target',
    'delegation-live-short',
    'delegation-chevron',
    'delegation-dropdown-below-head',
    'delegation-no-legacy-banner',
    'delegation-avatar',
    'delegation-avatar-neutral-dot',
    'delegation-avatar-no-colored-dot',
    'delegation-dedup-single-entry',
    'delegation-dedup-single-live-line',
    'delegation-live-status-worker',
    'multi-delegation-handoff-chat-status',
    'multi-delegation-worker-status',
    'multi-delegation-live-line-tone-chat',
    'delegation-target-no-slot',
    'delegation-no-clean-legacy',
    'recent-pedido-long-ellipsis',
    'home-active-pedido-short-no-ellipsis',
    'worker-thread-chart-collapsed',
    'multi-delegation-pill',
    'multi-delegation-avatars',
    'multi-delegation-entries',
    'multi-delegation-handoff-chat-line',
    'multi-target-b-no-delegation',
    'local-delegation-dot-active',
    'local-delegation-pill',
    'local-delegation-dropdown-closed',
    'clean-tree-healthy-child-completed',
    'clean-tree-healthy-child-single-dot',
    'clean-tree-healthy-child-l1-worker-status',
    'clean-tree-healthy-child-no-waiting-badge',
    'worker-l1-no-item-status-or-legacy-badges',
    'handoff-parent-tasks-slot'
  ]) {
    assert.ok(checkIds.includes(id), `check ausente: ${id}`)
  }
  const cleanLegacy = scenario.checks.find((check) => check.id === 'recent-idle-no-clean-legacy')
  assert.ok(cleanLegacy)
  for (const term of ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']) {
    assert.ok(cleanLegacy.textNotIncludes.includes(term), term)
  }
  const noChannels = scenario.checks.find((check) => check.id === 'recent-idle-no-worker-or-delegation')
  assert.ok(noChannels)
  assert.equal(noChannels.maxCount, 0)
  assert.ok(noChannels.selector.includes('.bot-worker-lines'))
  assert.ok(noChannels.selector.includes('.bot-delegation-pill-slot'))
  assert.ok(noChannels.selector.includes('.bot-delegation-toggle'))
  assert.ok(noChannels.selector.includes('.bot-delegation-dropdown-slot'))

  const bots = Object.fromEntries(scenario.snapshot.bots.map((bot) => [bot.id, bot]))
  assert.equal(bots['bot-vis-recent'].recentNonHomeChat.isRunning, false)
  assert.equal(bots['bot-vis-recent'].recentNonHomeChat.isActive, false)
  assert.equal(bots['bot-vis-chat'].recentNonHomeChat.isRunning, true)
  assert.equal(bots['bot-vis-chat'].activeWorkers.length, 0)
  assert.equal(bots['bot-vis-worker'].modelContextLimit, 1_048_576)
  assert.equal(bots['bot-vis-worker'].activeWorkers.length, 1)
  assert.notEqual(bots['bot-vis-worker'].activeWorkers[0].kind, 'session')
  assert.equal(bots['bot-vis-worker'].activeWorkers[0].dispatchId.startsWith('session:'), false)
  assert.ok(
    bots['bot-vis-home-active'].activeWorkers.some(
      (worker) => worker.kind === 'session' && worker.homeChat === true && worker.state === 'working'
    )
  )
  assert.ok(
    bots['bot-vis-home-active'].activeWorkers.some(
      (worker) => worker.kind !== 'session' && worker.state === 'working'
    )
  )
  assert.equal(bots['bot-vis-delegation'].activeWorkers.length, 0)
  assert.equal(bots['bot-vis-delegation'].liveState, 'working')
  assert.equal(scenario.snapshot.items.length, 6)
  assert.equal(scenario.snapshot.items[0].number, 160)
  assert.equal(scenario.snapshot.items[0].assigneeBotName, 'Alvo-Entrega')
  assert.deepEqual(
    scenario.snapshot.items.slice(1).map((item) => item.number),
    [101, 102, 161, 173, 177]
  )
  assert.equal(scenario.snapshot.items[4].status, 'waiting')
  assert.equal(scenario.snapshot.items[5].status, 'waiting')
  assert.ok(bots['bot-vis-retorno'].activeWorkers.some((worker) => worker.kind === 'session'))
  const retornoDone = bots['bot-vis-retorno'].activeWorkers.find(
    (worker) => worker.dispatchId === 'ctx_ui177_done'
  )
  assert.ok(retornoDone)
  assert.equal(retornoDone.handle, 'structworker_e1770001-0000-4000-8000-000000000001')
  assert.equal(retornoDone.itemNumber, 177)
  assert.equal(
    scenario.checks.some((check) => check.id === 'retorno-worker-concluded-l1'),
    true
  )
  assert.equal(scenario.snapshot.edges.length, 7)
  assert.ok(scenario.snapshot.edges.some((edge) => edge.kind === 'worker-delegation' && edge.active === true))

  const probes = getClickProbes('bot-card-visibility')
  assert.ok(probes.some((probe) => probe.id === 'active-chat-open-bot' && probe.kind === 'open-bot'))
  assert.ok(probes.some((probe) => probe.id === 'recent-idle-bot-home-name' && probe.kind === 'bot-home-name'))
  assert.ok(probes.some((probe) => probe.id === 'activity-head-no-action' && probe.kind === 'static'))
  assert.equal(/xeon/i.test(JSON.stringify(scenario)), false)
})

test('mosaico: 8 cenários separados em linhas dentro de 1800px com scorecard legível', () => {
  const scenarios = loadScenarios().map((scenario) => ({
    ...scenario,
    ok: true,
    snapshotBytes: 12_345
  }))
  const { usableWidth, rows } = planMosaicRows(scenarios)
  assert.equal(usableWidth, MOSAIC_WIDTH - 32)
  assert.deepEqual(
    rows.map((row) => row.indices),
    [
      [0, 1, 2, 3],
      [4, 5],
      [6, 7]
    ]
  )
  for (const row of rows) {
    const panelsWidth =
      row.indices.reduce((sum, index) => sum + scenarios[index].width + 16, 0) +
      Math.max(0, row.indices.length - 1) * 8
    const total =
      panelsWidth + (row.scorecardWidth !== null ? 8 + row.scorecardWidth : 0)
    assert.ok(total <= usableWidth, `linha estoura ${usableWidth}px: ${total}`)
  }
  const scorecardRow = rows.find((row) => row.scorecardWidth !== null)
  assert.ok(scorecardRow)
  assert.ok(scorecardRow!.scorecardWidth! >= 320)
  assert.equal(scorecardRow!.indices.includes(6), true)

  const report = {
    ok: true,
    generatedAtMs: NOW_MS,
    durationMs: 1000,
    totals: { ok: 8, scenarios: 8 },
    batteries: {},
    warnings: [],
    scenarios
  }
  const screenshots = Object.fromEntries(
    scenarios.map((scenario) => [
      scenario.id,
      { dataUrl: 'data:image/png;base64,', width: scenario.width, height: scenario.height }
    ])
  )
  const html = buildMosaicHtml({ report, screenshots, generatedAtMs: NOW_MS })
  const rowChunks = html.split('<div class="row">').slice(1)
  assert.equal(rowChunks.length, 3)
  for (const chunk of rowChunks) {
    const panelCount = (chunk.match(/<section class="panel">/g) ?? []).length
    assert.ok(panelCount <= 4, `linha com ${panelCount} painéis`)
  }
  const narrowedRow = rowChunks.find((chunk) => chunk.includes('#5 narrow-vs-wide'))
  assert.ok(narrowedRow)
  assert.equal(narrowedRow!.includes('drawer-item-insights'), false)
  assert.equal(narrowedRow!.includes('class="scorecard"'), false)
  const drawerRow = rowChunks.find((chunk) => chunk.includes('drawer-item-insights'))
  assert.ok(drawerRow)
  assert.ok(drawerRow!.includes('class="scorecard"'))
})

test('anti-duplication: Home limpa/Clean Home em card falha (rótulo deve ser ausente)', () => {
  const pt = evaluateAntiDuplication({
    cards: [{ botId: 'bot-a', text: 'Home limpa · Home limpa', activeChatIds: [], secondaryChatIds: [] }],
    dropdowns: []
  })
  assert.equal(pt.ok, false)
  assert.equal(pt.results.find((result) => result.id === 'clean-home-absent').ok, false)

  const en = evaluateAntiDuplication({
    cards: [{ botId: 'bot-b', text: 'Clean Home · Clean Home', activeChatIds: [], secondaryChatIds: [] }],
    dropdowns: []
  })
  assert.equal(en.ok, false)
  assert.equal(countOccurrences('Clean Home Clean Home', 'Clean Home'), 2)
})

test('anti-duplication: .bot-clean-home, tooltip pós-/clear e card ocioso com canais vivos falham', () => {
  const legacyClass = evaluateAntiDuplication({
    cards: [{ botId: 'bot-clean-class', text: 'ctx 0 / 1M', cleanHomeClassCount: 1 }],
    dropdowns: []
  })
  assert.equal(legacyClass.ok, false)
  assert.equal(legacyClass.results.find((result) => result.id === 'clean-home-absent').ok, false)

  const legacyTooltip = evaluateAntiDuplication({
    cards: [{ botId: 'bot-tooltip', text: 'ctx 0 / 1M', cleanHomeTooltipCount: 1, legacyClearHintCount: 1 }],
    dropdowns: []
  })
  assert.equal(legacyTooltip.ok, false)
  assert.equal(legacyTooltip.results.find((result) => result.id === 'clean-home-absent').ok, false)

  const idleWorkerLines = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-idle-worker',
        text: 'Home · há 30m (inativa)',
        activityTone: 'idle',
        workerLines: 1,
        delegationSlots: 0
      }
    ],
    dropdowns: []
  })
  assert.equal(idleWorkerLines.ok, false)
  assert.equal(idleWorkerLines.results.find((result) => result.id === 'idle-card-no-live-channels').ok, false)

  const idleEmptyDelegation = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-idle-delegation',
        text: 'Home · há 30m (inativa)',
        activityTone: 'idle',
        workerLines: 0,
        delegationSlots: 1,
        hasDelegationPill: false
      }
    ],
    dropdowns: []
  })
  assert.equal(idleEmptyDelegation.ok, false)
  assert.equal(idleEmptyDelegation.results.find((result) => result.id === 'idle-card-no-live-channels').ok, false)

  const idleDelegationSender = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-idle-sender',
        text: '↗ Alvo · ⚡ 1w ▾',
        activityTone: 'idle',
        workerLines: 0,
        delegationSlots: 1,
        hasDelegationPill: true
      }
    ],
    dropdowns: []
  })
  assert.equal(idleDelegationSender.ok, true)

  const idleClean = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-idle-clean',
        text: 'Home · há 30m (inativa) Home · ctx 0 / 1M',
        activityTone: 'idle',
        workerLines: 0,
        delegationSlots: 0
      }
    ],
    dropdowns: []
  })
  assert.equal(idleClean.ok, true)
  assert.ok(idleClean.results.every((result) => result.ok))
})

test('anti-duplication: chat paralelo duplicado em .threads e .bot-secondary-chat-row falha', () => {
  const result = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-b',
        text: 'ctx 0 / 1M',
        activeChatIds: ['chat-paralelo-1'],
        secondaryChatIds: ['chat-paralelo-1']
      }
    ],
    dropdowns: []
  })
  assert.equal(result.ok, false)
  assert.equal(result.results.find((item) => item.id === 'parallel-chat-not-duplicated').ok, false)
  assert.deepEqual(result.issues[0].chatIds, ['chat-paralelo-1'])
})

test('anti-duplication: Última mensagem e Progresso equivalentes/prefixo no mesmo dropdown falham', () => {
  const message = 'Implementando o servidor local do harness de UI Audit com fixtures determinísticas'
  const progress = 'Implementando o servidor local do harness de UI Audit'
  const result = evaluateAntiDuplication({
    cards: [],
    dropdowns: [{ dispatchId: 'ctx_w2', open: true, messageText: message, progressText: progress }]
  })
  assert.equal(result.ok, false)
  assert.equal(result.results.find((item) => item.id === 'worker-notes-deduplicated').ok, false)
  assert.ok(notesEquivalent('Texto  com   reticências...', 'texto com reticências …'))
  assert.ok(normalizeNoteText('Algo ... feito').includes('algo feito'))
  assert.equal(notesEquivalent('Mensagem distinta', 'Outro progresso'), false)

  const ignoredClosed = evaluateAntiDuplication({
    cards: [],
    dropdowns: [{ dispatchId: 'ctx_w2', open: false, messageText: message, progressText: progress }]
  })
  assert.equal(ignoredClosed.ok, true)
})

test('anti-duplication: caso positivo limpo retorna PASS', () => {
  const result = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-ok',
        text: 'ctx 0 / 1M',
        activeChatIds: ['chat-running'],
        secondaryChatIds: ['chat-ended']
      }
    ],
    dropdowns: [{ dispatchId: 'ctx_ok', open: true, messageText: 'Mensagem real', progressText: null }]
  })
  assert.equal(result.ok, true)
  assert.ok(result.results.every((item) => item.ok))
})

test('anti-duplication: worker ativo em .thread e .bot-worker-sub-line ao mesmo tempo falha', () => {
  const result = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-dup-worker',
        text: '⚡ 1 worker ativo',
        activityTone: 'worker',
        activityPillCount: 1,
        workerThreadDispatchIds: ['ctx_dup'],
        workerSubLineDispatchIds: ['ctx_dup']
      }
    ],
    dropdowns: []
  })
  assert.equal(result.ok, false)
  assert.equal(result.results.find((item) => item.id === 'worker-not-duplicated').ok, false)
  assert.ok(result.issues.some((issue) => issue.rule === 'worker-not-duplicated'))
})

test('Item 179 anti-duplication: Tarefas do chat-pai duplicadas abaixo dos workers ou fora da barra-pai falham', () => {
  const duplicated = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-parent-dup',
        text: 'Tarefas 1/3',
        parentTasksDuplicates: ['session:bot-parent-dup:chat-1']
      }
    ],
    dropdowns: []
  })
  assert.equal(duplicated.ok, false)
  assert.equal(duplicated.results.find((item) => item.id === 'parent-tasks-not-duplicated').ok, false)
  assert.ok(duplicated.issues.some((issue) => issue.rule === 'parent-tasks-not-duplicated'))

  const clean = evaluateAntiDuplication({
    cards: [{ botId: 'bot-parent-ok', text: 'Tarefas 1/3', parentTasksDuplicates: [] }],
    dropdowns: []
  })
  assert.equal(clean.ok, true)
  assert.equal(clean.results.find((item) => item.id === 'parent-tasks-not-duplicated').ok, true)
})

test('anti-duplication: tom azul do chat filho ativo e verde saudável do worker ativo são obrigatórios', () => {
  const wrongChat = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-chat-wrong',
        text: '● Novo chat ativo',
        activityTone: 'chat',
        activityPillCount: 1,
        sessionThreads: [
          {
            threadKey: 'session:bot-chat-wrong:chat-1',
            threadClass: 'thread st-work session',
            stateClass: 'pill thread-state st-work',
            stateText: '● Executando · 2m'
          }
        ]
      }
    ],
    dropdowns: []
  })
  assert.equal(wrongChat.ok, false)
  assert.equal(wrongChat.results.find((item) => item.id === 'active-thread-tone').ok, false)
  assert.ok(wrongChat.issues.some((issue) => issue.rule === 'active-chat-thread-tone'))

  const rightChat = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-chat-ok',
        text: '● Novo chat ativo',
        activityTone: 'chat',
        activityPillCount: 1,
        sessionThreads: [
          {
            threadKey: 'session:bot-chat-ok:chat-1',
            threadClass: 'thread st-chat-active session is-chat-active',
            stateClass: 'bot-secondary-chat-state bot-secondary-chat-time is-chat-active',
            stateText: '· agora'
          }
        ]
      }
    ],
    dropdowns: []
  })
  assert.equal(rightChat.ok, true)

  const wrongWorker = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-worker-wrong',
        text: '⚡ 1 worker ativo',
        activityTone: 'worker',
        activityPillCount: 1,
        workerThreads: [
          {
            dispatchId: 'ctx_wrong',
            threadClass: 'thread st-work',
            stateClass: 'pill thread-state st-work',
            stateText: '● Executando · 1m',
            tagText: ''
          }
        ]
      }
    ],
    dropdowns: []
  })
  assert.equal(wrongWorker.ok, false)
  assert.ok(wrongWorker.issues.some((issue) => issue.rule === 'active-worker-thread-tone'))

  const rightWorker = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-worker-ok',
        text: '⚡ 1 worker ativo',
        activityTone: 'worker',
        activityPillCount: 1,
        workerThreads: [
          {
            dispatchId: 'ctx_ok',
            threadClass: 'thread st-worker-active is-worker-active',
            stateClass: 'pill thread-state st-worker-active',
            stateText: '● rodando · 1m',
            tagText: '⚡ WORKER'
          }
        ]
      }
    ],
    dropdowns: []
  })
  assert.equal(rightWorker.ok, true)
})

test('anti-duplication: botScopePill/ativo agora duplicado no cabeçalho ativo ou contraditório no ocioso falha', () => {
  const duplicatedHeader = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-header-dup',
        text: '⚡ 1 worker ativo ativo agora 1 worker ativo',
        activityTone: 'worker',
        activityPillCount: 1,
        activityHeadText: '⚡ 1 worker ativo ativo agora',
        scopePillCount: 1
      }
    ],
    dropdowns: []
  })
  assert.equal(duplicatedHeader.ok, false)
  assert.equal(duplicatedHeader.results.find((item) => item.id === 'header-scope-not-duplicated').ok, false)
  assert.ok(duplicatedHeader.issues.some((issue) => issue.rule === 'header-scope-not-duplicated'))

  const idleContradiction = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-idle-wrong',
        text: 'Home · há 19h (inativa) 1 worker ativo',
        activityTone: 'idle',
        activityPillCount: 0,
        scopePillCount: 0
      }
    ],
    dropdowns: []
  })
  assert.equal(idleContradiction.ok, false)
  assert.ok(idleContradiction.issues.some((issue) => issue.rule === 'header-scope-not-duplicated'))

  const clean = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-header-ok',
        text: 'Home · há 19h (inativa)',
        activityTone: 'idle',
        activityPillCount: 0,
        activityHeadText: 'Home · há 19h (inativa)',
        scopePillCount: 0
      }
    ],
    dropdowns: []
  })
  assert.equal(clean.ok, true)
})

test('anti-duplication: Item 178 Drawer sem preview duplicado, sem parcial falso, tokens espaçados, grafo real e Base + Δ sem lavanda', () => {
  const cleanDrawer = {
    open: true,
    doneExpanded: true,
    doneText: 'Pronto quando (3 critérios) 1 Critério A 2 Critério B 3 Critério C',
    previewCount: 0,
    nextBannerPresent: true,
    nextBannerInsideDone: false,
    runningStatus: true,
    liveTelemetryCount: 2,
    partialTelemetryCount: 0,
    metaHasPartialUsage: false,
    inspectorTokens: [{ text: '↑ 45,2k · ↻ 109,0k · ↓ 2,9k · 3 rodadas', segments: ['↑ 45,2k', '↻ 109,0k', '↓ 2,9k', '3 rodadas'] }],
    graphNodes: [{ id: 'validator:sess-v1', kind: 'validator' }],
    graphEdges: [{ id: 'worker:w1->validator:sess-v1', kind: 'validation' }]
  }
  const clean = evaluateAntiDuplication({
    cards: [],
    dropdowns: [],
    drawer: cleanDrawer,
    baseDelta: [
      { selector: '.bot-seg-base', backgroundColor: 'rgb(120, 120, 120)' },
      { selector: '.bot-seg-delta', backgroundColor: 'rgb(34, 197, 94)' }
    ]
  })
  assert.equal(clean.ok, true)
  for (const id of [
    'drawer-done-no-duplicate',
    'drawer-running-no-false-partial',
    'inspector-token-spacing',
    'base-delta-no-lavender',
    'exec-graph-real-chain'
  ]) {
    assert.ok(clean.results.some((result) => result.id === id && result.ok), `regra ausente: ${id}`)
  }

  const previewDuplicate = evaluateAntiDuplication({
    drawer: { ...cleanDrawer, previewCount: 1 },
    baseDelta: []
  })
  assert.equal(previewDuplicate.ok, false)
  assert.equal(previewDuplicate.results.find((result) => result.id === 'drawer-done-no-duplicate').ok, false)

  const nextInsideDone = evaluateAntiDuplication({
    drawer: { ...cleanDrawer, doneText: 'Pronto quando Próximo passo rodar estágio' },
    baseDelta: []
  })
  assert.equal(nextInsideDone.ok, false)

  const falsePartial = evaluateAntiDuplication({
    drawer: { ...cleanDrawer, partialTelemetryCount: 1, metaHasPartialUsage: true },
    baseDelta: []
  })
  assert.equal(falsePartial.ok, false)
  assert.ok(falsePartial.issues.some((issue) => issue.rule === 'drawer-running-no-false-partial'))

  const gluedTokens = evaluateAntiDuplication({
    drawer: {
      ...cleanDrawer,
      inspectorTokens: [{ text: '↻109,0k ↓2,9k', segments: ['↻109,0k', '↓2,9k'] }]
    },
    baseDelta: []
  })
  assert.equal(gluedTokens.ok, false)
  assert.ok(gluedTokens.issues.some((issue) => issue.rule === 'inspector-token-spacing'))

  const lavender = evaluateAntiDuplication({
    drawer: cleanDrawer,
    baseDelta: [{ selector: '.rr-bar', backgroundColor: 'rgb(179, 155, 250)' }]
  })
  assert.equal(lavender.ok, false)
  assert.ok(lavender.issues.some((issue) => issue.rule === 'base-delta-no-lavender'))

  const orphanValidator = evaluateAntiDuplication({
    drawer: { ...cleanDrawer, graphEdges: [{ id: 'worker:w1->worker:w2', kind: 'delegation' }] },
    baseDelta: []
  })
  assert.equal(orphanValidator.ok, false)
  assert.ok(orphanValidator.issues.some((issue) => issue.rule === 'exec-graph-real-chain'))
})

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

test('css-geometry: cursor text/default em clicável falha e exige pointer', () => {
  for (const cursor of ['text', 'default', 'auto']) {
    const result = evaluateCssGeometry(
      geometryInput({
        clickableCursors: [{ viewport: '420px', selector: '.thread-title-link', label: 'button', cursor }]
      })
    )
    assert.equal(result.ok, false, `cursor ${cursor} deveria falhar`)
    assert.equal(result.results.find((item) => item.id === 'clickable-cursor').ok, false)
  }
})

test('css-geometry: qualquer lado dashed em card/chat falha', () => {
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const sides = { top: 'solid', right: 'solid', bottom: 'solid', left: 'solid', [side]: 'dashed' }
    const result = evaluateCssGeometry(
      geometryInput({
        dashedBorders: [{ viewport: '420px', selector: '.bot-card', label: 'div.bot-card', sides }]
      })
    )
    assert.equal(result.ok, false, `dashed em ${side} deveria falhar`)
    assert.equal(result.results.find((item) => item.id === 'no-dashed-borders').ok, false)
  }
})

test('css-geometry: overflow horizontal > clientWidth + 2 falha em 420px e 920px', () => {
  const fine = evaluateCssGeometry(
    geometryInput({ overflow: [{ viewport: '420px', clientWidth: 420, scrollWidth: 422 }] })
  )
  assert.equal(fine.ok, true)

  const overflow420 = evaluateCssGeometry(
    geometryInput({ overflow: [{ viewport: '420px', clientWidth: 420, scrollWidth: 423 }] })
  )
  assert.equal(overflow420.ok, false)
  assert.equal(overflow420.results.find((item) => item.id === 'no-horizontal-overflow').ok, false)

  const overflow920 = evaluateCssGeometry(
    geometryInput({
      overflow: [
        { viewport: '920px', clientWidth: 900, scrollWidth: 903 },
        { viewport: '420px', clientWidth: 420, scrollWidth: 420 }
      ]
    })
  )
  assert.equal(overflow920.ok, false)
  assert.ok(overflow920.issues.some((issue) => issue.message.includes('[920px]')))
})

test('css-geometry: colisão geométrica > 1px entre irmãos falha e absolute é ignorado', () => {
  const colliding = evaluateCssGeometry(
    geometryInput({
      siblingGroups: [
        {
          viewport: '920px',
          group: 'thread-head:b1:t1',
          items: [
            { label: 'a', position: 'static', rect: { left: 0, top: 0, right: 100, bottom: 40 } },
            { label: 'b', position: 'static', rect: { left: 90, top: 10, right: 180, bottom: 50 } }
          ]
        }
      ]
    })
  )
  assert.equal(colliding.ok, false)
  assert.equal(colliding.results.find((item) => item.id === 'no-sibling-collision').ok, false)

  const almostTouching = evaluateCssGeometry(
    geometryInput({
      siblingGroups: [
        {
          viewport: '420px',
          group: 'bot-head:b1',
          items: [
            { label: 'a', position: 'static', rect: { left: 0, top: 0, right: 100, bottom: 40 } },
            { label: 'b', position: 'static', rect: { left: 99, top: 0, right: 200, bottom: 40 } }
          ]
        }
      ]
    })
  )
  assert.equal(almostTouching.ok, true)

  const decorativeAbsolute = evaluateCssGeometry(
    geometryInput({
      siblingGroups: [
        {
          viewport: '420px',
          group: 'bot-head:b1',
          items: [
            { label: 'a', position: 'static', rect: { left: 0, top: 0, right: 100, bottom: 40 } },
            { label: 'dot', position: 'absolute', rect: { left: 50, top: 5, right: 70, bottom: 25 } }
          ]
        }
      ]
    })
  )
  assert.equal(decorativeAbsolute.ok, true)
})

test('css-geometry: status e item de .pipe-row sem sobreposição em 420/560/920 e falha quando badge invade ITEM', () => {
  const clean = evaluateCssGeometry(
    geometryInput({
      pipeRows: [
        {
          viewport: '420px',
          rowKey: 'local:bot-a:302',
          badge: { left: 7, top: 5, right: 114, bottom: 21 },
          item: { left: 135, top: 5, right: 260, bottom: 21 }
        },
        {
          viewport: '920px',
          rowKey: 'local:bot-b:402',
          badge: { left: 7, top: 5, right: 114, bottom: 21 },
          item: { left: 135, top: 5, right: 300, bottom: 21 }
        }
      ]
    })
  )
  assert.equal(clean.ok, true)
  assert.equal(clean.results.find((item) => item.id === 'pipe-row-status-item-no-overlap').ok, true)

  for (const viewport of ['420px', '560px', '920px']) {
    const colliding = evaluateCssGeometry(
      geometryInput({
        pipeRows: [
          {
            viewport,
            rowKey: 'local:bot-a:302',
            badge: { left: 7, top: 5, right: 128, bottom: 21 },
            item: { left: 89, top: 5, right: 240, bottom: 21 }
          }
        ]
      })
    )
    assert.equal(colliding.ok, false, `colisão em ${viewport} deveria falhar`)
    assert.equal(colliding.results.find((item) => item.id === 'pipe-row-status-item-no-overlap').ok, false)
    assert.ok(colliding.issues.some((issue) => issue.rule === 'pipe-row-status-item-overlap'))
  }
})

test('css-geometry: caso positivo limpo retorna PASS', () => {
  const result = evaluateCssGeometry(geometryInput())
  assert.equal(result.ok, true)
  assert.equal(result.results.length, 13)
  assert.ok(result.results.every((item) => item.ok))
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

test('css-geometry: ícone do motor e Worker #N estáticos falham se virarem clicáveis', () => {
  assert.deepEqual(STATIC_CONTROL_SELECTORS, ['.worker-icon', '.thread-worker-name'])
  const clean = evaluateCssGeometry(
    geometryInput({
      staticControls: [
        { viewport: '420px', selector: '.worker-icon', label: 'img.worker-icon', tagName: 'IMG', cursor: 'default', interactive: false },
        { viewport: '420px', selector: '.thread-worker-name', label: 'span.thread-worker-name', tagName: 'SPAN', cursor: 'auto', interactive: false }
      ]
    })
  )
  assert.equal(clean.ok, true)
  assert.equal(clean.results.find((item) => item.id === 'static-not-clickable').ok, true)

  for (const entry of [
    { viewport: '420px', selector: '.worker-icon', label: 'button.worker-icon', tagName: 'BUTTON', cursor: 'pointer', interactive: true },
    { viewport: '420px', selector: '.thread-worker-name', label: 'button.thread-worker-name', tagName: 'BUTTON', cursor: 'pointer', interactive: true },
    { viewport: '420px', selector: '.worker-icon', label: 'img.worker-icon', tagName: 'IMG', cursor: 'pointer', interactive: false }
  ]) {
    const result = evaluateCssGeometry(geometryInput({ staticControls: [entry] }))
    assert.equal(result.ok, false)
    assert.equal(result.results.find((item) => item.id === 'static-not-clickable').ok, false)
    assert.ok(result.issues.some((issue) => issue.rule === 'static-not-clickable'))
  }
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

test('fixtures item 158: chat de origem com remetente, fallback discreto, estáticos e i18n', () => {
  const scenarios = loadScenarios()
  const clean = scenarios.find((scenario) => scenario.id === 'clean-home-idle')
  const cleanChat = clean.snapshot.bots.find((bot) => bot.id === 'bot-chefe-entrega').recentNonHomeChat
  assert.equal(cleanChat.title, 'Auditor-Noturno: Revisar checklist de deploy')
  assert.ok(clean.checks.some((check) => check.id === 'ended-parallel-chat-sender-avatar'))
  assert.ok(clean.checks.some((check) => check.id === 'ended-parallel-chat-link'))
  assert.ok(clean.checks.some((check) => check.id === 'no-redundant-open-button'))
  assert.ok(clean.checks.some((check) => check.id === 'ended-parallel-chat-origin-link'))
  const cleanProbes = getClickProbes('clean-home-idle')
  for (const id of ['ended-chat-title-open-bot', 'ended-chat-clean-title-open-bot', 'ended-chat-pill-open-bot']) {
    const probe = cleanProbes.find((entry) => entry.id === id)
    assert.ok(probe, id)
    assert.equal(probe.expected.botId, 'bot-chefe-entrega')
    assert.equal(probe.expected.chatId, 'a1530001-0000-4000-8000-000000000002')
    assert.equal(probe.expected.exclusive, true)
  }
  for (const id of ['ended-chat-origin-open-bot', 'ended-chat-origin-avatar-open-bot', 'ended-chat-origin-avatar-ring-open-bot']) {
    const probe = cleanProbes.find((entry) => entry.id === id)
    assert.ok(probe, id)
    assert.equal(probe.expected.botId, 'bot-auditor-noturno')
    assert.equal(probe.expected.chatId, 'a1530001-0000-4000-8000-000000000009')
    assert.equal(probe.expected.exclusive, true)
  }

  const workerScenario = scenarios.find((scenario) => scenario.id === 'worker-plus-chat-running')
  assert.ok(workerScenario.checks.some((check) => check.id === 'worker2-static-controls-not-clickable'))
  assert.ok(workerScenario.checks.some((check) => check.id === 'session-subcard-open-button-absent'))
  const workerProbes = getClickProbes('worker-plus-chat-running')
  assert.equal(workerProbes.filter((probe) => probe.kind === 'static').length, 2)
  assert.ok(workerProbes.some((probe) => probe.id === 'worker2-title-closed' && probe.kind === 'open-workspace'))
  assert.ok(workerProbes.some((probe) => probe.id === 'worker2-copy-dispatch' && probe.kind === 'copy'))

  const activeChart = scenarios.find((scenario) => scenario.id === 'home-active-with-chart')
  assert.ok(activeChart.checks.some((check) => check.id === 'old-ended-chat-fallback-avatar'))
  assert.ok(activeChart.checks.some((check) => check.id === 'old-ended-chat-link-no-sender'))

  const wide = scenarios.find((scenario) => scenario.id === 'narrow-vs-wide')
  const integrador = wide.snapshot.bots.find((bot) => bot.id === 'bot-integrador-api')
  assert.equal(integrador.activeWorkers[0].title, 'Arquiteto-Cloud: Validar contrato da API v2')
  assert.ok(wide.checks.some((check) => check.id === 'integrador-running-chat-avatar'))
  assert.ok(wide.checks.some((check) => check.id === 'arquiteto-worker-title-session'))
  assert.ok(wide.checks.some((check) => check.id === 'arquiteto-worker-static-controls'))
  assert.ok(wide.checks.some((check) => check.id === 'arquiteto-worker-sub-line' && check.selector.includes('.is-worker-active')))
  assert.ok(wide.checks.some((check) => check.id === 'integrador-running-chat-blue' && check.selector.includes('.is-chat-active')))

  const english = scenarios.find((scenario) => scenario.id === 'light-theme-and-en')
  const releaseChat = english.snapshot.bots.find((bot) => bot.id === 'bot-release-captain').recentNonHomeChat
  assert.equal(releaseChat.title, 'Platform Dev: Post-release checklist follow-up')
  assert.ok(english.checks.some((check) => check.id === 'release-ended-chat-sent-by-en'))
  assert.ok(english.checks.some((check) => check.id === 'release-ended-chat-clean-title-en'))
  assert.ok(english.checks.some((check) => check.id === 'platform-ended-chat-fallback-avatar-en'))
  assert.ok(english.checks.some((check) => check.id === 'platform-worker-active-green' && check.selector.includes('.is-worker-active')))
  assert.ok(english.checks.some((check) => check.id === 'validator-running-chat-blue' && check.selector.includes('.is-chat-active')))
})

test('Item 176 fixtures: sem pill textual Handoff legada, clique de origem no avatar e geometria 420/520/560', () => {
  const scenarios = loadScenarios()
  for (const scenario of scenarios) {
    for (const check of scenario.checks ?? []) {
      for (const needle of check.textIncludes ?? []) {
        assert.equal(/^Handoff\s*·\s/.test(needle), false, `${scenario.id}: ${check.id} ainda exige "${needle}"`)
      }
    }
  }
  for (const id of ['narrow-vs-wide', 'light-theme-and-en', 'bot-card-visibility']) {
    const scenario = scenarios.find((entry) => entry.id === id)
    assert.ok(scenario, id)
    for (const viewport of [420, 520, 560]) {
      assert.ok(scenario.geometryViewports.includes(viewport), `${id} sem viewport ${viewport}`)
    }
  }
  const drawer = scenarios.find((entry) => entry.id === 'drawer-item-insights')
  assert.ok(drawer.drawerViewports.includes(520))
  const cleanProbes = getClickProbes('clean-home-idle')
  const originRing = cleanProbes.find((probe) => probe.id === 'ended-chat-origin-avatar-ring-open-bot')
  assert.ok(originRing)
  assert.equal(originRing.selector, '.bot-card[data-bot-card="bot-chefe-entrega"] .bot-secondary-chat-origin-link')
  assert.equal(cleanProbes.some((probe) => String(probe.selector).includes('.bot-secondary-chat-tag')), false)
  const cleanScenario = scenarios.find((entry) => entry.id === 'clean-home-idle')
  assert.ok(cleanScenario.checks.some((check) => check.id === 'handoff-bar-clean' || check.id === 'handoffs-bar-absent'))
  assert.ok(cleanScenario.checks.some((check) => check.id === 'ended-parallel-chat-handoff-no-tag-pill'))
})

test('i18n-payload: vazamento PT bloqueado em cenário en falha (Home limpa, Abrir chat, rodadas etc.)', () => {
  const leaks = ['Home limpa aqui', 'Use Abrir chat ↗', 'Home · 14 rodadas', 'Último chat · 3 rodadas', '● Executando']
  for (const visibleText of leaks) {
    const result = evaluateI18nPayload({
      lang: 'en',
      visibleText: `Clean Home · ${visibleText}`,
      snapshotBytes: 10_000
    })
    assert.equal(result.ok, false, `"${visibleText}" deveria falhar`)
    assert.equal(result.results.find((item) => item.id === 'i18n-no-pt-leak').ok, false)
  }

  const caseInsensitive = evaluateI18nPayload({
    lang: 'en',
    visibleText: 'clean home but HOME LIMPA leaked',
    snapshotBytes: 10_000
  })
  assert.equal(caseInsensitive.ok, false)

  const bounded = evaluateI18nPayload({
    lang: 'en',
    visibleText: 'rodadasx Abrirachats Executandox',
    snapshotBytes: 10_000
  })
  assert.equal(bounded.ok, true)
  assert.equal(findTermMatches('rodadasx', 'rodadas'), 0)
  assert.equal(findTermMatches('x rodadas!', 'rodadas'), 1)
  assert.equal(PRODUCTION_PT_LEAK_TERMS.length, 5)
})

test('i18n-payload: strings PT secundárias gera somente warnings, sem derrubar a bateria', () => {
  const result = evaluateI18nPayload({
    lang: 'en',
    visibleText: 'Home · cache (reaproveitado) · ativo agora · 1 worker ativo · 1 chat paralelo',
    snapshotBytes: 10_000
  })
  assert.equal(result.ok, true)
  assert.equal(result.results.find((item) => item.id === 'i18n-no-pt-leak').ok, true)
  assert.equal(result.results.find((item) => item.id === 'i18n-secondary-pt-diagnostic').ok, true)
  assert.equal(result.warnings.length, 4)
  assert.ok(result.warnings.every((warning) => warning.code === 'i18n-secondary-pt'))
  assert.equal(SECONDARY_PT_TERMS.length, 6)
})

test('i18n-payload: orçamento de payload falha em >= 256 KiB e passa abaixo', () => {
  const atLimit = evaluateI18nPayload({
    lang: 'pt-BR',
    visibleText: 'Home limpa',
    snapshotBytes: SNAPSHOT_BYTE_LIMIT
  })
  assert.equal(atLimit.ok, false)
  assert.equal(atLimit.results.find((item) => item.id === 'payload-budget').ok, false)

  const aboveLimit = evaluateI18nPayload({
    lang: 'pt-BR',
    visibleText: 'Home limpa',
    snapshotBytes: SNAPSHOT_BYTE_LIMIT + 1
  })
  assert.equal(aboveLimit.ok, false)

  const belowLimit = evaluateI18nPayload({
    lang: 'pt-BR',
    visibleText: 'Home limpa',
    snapshotBytes: SNAPSHOT_BYTE_LIMIT - 1
  })
  assert.equal(belowLimit.ok, true)
  assert.equal(belowLimit.results.find((item) => item.id === 'payload-budget').ok, true)
})

test('i18n-payload e utilidades: caso positivo limpo retorna PASS e datas saem em BRT', () => {
  const result = evaluateI18nPayload({
    lang: 'en',
    visibleText: 'Home · 14 rounds · Working · Open chat ↗ · 10m ago',
    snapshotBytes: 10_895
  })
  assert.equal(result.ok, true)
  assert.equal(result.warnings.length, 0)
  assert.ok(result.results.every((item) => item.ok))
  assert.equal(formatBrtDateTime(NOW_MS), '23/12/2026 15:00:00 BRT')
  assert.equal(utf8ByteLength('ção'), 5)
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

  const checkIds = visibility.checks.map((check) => check.id)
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
  const cleanTreeWaiting = visibility.checks.find(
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
