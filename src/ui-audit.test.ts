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
  assert.deepEqual(scenario.drawerViewports, [NARROW_WIDTH, 520, DRAWER_MID_WIDTH, WIDE_WIDTH])
  assertJsonPure(scenario.itemInsights)
  assertJsonPure(scenario.itemInsightsByNumber)

  const insights = scenario.itemInsights
  assert.equal(insights.itemNumber, 143)
  assert.equal(insights.found, true)
  assert.equal(insights.ownerBotName, 'Team lead')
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
  assert.equal(insights.triage.detectedWavesCount, 2)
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
  assert.equal(insights.time.workersEffortMs, 2_732_000)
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
  assert.equal(doneInsights.resolvedPr?.state, 'merged')
  assert.equal(doneInsights.participants?.length, 3)
  assert.equal(doneInsights.taskGroups?.length, 4)
  assert.equal(doneInsights.handoffs?.length, 0)
  assert.deepEqual(
    doneInsights.participants?.map((participant) => participant.name),
    ['Team lead', 'Orca-Dev', 'Validador-Entregas']
  )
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
  assert.equal(scenario.setup.clickAfterProbes.includes('[data-toggle-drawer-audit="1"]'), false)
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
    'bot-vis-retorno',
    'bot-vis-deleg-two',
    'bot-vis-deleg-exec',
    'bot-vis-tool-empty'
  ])

  const allChecks = [
    ...scenario.checks,
    ...(scenario.secondaryPhases ?? []).flatMap((phase) => phase.checks ?? [])
  ]
  const checkIds = allChecks.map((check) => check.id)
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
  assert.equal(scenario.snapshot.items.length, 8)
  assert.equal(scenario.snapshot.items[0].number, 160)
  assert.equal(scenario.snapshot.items[0].assigneeBotName, 'Alvo-Entrega')
  assert.deepEqual(
    scenario.snapshot.items.slice(1).map((item) => item.number),
    [101, 102, 161, 173, 177, 181, 182]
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
    allChecks.some((check) => check.id === 'retorno-worker-concluded-l1'),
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
