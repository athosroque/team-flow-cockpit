import { assert, test } from 'orca/testing'
import type { ItemInsightWorker, ItemInsights } from '../types'
import { getPanelStrings, translateUiTextToEnglish, translatePanelDomToEnglish } from './i18n'
import {
  insightWorkerDisplay,
  insightWorkerMetaHtml,
  renderItemInsightsHtml
} from './item-insights-view'

function baseInsights(overrides: Partial<ItemInsights> = {}): ItemInsights {
  return {
    itemNumber: 1,
    found: true,
    generatedAtMs: 1_700_000_000_000,
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: {
      buckets: [],
      overlapsResolvedByUnion: false
    },
    ...overrides
  }
}

test('item-insights-view: fatiamento sem manifesto usa 1 linha compacta com plural correto e aviso só em 0/0', () => {
  const pt = getPanelStrings('pt-BR')
  const en = getPanelStrings('en')
  const one = baseInsights({
    triage: {
      found: false,
      hasFormalManifesto: false,
      detectedStagesCount: 1,
      detectedWorkersCount: 1,
      sourceEventIds: [],
      scout: 'unknown',
      stages: []
    }
  })
  const htmlOne = renderItemInsightsHtml({ loading: false, insights: one }, pt)
  assert.ok(htmlOne.includes('Fatiamento: 1 estágio detectado · 1 worker acionado · sem manifesto formal'))
  assert.equal(htmlOne.includes('Sem Manifesto de Divisão registrado'), false)
  const htmlOneEn = renderItemInsightsHtml({ loading: false, insights: one }, en)
  assert.ok(htmlOneEn.includes('Slicing: 1 stage detected · 1 worker launched · no formal manifesto'))
  assert.equal(htmlOneEn.includes('No breakdown manifest recorded'), false)

  const three = baseInsights({
    triage: {
      found: false,
      hasFormalManifesto: false,
      detectedStagesCount: 3,
      detectedWorkersCount: 2,
      sourceEventIds: [],
      scout: 'unknown',
      stages: []
    }
  })
  const htmlThree = renderItemInsightsHtml({ loading: false, insights: three }, pt)
  assert.ok(htmlThree.includes('Fatiamento: 3 estágios detectados · 2 workers acionados · sem manifesto formal'))
  const htmlThreeEn = renderItemInsightsHtml({ loading: false, insights: three }, en)
  assert.ok(htmlThreeEn.includes('Slicing: 3 stages detected · 2 workers launched · no formal manifesto'))

  const empty = baseInsights({
    triage: {
      found: false,
      hasFormalManifesto: false,
      detectedStagesCount: 0,
      detectedWorkersCount: 0,
      sourceEventIds: [],
      scout: 'unknown',
      stages: []
    },
    time: {
      totalMs: 10_000,
      workersCompletedMs: 10_000,
      coordinationMs: 0,
      pendingPhases: ['validator', 'ci'],
      buckets: [{ key: 'workers', ms: 10_000, pct: 100, intervalCount: 1 }],
      overlapsResolvedByUnion: false
    }
  })
  const htmlEmpty = renderItemInsightsHtml({ loading: false, insights: empty }, pt)
  assert.ok(htmlEmpty.includes('Sem Manifesto de Divisão registrado'))
  assert.equal(htmlEmpty.includes('Fatiamento:'), false)
})

test('item-insights-view: leituras longas deduplicadas exibem ×N e origens somente quando repetidas', () => {
  const pt = getPanelStrings('pt-BR')
  const insights = baseInsights({
    skills: {
      prescribed: [],
      read: [],
      comparison: [],
      longReads: [
        {
          sessionId: 's1',
          path: 'C:\\repo\\docs\\CODEBASE_MAP.md',
          outputBytes: 36_864,
          truncated50k: false,
          count: 2,
          sources: ['W#1', 'W#2']
        },
        {
          sessionId: 's2',
          path: 'C:\\repo\\docs\\README.md',
          outputBytes: 20_480,
          truncated50k: false,
          count: 1,
          sources: ['W#1']
        }
      ]
    }
  })
  const html = renderItemInsightsHtml({ loading: false, insights }, pt)
  assert.ok(html.includes('…/docs/CODEBASE_MAP.md'))
  assert.ok(html.includes('36 KB'))
  assert.ok(html.includes('×2'))
  assert.ok(html.includes('(W#1, W#2)'))
  assert.ok(html.includes('…/docs/README.md'))
  assert.ok(html.includes('20 KB'))
  assert.equal(html.includes('×1'), false)
  assert.equal((html.match(/insights-long-count/g) ?? []).length, 1)
})

test('item-insights-view: tempo separa concluídos, em curso e coordenação e agrupa pendências', () => {
  const pt = getPanelStrings('pt-BR')
  const en = getPanelStrings('en')
  const insights = baseInsights({
    time: {
      windowStartMs: 1_000,
      windowEndMs: 6_001_000,
      totalMs: 6_000_000,
      workersCompletedMs: 3_600_000,
      inProgressMs: 900_000,
      coordinationMs: 1_500_000,
      pendingPhases: ['validator', 'ci'],
      overlapsResolvedByUnion: true,
      buckets: [
        { key: 'workers', ms: 3_600_000, pct: 60, intervalCount: 1 },
        { key: 'inProgress', ms: 900_000, pct: 15, intervalCount: 1 },
        { key: 'validator', intervalCount: 0, unavailable: true },
        { key: 'ci', intervalCount: 0, unavailable: true },
        { key: 'coordination', ms: 1_500_000, pct: 25, intervalCount: 1 }
      ]
    }
  })
  const html = renderItemInsightsHtml({ loading: false, insights }, pt)
  assert.ok(html.includes('Workers concluídos'))
  assert.ok(html.includes('Em curso'))
  assert.ok(html.includes('Coordenação'))
  assert.ok(html.includes('Pendentes: Validador · CI'))
  assert.equal(html.includes('— sem dados'), false)
  assert.ok(html.includes('insights-time-seg is-inProgress'))
  assert.ok(html.includes('width:60%'))
  assert.ok(html.includes('width:15%'))
  assert.ok(html.includes('width:25%'))
  assert.ok(html.includes('class="insights-time-row is-active" data-time-bucket="inProgress"'))
  for (const key of ['validator', 'ci']) {
    assert.equal(html.includes(`data-time-bucket="${key}"`), false)
  }

  const enHtml = renderItemInsightsHtml({ loading: false, insights }, en)
  assert.ok(enHtml.includes('Completed workers'))
  assert.ok(enHtml.includes('In progress'))
  assert.ok(enHtml.includes('Pending: Validator · CI'))
  assert.equal(enHtml.includes('Pendentes:'), false)
})

test('Item 185: fatia curta do Validador (45s) aparece na barra/legenda sem Pendentes: Validador', () => {
  const pt = getPanelStrings('pt-BR')
  const insights = baseInsights({
    time: {
      totalMs: 600_000,
      executionDurationMs: 600_000,
      workersCompletedMs: 510_000,
      coordinationMs: 45_000,
      pendingPhases: ['validator'],
      overlapsResolvedByUnion: false,
      buckets: [
        { key: 'workers', ms: 510_000, pct: 85, intervalCount: 1 },
        { key: 'validator', ms: 45_000, pct: 7.5, intervalCount: 1 },
        { key: 'coordination', ms: 45_000, pct: 7.5, intervalCount: 1 }
      ]
    }
  })
  const html = renderItemInsightsHtml({ loading: false, insights }, pt)
  assert.ok(html.includes('insights-time-seg is-validator'))
  assert.ok(html.includes('data-time-bucket="validator"'))
  assert.ok(html.includes('45s · 7,5%'))
  assert.equal(html.includes('Pendentes: Validador'), false)
  assert.equal(html.includes('insights-time-pending'), false)
})

test('item-insights-view: auditoria explica tempo corrido vs ativo em tools sem contradição', () => {
  const pt = getPanelStrings('pt-BR')
  const en = getPanelStrings('en')
  const insights = baseInsights({
    workers: {
      total: 1,
      highContextCount: 0,
      items: [{ dispatchId: 'ctx_1', status: 'completed', source: 'item-link', contextAlert: false }]
    },
    time: {
      totalMs: 24 * 60_000,
      toolActiveDurationMs: 9 * 60_000,
      buckets: [{ key: 'workers', ms: 9 * 60_000, pct: 100, intervalCount: 1 }],
      overlapsResolvedByUnion: false
    }
  })
  const ptHtml = renderItemInsightsHtml({ loading: false, insights }, pt)
  assert.ok(ptHtml.includes('24m corridos (9m em workers)'))
  assert.equal(ptHtml.includes('tempo 24m'), false)
  const enHtml = renderItemInsightsHtml({ loading: false, insights }, en)
  assert.ok(enHtml.includes('24m elapsed (9m in workers)'))
  assert.equal(enHtml.includes('time 24m'), false)

  const same = baseInsights({
    time: {
      totalMs: 24 * 60_000,
      toolActiveDurationMs: 24 * 60_000,
      buckets: [{ key: 'workers', ms: 24 * 60_000, pct: 100, intervalCount: 1 }],
      overlapsResolvedByUnion: false
    }
  })
  const sameHtml = renderItemInsightsHtml({ loading: false, insights: same }, pt)
  assert.ok(sameHtml.includes('tempo 24m'))
  assert.equal(sameHtml.includes('corridos'), false)
})

test('item-insights-view: auditoria inicia recolhida e expande sob demanda preservando estado', () => {
  const pt = getPanelStrings('pt-BR')
  const insights = baseInsights({
    workers: {
      total: 1,
      highContextCount: 0,
      items: [{ dispatchId: 'ctx_1', status: 'completed', source: 'item-link', contextAlert: false }]
    }
  })
  const collapsed = renderItemInsightsHtml({ loading: false, insights }, pt)
  assert.ok(collapsed.includes('data-insights-audit-expanded="false"'))
  assert.ok(collapsed.includes('data-toggle-drawer-audit="1" aria-expanded="false"'))
  assert.ok(collapsed.includes('data-dom-key="drawer-insights-body" hidden'))
  assert.ok(collapsed.includes('▸ Expandir'))
  const expanded = renderItemInsightsHtml({ loading: false, insights, auditExpanded: true }, pt)
  assert.ok(expanded.includes('data-insights-audit-expanded="true"'))
  assert.ok(expanded.includes('data-toggle-drawer-audit="1" aria-expanded="true"'))
  assert.equal(expanded.includes('data-dom-key="drawer-insights-body" hidden'), false)
  assert.ok(expanded.includes('▾ Recolher'))
})

test('item-insights-view: worker em EXECUÇÕES usa workerLabel/stageLabel/cleanTitle e meta rica', () => {
  const pt = getPanelStrings('pt-BR')
  const worker: ItemInsightWorker = {
    dispatchId: 'ctx_w2',
    ordinal: 2,
    workerLabel: 'Worker #2',
    stageLabel: 'Estágio 2/3',
    cleanTitle: 'Implementar API',
    title: 'Estágio 2/3 — **Implementar API**',
    model: 'deepseek-v4.1-flash',
    effort: 'HIGH',
    status: 'completed',
    durationMs: 1_345_000,
    peakContextTokens: 342_000,
    contextAlert: true,
    source: 'delegation'
  }
  const display = insightWorkerDisplay(worker, 'fallback')
  assert.equal(display.label, 'Worker #2')
  assert.equal(display.stageLabel, 'Estágio 2/3')
  assert.equal(display.title, 'Implementar API')
  assert.equal(display.fullTitle, 'Worker #2 · Estágio 2/3 · Implementar API')
  const meta = insightWorkerMetaHtml(worker, pt)
  assert.ok(meta.includes('deepseek-v4.1-flash#HIGH'))
  assert.ok(meta.includes('22m25s'))
  assert.ok(meta.includes('342,0k > 300k'))
  assert.ok(meta.includes('insights-ctx-alert'))
  const fallback = insightWorkerDisplay({ dispatchId: 'ctx_x', ordinal: 4, source: 'input', contextAlert: false })
  assert.equal(fallback.label, 'Worker #4')
  const suppressed = insightWorkerMetaHtml(worker, pt, {
    omitModel: true,
    omitDuration: true,
    omitPeakContext: true
  })
  assert.equal(suppressed, '')
  const partial = insightWorkerMetaHtml(worker, pt, { omitDuration: true, omitPeakContext: true })
  assert.ok(partial.includes('deepseek-v4.1-flash#HIGH'))
  assert.equal(partial.includes('22m25s'), false)
  assert.equal(partial.includes('342,0k'), false)
  const onlyPeak = insightWorkerMetaHtml(worker, pt, { omitModel: true, omitDuration: true })
  assert.ok(onlyPeak.includes('342,0k > 300k'))
  assert.equal(onlyPeak.includes('deepseek-v4.1-flash'), false)
  assert.equal(onlyPeak.includes('22m25s'), false)
})

test('item-insights-view: tradução EN cobre os novos elementos do Drawer via i18n e DOM', () => {
  const en = getPanelStrings('en')
  assert.equal(en.drawerFlowLabel, 'Flow')
  assert.equal(en.drawerDoneTitle, 'Ready when')
  assert.equal(en.drawerExpand, 'Expand')
  assert.equal(en.drawerCollapse, 'Collapse')
  assert.equal(en.drawerOpenChat, 'Open chat ↗')
  assert.equal(en.insightsAuditTitle, 'Audit, Skills & Time')
  assert.equal(en.insightsBucketWorkers, 'Completed workers')
  assert.equal(en.insightsBucketInProgress, 'In progress')
  assert.equal(en.insightsSlicingDetected(3, 2), 'Slicing: 3 stages detected · 2 workers launched · no formal manifesto')
  assert.equal(en.insightsSlicingDetected(1, 1), 'Slicing: 1 stage detected · 1 worker launched · no formal manifesto')
  assert.equal(en.insightsTimePending('Validator · CI'), 'Pending: Validator · CI')
  assert.equal(translateUiTextToEnglish('Fluxo'), 'Flow')
  assert.equal(translateUiTextToEnglish('Pronto quando'), 'Ready when')
  assert.equal(translateUiTextToEnglish('▸ Expandir'), '▸ Expand')
  assert.equal(translateUiTextToEnglish('▾ Recolher'), '▾ Collapse')
  assert.equal(translateUiTextToEnglish('Auditoria, Skills & Tempo'), 'Audit, Skills & Time')
  assert.equal(translateUiTextToEnglish('Workers concluídos'), 'Completed workers')
  assert.equal(translateUiTextToEnglish('Pendentes: Validador · CI'), 'Pending: Validator · CI')
  assert.equal(
    translateUiTextToEnglish('Fatiamento: 3 estágios detectados · 2 workers acionados · sem manifesto formal'),
    'Slicing: 3 stages detected · 2 workers launched · no formal manifesto'
  )
  assert.equal(translateUiTextToEnglish('Criado 26/12 11:07 BRT · Ativo 26/12 11:42 BRT (há 12s)'), 'Created 26/12 11:07 BRT · Active 26/12 11:42 BRT (12s ago)')
  assert.equal(translateUiTextToEnglish('● Em execução · Orca-Dev'), '● Running · Orca-Dev')
  assert.equal(en.drawerTimeCardLabel, 'Execution time')
  assert.equal(en.drawerTokensCardLabel, 'Tokens & Cost')
  assert.equal(en.drawerStagesCardLabel, 'Stages & PR')
  assert.equal(en.insightsAuditTimeBreakdown('24m', '9m'), '24m elapsed (9m in workers)')
  assert.equal(en.drawerCriteriaCount(3), '3 criteria')
  assert.equal(getPanelStrings('pt-BR').drawerCriteriaCount(3), '3 critérios')

  const list: Array<{ nodeType: number; nodeValue: string }> = [
    { nodeType: 3, nodeValue: 'Fluxo' },
    { nodeType: 3, nodeValue: '▸ Expandir' },
    { nodeType: 3, nodeValue: 'Audit, Skills & Time' },
    { nodeType: 3, nodeValue: 'Pendentes: Validador · CI' }
  ]
  let seenSelector = ''
  translatePanelDomToEnglish({
    querySelectorAll: (selector: string) => {
      seenSelector = selector
      return list.map((node) => ({ childNodes: [node] }))
    }
  })
  for (const token of [
    '.drawer-flow-bot',
    '.drawer-done-title',
    '.drawer-done-preview',
    '.drawer-collapse-toggle',
    '.drawer-next-banner',
    '.drawer-telemetry-badge',
    '.drawer-status-running',
    '.insights-audit-title',
    '.insights-time-pending'
  ]) {
    assert.ok(seenSelector.includes(token), `selector EN ausente: ${token}`)
  }
  assert.deepEqual(
    list.map((node) => node.nodeValue),
    ['Flow', '▸ Expand', 'Audit, Skills & Time', 'Pending: Validator · CI']
  )
})

test('Item 179: auditoria usa tempo efetivo real, tools e estágios/ondas reais', () => {
  const pt = getPanelStrings('pt-BR')
  const en = getPanelStrings('en')
  const insights = baseInsights({
    workers: {
      total: 2,
      highContextCount: 0,
      items: [
        { dispatchId: 'ctx_1', status: 'completed', source: 'item-link', contextAlert: false },
        { dispatchId: 'ctx_2', status: 'completed', source: 'item-link', contextAlert: false }
      ]
    },
    triage: {
      found: false,
      hasFormalManifesto: false,
      detectedStagesCount: 1,
      detectedWorkersCount: 2,
      sourceEventIds: [],
      scout: 'unknown',
      stages: []
    },
    time: {
      totalMs: (18 * 60 + 42) * 60_000,
      executionDurationMs: 94 * 60_000,
      queueDurationMs: (17 * 60 + 8) * 60_000,
      toolActiveDurationMs: 45 * 60_000,
      buckets: [{ key: 'workers', ms: 45 * 60_000, pct: 100, intervalCount: 2 }],
      overlapsResolvedByUnion: false
    }
  })
  const ptHtml = renderItemInsightsHtml({ loading: false, insights }, pt)
  assert.ok(ptHtml.includes('2 estágios'))
  assert.ok(ptHtml.includes('1h34m corridos (45m em workers)'))
  assert.equal(ptHtml.includes('18h42m corridos'), false)
  assert.ok(ptHtml.includes('Fatiamento: 2 estágios detectados · 2 workers acionados'))
  const enHtml = renderItemInsightsHtml({ loading: false, insights }, en)
  assert.ok(enHtml.includes('2 stages'))
  assert.ok(enHtml.includes('1h34m elapsed (45m in workers)'))
  assert.ok(enHtml.includes('Slicing: 2 stages detected · 2 workers launched'))
})
