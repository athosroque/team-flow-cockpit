import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { readPanelSource } from './panel-source-helper'
import { readPanelCss } from './panel-css-helper'
import {
  ACTIVITY_FILTER_STORAGE_KEY,
  activityActorsText,
  activityKindLabel,
  filterActivityFeed,
  loadSavedActivityFilter,
  normalizeActivityFilter,
  resolveActivityEventItemKey,
  saveActivityFilter
} from './data/activity-view'
import { createStorage, feedEvents, onda2Snapshot } from './panel-frame-onda2-test-helpers'
import type { ActivityFeedEvent } from './types'

test('Onda 2 UI: contratos estáticos de Atividade, mini-log e CSS sem regressões de escopo', () => {
  const frame = readPanelSource()
  const css = readPanelCss()
  const activityView = readFileSync(resolve(import.meta.dirname, 'data/activity-view.ts'), 'utf8')

  assert.ok(frame.includes('pipelineViewMode: loadSavedPipelineViewMode()'))
  assert.ok(frame.includes('savePipelineViewMode(next)'))
  assert.ok(frame.includes('activityFilter: loadSavedActivityFilter()'))
  assert.ok(frame.includes('saveActivityFilter(next)'))
  assert.ok(frame.includes('data-pipe-view="activity"'))
  assert.ok(frame.includes('data-activity-filter="${esc(option.id)}"'))
  assert.ok(frame.includes('Nenhum evento recente neste filtro.'))
  assert.ok(frame.includes('function activityFeedHtml'))
  assert.ok(frame.includes('filterActivityFeed(snap.activityFeed, activityFilter)'))

  const pipelineBlock = frame.slice(frame.indexOf('function pipeline('), frame.indexOf('function relativeAgo'))
  assert.ok(pipelineBlock.includes("const activityTab = activeTab && pipelineViewMode === 'activity'"))
  assert.ok(pipelineBlock.includes('activityFeedHtml(snap, activityEvents)'))
  assert.ok(pipelineBlock.includes('kanbanBoard(activeItems, snap)'))
  assert.ok(pipelineBlock.includes('pipelineRow(item, snap, handoffs)'))
  assert.ok(pipelineBlock.includes("pipelineViewMode === 'activity'\n      ? 'Atividade recente (BRT)'"))
  assert.ok(pipelineBlock.includes("${activityTab ? '' : tabGroup}"))

  const viewKeyBlock = frame.slice(frame.indexOf('function currentViewKey'), frame.indexOf('function patchTelemetryDom'))
  assert.ok(viewKeyBlock.includes('activityFilter,'))
  assert.ok(viewKeyBlock.includes('[...expandedToolLogs].sort(),'))
  assert.ok(viewKeyBlock.includes('[...expandedActivityIds].sort()'))
  assert.ok(viewKeyBlock.includes('kanbanMenuOpenKey,'))

  assert.ok(frame.includes('kanbanMenuOpenKey: string | null'))
  assert.ok(frame.includes('expandedToolLogs: new Set<string>()'))
  assert.ok(frame.includes('expandedActivityIds: new Set<string>()'))
  assert.ok(frame.includes('data-toggle-tool-log="${esc(key)}"'))
  assert.ok(frame.includes('aria-expanded="${expanded ? \'true\' : \'false\'}"'))
  assert.ok(frame.includes('[data-toggle-tool-log]'))
  assert.ok(frame.includes('[data-activity-filter]'))
  assert.ok(frame.includes('[data-toggle-activity]'))
  assert.ok(frame.includes('function toggleActivityExpanded'))
  assert.ok(frame.includes('data-toggle-activity="${esc(event.id)}"'))
  assert.ok(frame.includes('class="act-detail"'))
  assert.ok(frame.includes('class="act-detail-actions"'))
  assert.ok(frame.includes('Abrir worker/chat ↗'))
  assert.ok(frame.includes('formatActivityFullDateTimeBrt(event)'))
  assert.ok(frame.includes('resolveActivityEventOpenTarget(event, snap)'))
  assert.ok(frame.includes('function activityOpenTargetButtonHtml'))
  assert.ok(frame.includes('activityDateDividerLabel(dateBrt, now)'))
  assert.ok(frame.includes('class="act-date-sep" role="separator" aria-label="${esc(label)}"><span>${esc(label)}</span></div>'))
  assert.ok(frame.includes('reviewStatusForItem(linkedItem, worker)'))
  assert.equal(frame.includes('reviewStatusForItem(linkedItem)'), false)
  assert.ok(frame.includes('Sem telemetria local de histórico de tools'))
  assert.ok(frame.includes('Nenhuma tool registrada neste despacho ainda'))
  assert.ok(frame.includes('function hasWorkerToolLog'))
  assert.ok(frame.includes("if (worker.kind !== 'worker') return false"))
  assert.ok(frame.includes("worker.state === 'working' || worker.state === 'waiting'"))

  const miniLogBlock = frame.slice(
    frame.indexOf('function hasWorkerToolLog'),
    frame.indexOf('function workerThread(')
  )
  assert.ok(miniLogBlock.includes("if (status === 'live') return 'vivo'"))
  assert.ok(miniLogBlock.includes("if (status === 'error') return 'erro'"))
  assert.ok(miniLogBlock.includes("return 'ok'"))
  assert.equal(miniLogBlock.includes('progressPct'), false)
  assert.equal(/travad|stall/i.test(miniLogBlock), false)
  assert.equal(miniLogBlock.includes('0 ações'), false)

  const activityBlock = frame.slice(frame.indexOf('function activityTimeText'), frame.indexOf('function elapsedCompact'))
  assert.equal(activityBlock.includes('timestampMs'), false)
  assert.equal(activityBlock.includes('data-open-item="${esc(openKey)}"'), true)
  assert.ok(activityBlock.includes('title="${esc(summary)}"'))
  assert.ok(activityBlock.includes('title="${esc(timeTitle)}"'))
  assert.ok(activityBlock.includes("event.detailText ?? ''"))
  assert.ok(activityBlock.includes('resolveActivityEventItemKey(event, snap)'))

  // Ponto 4: metadados/badges do card do bot quebram sem nowrap+overflow:hidden cortando palavras.
  const botMetaRowRule = /\.bot-meta-row\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(botMetaRowRule.includes('flex-wrap: wrap;'))
  assert.ok(botMetaRowRule.includes('overflow: visible;'))
  assert.equal(botMetaRowRule.includes('nowrap'), false)
  assert.equal(botMetaRowRule.includes('overflow: hidden'), false)
  const chartTelemetryRule = /\.bot-chart-telemetry\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(chartTelemetryRule.includes('flex-wrap: wrap;'))
  assert.ok(chartTelemetryRule.includes('min-width: 0;'))
  assert.equal(chartTelemetryRule.includes('nowrap'), false)
  assert.equal(chartTelemetryRule.includes('overflow: hidden'), false)
  assert.equal(/\.bot-metrics\s*\{/.test(css), false)
  const botMetaTextRule = /\.bot-meta-text\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(botMetaTextRule.includes('flex: 0 0 auto;'))
  assert.ok(botMetaTextRule.includes('white-space: normal;'))
  assert.ok(botMetaTextRule.includes('overflow-wrap: anywhere;'))
  assert.equal(botMetaTextRule.includes('overflow: hidden'), false)
  assert.equal(botMetaTextRule.includes('text-overflow: ellipsis'), false)
  const botChipsPillRule = /\.bot-chips \.pill\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(botChipsPillRule.includes('flex: 0 0 auto;'))
  assert.equal(botChipsPillRule.includes('overflow: hidden'), false)
  assert.equal(botChipsPillRule.includes('text-overflow: ellipsis'), false)
  for (const cls of ['bot-provider-badge', 'bot-tokens', 'cache-hit-pill', 'bot-state-tag', 'bot-scope-fixed']) {
    const rule = new RegExp(`\\.${cls}\\s*\\{([^}]*)\\}`, 's').exec(css)?.[1] ?? ''
    assert.ok(rule.includes('flex: 0 0 auto;'), `${cls} deveria ser atômico (flex: 0 0 auto)`)
    assert.equal(rule.includes('overflow: hidden'), false, `${cls} não deve cortar com overflow:hidden`)
    assert.equal(rule.includes('text-overflow: ellipsis'), false, `${cls} não deve cortar com ellipsis`)
  }
  const botStateTagRule = /\.bot-state-tag\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(botStateTagRule.includes('white-space: normal;'))
  assert.ok(botStateTagRule.includes('overflow-wrap: anywhere;'))
  const botScopeRule = /\.bot-scope-fixed\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(botScopeRule.includes('white-space: normal;'))
  assert.ok(botScopeRule.includes('overflow-wrap: anywhere;'))
  const compactRowRule = /\.bot-compact-row\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(compactRowRule.includes('flex-wrap: wrap;'))
  const compactModelRule = /\.bot-compact-model\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.equal(compactModelRule.includes('overflow: hidden'), false)
  assert.equal(compactModelRule.includes('text-overflow: ellipsis'), false)

  assert.equal(/\bfrom\s+['"]node:/.test(activityView), false)
  assert.equal(/\bimport\s+['"]node:/.test(activityView), false)
  assert.ok(activityView.includes("'team-flow-cockpit:activity-filter:v1'"))
  assert.ok(activityView.includes("return value === 'handoffs' || value === 'workers' || value === 'items' ? value : 'all'"))

  assert.match(css, /\.activity-feed\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s)
  assert.match(css, /\.act-row-link\s*\{[^}]*cursor:\s*pointer;/s)
  assert.match(css, /\.act-badge\.act-handoff\s*\{[^}]*var\(--tf-wait\)/s)
  assert.match(css, /\.act-badge\.act-worker\s*\{[^}]*var\(--tf-work\)/s)
  assert.match(css, /\.act-detail-text\s*\{[^}]*white-space:\s*pre-wrap;[^}]*overflow-wrap:\s*anywhere;/s)
  assert.match(css, /\.act-date-sep\s*\{[^}]*var\(--tf-muted\)/s)
  assert.match(css, /\.thread-review-status\.st-error\s*\{[^}]*var\(--tf-error\)/s)
  assert.match(css, /\.thread-review-status\.st-wait\s*\{[^}]*var\(--tf-needs\)/s)
  assert.match(css, /\.thread-tool-log-toggle\s*\{[^}]*cursor:\s*pointer;/s)
  assert.match(css, /\.thread-tool-log-toggle:focus-visible\s*\{[^}]*outline:/s)
  assert.match(css, /\.tool-log-warn\s*\{[^}]*var\(--tf-needs\)/s)
  assert.match(css, /\.tool-log-entry\s*\{[^}]*display:\s*flex;/s)
  assert.match(css, /\.tool-log-target\s*\{[^}]*text-overflow:\s*ellipsis;/s)
  assert.match(css, /\.tool-log-status\.is-live\s*\{[^}]*var\(--tf-work\)/s)
  assert.match(css, /\.tool-log-status\.is-ok\s*\{[^}]*var\(--tf-wait\)/s)
  assert.match(css, /\.tool-log-status\.is-error\s*\{[^}]*var\(--tf-error\)/s)
  assert.equal(css.includes('.activity-feed { overflow-x'), false)
})

test('Onda 2: filtro de Atividade normaliza, filtra por categoria e tolera localStorage bloqueado', () => {
  assert.equal(normalizeActivityFilter('all'), 'all')
  assert.equal(normalizeActivityFilter('handoffs'), 'handoffs')
  assert.equal(normalizeActivityFilter('workers'), 'workers')
  assert.equal(normalizeActivityFilter('items'), 'items')
  assert.equal(normalizeActivityFilter('HANDOFFS'), 'all')
  assert.equal(normalizeActivityFilter(''), 'all')
  assert.equal(normalizeActivityFilter(null), 'all')

  const storage = createStorage()
  assert.equal(loadSavedActivityFilter(storage), 'all')
  assert.equal(saveActivityFilter('workers', storage), true)
  assert.equal(storage.dump()[ACTIVITY_FILTER_STORAGE_KEY], 'workers')
  assert.equal(loadSavedActivityFilter(storage), 'workers')
  assert.equal(saveActivityFilter('items', storage), true)
  assert.equal(loadSavedActivityFilter(storage), 'items')

  const throwing = createStorage()
  throwing.setThrowOnRead(true)
  throwing.setThrowOnWrite(true)
  assert.equal(loadSavedActivityFilter(throwing), 'all')
  assert.equal(saveActivityFilter('handoffs', throwing), false)
  assert.equal(loadSavedActivityFilter(null), 'all')
  assert.equal(saveActivityFilter('handoffs', null), false)

  const events = feedEvents(Date.now())
  assert.equal(filterActivityFeed(events, 'all').length, 6)
  assert.deepEqual(
    filterActivityFeed(events, 'handoffs').map((event) => event.id),
    ['ev:handoff', 'ev:question']
  )
  assert.deepEqual(
    filterActivityFeed(events, 'workers').map((event) => event.id),
    ['ev:worker', 'ev:worker_done']
  )
  assert.deepEqual(
    filterActivityFeed(events, 'items').map((event) => event.id),
    ['ev:item', 'ev:item_created']
  )
  assert.deepEqual(filterActivityFeed(undefined, 'all'), [])

  assert.equal(activityKindLabel('handoff'), 'Handoff')
  assert.equal(activityKindLabel('question'), 'Pergunta')
  assert.equal(activityKindLabel('worker_done'), 'Concluído')
  assert.equal(activityKindLabel('worker_start'), 'Worker')
  assert.equal(activityKindLabel('item_status'), 'Item')
  assert.equal(activityKindLabel('item_closed'), 'Item fechado')

  assert.equal(activityActorsText({ actorLabel: 'Bot Orca', targetLabel: 'Validador' }), 'Bot Orca → Validador')
  assert.equal(activityActorsText({ actorLabel: 'Bot Orca', targetLabel: 'Bot Orca' }), 'Bot Orca')
  assert.equal(activityActorsText({ actorLabel: 'desconhecido (abc123)', targetLabel: '' }), 'desconhecido (abc123)')
  assert.equal(activityActorsText({ actorLabel: 'Bot Orca', targetLabel: '  ' }), 'Bot Orca')

  const snapshot = onda2Snapshot(1)
  const eventWithKey = snapshot.activityFeed?.[0] as ActivityFeedEvent
  assert.equal(resolveActivityEventItemKey(eventWithKey, snapshot), 'local:bot-active:70')
  assert.equal(resolveActivityEventItemKey({ itemKey: 'local:bot-active:999' }, snapshot), undefined)
  assert.equal(
    resolveActivityEventItemKey({ itemNumber: 71, itemOwnerBotId: 'bot-active' }, snapshot),
    'local:bot-active:71'
  )
  assert.equal(resolveActivityEventItemKey({ itemNumber: 999, itemOwnerBotId: 'bot-active' }, snapshot), undefined)
  assert.equal(resolveActivityEventItemKey({ itemKey: 'local:bot-active:70' }, null), 'local:bot-active:70')
})
