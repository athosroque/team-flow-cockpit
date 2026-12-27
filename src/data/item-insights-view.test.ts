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

test('item-insights-view: KPI de Fatiamento usa estágios/workers com plural correto e subtítulo do manifesto', () => {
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
  assert.ok(htmlOne.includes('insights-kpi-strip'))
  assert.ok(htmlOne.includes('insights-kpi-card'))
  assert.ok(htmlOne.includes('Fatiamento'))
  assert.ok(htmlOne.includes('1 estágio · 1 worker'))
  assert.ok(htmlOne.includes('Sem manifesto formal'))
  assert.equal(htmlOne.includes('Sem Manifesto de Divisão registrado'), false)
  const htmlOneEn = renderItemInsightsHtml({ loading: false, insights: one }, en)
  assert.ok(htmlOneEn.includes('1 stage · 1 worker'))
  assert.ok(htmlOneEn.includes('No formal manifesto'))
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
  assert.ok(htmlThree.includes('3 estágios · 2 workers'))
  assert.ok(htmlThree.includes('Sem manifesto formal'))
  const htmlThreeEn = renderItemInsightsHtml({ loading: false, insights: three }, en)
  assert.ok(htmlThreeEn.includes('3 stages · 2 workers'))
  assert.ok(htmlThreeEn.includes('No formal manifesto'))

  const formal = baseInsights({
    triage: {
      found: true,
      hasFormalManifesto: true,
      profile: 'M',
      scout: 'skipped',
      strategy: 'paralelo com validador dedicado',
      sourceEventIds: [1],
      stages: [
        { index: 1, title: 'Implementar', skillsPrescribed: [], status: 'concluído' },
        { index: 2, title: 'Validar', skillsPrescribed: [], status: 'em andamento' }
      ]
    }
  })
  const htmlFormal = renderItemInsightsHtml({ loading: false, insights: formal }, pt)
  assert.ok(htmlFormal.includes('2 estágios · 0 workers'))
  assert.ok(htmlFormal.includes('Perfil M · Estratégia: paralelo com validador dedicado'))
  assert.ok(htmlFormal.includes('Estágios do manifesto (2)'))
  assert.ok(htmlFormal.includes('Scout: Dispensado'))
  assert.ok(htmlFormal.includes('Estágio 1'))
  assert.ok(htmlFormal.includes('Implementar'))

  const empty = baseInsights({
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
  assert.ok(htmlEmpty.includes('0 estágios · 0 workers'))
  assert.ok(htmlEmpty.includes('Sem manifesto formal'))
  assert.equal(htmlEmpty.includes('Sem Manifesto de Divisão registrado'), false)
})

test('item-insights-view: leituras longas usam leitores clicáveis com fallback de sources e barra até 50 KB', () => {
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
  assert.ok(html.includes('…/docs/README.md'))
  assert.ok(html.includes('20 KB'))
  assert.ok(html.includes('insights-long-row'))
  assert.ok(html.includes('insights-long-meter'))
  assert.ok(html.includes('width:72%'))
  assert.ok(html.includes('width:40%'))
  assert.ok(html.includes('title="C:\\repo\\docs\\CODEBASE_MAP.md · 36 KB · ×2 · (W1, W2)"'))
  for (const label of ['W1', 'W2']) {
    assert.ok(
      html.includes(`class="insights-reader-badge is-worker" data-audit-focus-node="${label}" data-audit-reader-kind="worker" data-audit-reader-label="${label}"`),
      `badge de leitor ausente para ${label}`
    )
  }
  assert.equal(html.includes('W#1'), false)
  assert.ok(html.includes('Leituras longas'))
  assert.ok(html.includes('Corte OpenCode: 50 KB'))
  assert.equal(html.includes('Arquivos &gt; 50 KB'), false)
  assert.ok(html.includes('insights-long-status is-ok'))
  assert.equal(html.includes('is-trunc'), false)
  assert.equal(html.includes('is-over'), false)
  assert.equal(html.includes('>Truncado<'), false)
})

test('item-insights-view: tempo omite faixas ms<=0, usa pílulas e chips de pendência (Aguardando/Waiting)', () => {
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
  assert.ok(html.includes('insights-time-pills'))
  assert.ok(html.includes('Workers concluídos'))
  assert.ok(html.includes('Em curso'))
  assert.ok(html.includes('Coordenação'))
  assert.ok(html.includes('insights-pending-row'))
  assert.ok(html.includes('>Aguardando:</span>'))
  assert.ok(html.includes('<span class="insights-pending-chip">Validador</span>'))
  assert.ok(html.includes('<span class="insights-pending-chip">CI</span>'))
  assert.equal(html.includes('Pendentes:'), false)
  assert.equal(html.includes('— sem dados'), false)
  assert.ok(html.includes('insights-time-seg is-inProgress'))
  assert.ok(html.includes('width:60%'))
  assert.ok(html.includes('width:15%'))
  assert.ok(html.includes('width:25%'))
  assert.ok(html.includes('class="insights-time-row is-active" data-time-bucket="inProgress"'))
  for (const key of ['validator', 'ci']) {
    assert.equal(html.includes(`data-time-bucket="${key}"`), false)
  }
  assert.equal(html.includes('0s · 0,0%'), false)

  const enHtml = renderItemInsightsHtml({ loading: false, insights }, en)
  assert.ok(enHtml.includes('Completed workers'))
  assert.ok(enHtml.includes('In progress'))
  assert.ok(enHtml.includes('Waiting:'))
  assert.ok(enHtml.includes('<span class="insights-pending-chip">Validator</span>'))
  assert.ok(enHtml.includes('<span class="insights-pending-chip">CI</span>'))
  assert.equal(enHtml.includes('Pendentes:'), false)
  assert.equal(enHtml.includes('Pending:'), false)
})

test('item-insights-view: faixas com ms=0 nunca renderizam 0s · 0,0% em nenhum bucket', () => {
  const pt = getPanelStrings('pt-BR')
  const insights = baseInsights({
    triage: { found: false, hasFormalManifesto: false, detectedStagesCount: 1, detectedWorkersCount: 1, sourceEventIds: [], scout: 'unknown', stages: [] },
    time: {
      totalMs: 60_000,
      workersCompletedMs: 60_000,
      inProgressMs: 0,
      coordinationMs: 0,
      pendingPhases: ['validator', 'ci'],
      overlapsResolvedByUnion: false,
      buckets: [
        { key: 'workers', ms: 60_000, pct: 100, intervalCount: 1 },
        { key: 'inProgress', ms: 0, pct: 0, intervalCount: 0 },
        { key: 'validator', ms: 0, pct: 0, intervalCount: 0 },
        { key: 'ci', ms: 0, pct: 0, intervalCount: 0 },
        { key: 'coordination', ms: 0, pct: 0, intervalCount: 0 }
      ]
    }
  })
  const html = renderItemInsightsHtml({ loading: false, insights }, pt)
  assert.ok(html.includes('data-time-bucket="workers"'))
  for (const key of ['inProgress', 'validator', 'ci', 'coordination']) {
    assert.equal(html.includes(`data-time-bucket="${key}"`), false, `bucket ${key} com ms=0 não pode renderizar`)
  }
  assert.equal(html.includes('0s · 0,0%'), false)
  assert.equal(html.includes('>0,0%<'), false)
  assert.ok(html.includes('Aguardando:'))
  assert.ok(html.includes('<span class="insights-pending-chip">Validador</span>'))
  assert.ok(html.includes('<span class="insights-pending-chip">CI</span>'))
})

test('Item 185: fatia curta do Validador (45s) aparece na barra/legenda sem pendência de Validador', () => {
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
  assert.equal(html.includes('Aguardando:'), false)
  assert.equal(html.includes('insights-pending-row'), false)
  assert.equal(html.includes('insights-pending-chip">Validador'), false)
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

test('item-insights-view: auditoria inicia expandida por padrão e recolhe/expande sob demanda', () => {
  const pt = getPanelStrings('pt-BR')
  const insights = baseInsights({
    workers: {
      total: 1,
      highContextCount: 0,
      items: [{ dispatchId: 'ctx_1', status: 'completed', source: 'item-link', contextAlert: false }]
    }
  })
  const expanded = renderItemInsightsHtml({ loading: false, insights }, pt)
  assert.ok(expanded.includes('data-insights-audit-expanded="true"'))
  assert.ok(expanded.includes('data-toggle-drawer-audit="1" aria-expanded="true"'))
  assert.equal(expanded.includes('data-dom-key="drawer-insights-body" hidden'), false)
  assert.ok(expanded.includes('▾ Recolher'))
  const collapsed = renderItemInsightsHtml({ loading: false, insights, auditExpanded: false }, pt)
  assert.ok(collapsed.includes('data-insights-audit-expanded="false"'))
  assert.ok(collapsed.includes('data-toggle-drawer-audit="1" aria-expanded="false"'))
  assert.ok(collapsed.includes('data-dom-key="drawer-insights-body" hidden'))
  assert.ok(collapsed.includes('▸ Expandir'))
})

test('item-insights-view: chips de Skills mostram leitores worker/bot/principal clicáveis e skill não lida', () => {
  const pt = getPanelStrings('pt-BR')
  const en = getPanelStrings('en')
  const insights = baseInsights({
    skills: {
      prescribed: [{ name: 'clean-code', source: 'manifesto' }],
      read: [],
      comparison: [
        {
          name: 'clean-code',
          status: 'read',
          prescribedBy: ['manifesto'],
          readCount: 2,
          truncated50k: false,
          partial: false,
          maxOutputBytes: 15_000,
          sourceTools: ['read'],
          readers: [
            { label: 'W#1', kind: 'worker', nodeId: 'worker:ctx_1', dispatchId: 'ctx_1' },
            { label: 'Orca-Dev', kind: 'handoff', nodeId: 'handoff:h1', botId: 'bot-dev', botName: 'Orca-Dev' },
            { label: 'Team lead', kind: 'principal', nodeId: 'root' }
          ]
        },
        {
          name: 'verify-changes',
          status: 'unread',
          prescribedBy: ['task-spec'],
          readCount: 0,
          truncated50k: false,
          partial: false,
          maxOutputBytes: 0,
          sourceTools: []
        },
        {
          name: 'orca-cli',
          status: 'extra',
          prescribedBy: [],
          readCount: 1,
          truncated50k: false,
          partial: false,
          maxOutputBytes: 8_000,
          sourceTools: ['skill'],
          readers: [{ label: 'W#2', kind: 'worker', sessionId: 'sess-2' }]
        }
      ],
      longReads: []
    }
  })
  const html = renderItemInsightsHtml({ loading: false, insights }, pt)
  assert.ok(html.includes('insights-skills-wrap'))
  assert.ok(html.includes('data-dom-key="drawer-insights-skills"'))
  assert.ok(html.includes('insights-skill-chip is-read" data-skill-status="read"'))
  assert.ok(html.includes('✓ clean-code'))
  assert.ok(html.includes('✓ orca-cli'))
  assert.ok(html.includes('insights-skill-chip is-unread" data-skill-status="unread"'))
  assert.ok(html.includes('○ verify-changes'))
  assert.ok(html.includes('insights-reader-badge is-miss">Não lida</span>'))
  assert.ok(
    html.includes(
      'class="insights-reader-badge is-worker" data-audit-focus-node="worker:ctx_1" data-audit-reader-kind="worker" data-audit-reader-label="W1" data-audit-reader-dispatch="ctx_1"'
    )
  )
  assert.ok(
    html.includes(
      'class="insights-reader-badge is-handoff" data-audit-focus-node="handoff:h1" data-audit-reader-kind="handoff" data-audit-reader-label="Orca-Dev" data-audit-reader-bot="bot-dev" data-audit-reader-bot-name="Orca-Dev"'
    )
  )
  assert.ok(
    html.includes(
      'class="insights-reader-badge is-principal" data-audit-focus-node="root" data-audit-reader-kind="principal" data-audit-reader-label="Team lead"'
    )
  )
  assert.ok(
    html.includes(
      'class="insights-reader-badge is-worker" data-audit-focus-node="sess-2" data-audit-reader-kind="worker" data-audit-reader-label="W2" data-audit-reader-session="sess-2"'
    )
  )
  assert.ok(html.includes('1 / 2 lidas'))
  assert.ok(html.includes('50% aderência · 4 leitores'))
  assert.ok(html.includes('Clique em um leitor para abrir o Inspetor'))
  assert.equal(html.includes('Lida ✓'), false)
  assert.equal(html.includes('Não lida ○'), false)

  const enHtml = renderItemInsightsHtml({ loading: false, insights }, en)
  assert.ok(enHtml.includes('insights-reader-badge is-miss">Unread</span>'))
  assert.ok(enHtml.includes('1 / 2 read'))
  assert.ok(enHtml.includes('50% adherence · 4 readers'))
  assert.equal(enHtml.includes('Não lida'), false)
})

test('item-insights-view: subcard de Skills some por completo quando 0 prescritas e 0 lidas (sem título órfão)', () => {
  const pt = getPanelStrings('pt-BR')
  const insights = baseInsights({
    workers: {
      total: 1,
      highContextCount: 0,
      items: [{ dispatchId: 'ctx_1', status: 'completed', source: 'item-link', contextAlert: false }]
    },
    time: {
      totalMs: 60_000,
      workersCompletedMs: 60_000,
      buckets: [{ key: 'workers', ms: 60_000, pct: 100, intervalCount: 1 }],
      overlapsResolvedByUnion: false
    }
  })
  const html = renderItemInsightsHtml({ loading: false, insights }, pt)
  assert.equal(html.includes('data-dom-key="drawer-insights-skills"'), false)
  assert.equal(html.includes('data-dom-key="drawer-insights-long-reads"'), false)
  assert.equal(html.includes('Skills (Prescritas vs. Lidas)'), false)
  assert.equal(html.includes('Leituras longas / docs grandes'), false)
  assert.equal(html.includes('insights-skills-wrap'), false)
  assert.ok(html.includes('0 prescritas'))
  assert.ok(html.includes('Spec cirúrgica'))
  assert.ok(html.includes('0 truncados'))
  assert.ok(html.includes('0 leituras longas · Corte OpenCode: 50 KB'))
})

test('item-insights-view: Leituras longas econômicas — 22 KB com truncated50k=true vira OK; 58 KB vira Truncado', () => {
  const pt = getPanelStrings('pt-BR')
  const insights = baseInsights({
    skills: {
      prescribed: [],
      read: [],
      comparison: [],
      longReads: [
        {
          sessionId: 's1',
          path: 'C:\\repo\\src\\small-but-flagged.ts',
          outputBytes: 22 * 1024,
          truncated50k: true,
          readers: [{ label: 'W#1', kind: 'worker', dispatchId: 'ctx_1' }]
        },
        {
          sessionId: 's2',
          path: 'C:\\repo\\src\\big-file.ts',
          outputBytes: 58 * 1024,
          truncated50k: true,
          readers: [{ label: 'Orca-Dev', kind: 'handoff', botId: 'bot-dev' }]
        },
        {
          sessionId: 's3',
          path: 'C:\\repo\\src\\mid-file.ts',
          outputBytes: 38 * 1024,
          truncated50k: false
        }
      ]
    }
  })
  const html = renderItemInsightsHtml({ loading: false, insights }, pt)
  assert.ok(html.includes('1 truncado'))
  assert.ok(html.includes('3 leituras longas · Corte OpenCode: 50 KB'))
  const rows = [...html.matchAll(/<li class="insights-long-row">[\s\S]*?<\/li>/g)].map((match) => match[0])
  assert.equal(rows.length, 3)
  const smallRow = rows.find((row) => row.includes('small-but-flagged.ts')) ?? ''
  const bigRow = rows.find((row) => row.includes('big-file.ts')) ?? ''
  const midRow = rows.find((row) => row.includes('mid-file.ts')) ?? ''
  assert.ok(smallRow.includes('22 KB'))
  assert.ok(smallRow.includes('insights-long-status is-ok">OK</span>'))
  assert.equal(smallRow.includes('is-trunc'), false)
  assert.equal(smallRow.includes('is-over'), false)
  assert.equal(smallRow.includes('Truncado'), false)
  assert.ok(smallRow.includes('width:44%'))
  assert.ok(smallRow.includes('insights-reader-badge is-worker'))
  assert.ok(bigRow.includes('58 KB'))
  assert.ok(bigRow.includes('insights-long-status is-trunc">Truncado</span>'))
  assert.ok(bigRow.includes('insights-long-fill is-over'))
  assert.ok(bigRow.includes('width:100%'))
  assert.ok(bigRow.includes('insights-reader-badge is-handoff'))
  assert.ok(midRow.includes('38 KB'))
  assert.ok(midRow.includes('insights-long-status is-ok">OK</span>'))
  assert.ok(midRow.includes('width:76%'))
  assert.equal(midRow.includes('is-over'), false)
  assert.ok(html.includes('insights-long-path" title="C:\\repo\\src\\big-file.ts · 58 KB · (Orca-Dev)"'))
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
  const pt = getPanelStrings('pt-BR')
  assert.equal(en.drawerFlowLabel, 'Flow')
  assert.equal(en.drawerDoneTitle, 'Ready when')
  assert.equal(en.drawerExpand, 'Expand')
  assert.equal(en.drawerCollapse, 'Collapse')
  assert.equal(en.drawerOpenChat, 'Open chat ↗')
  assert.equal(en.insightsAuditTitle, 'Audit, Skills & Time')
  assert.equal(en.insightsBucketWorkers, 'Completed workers')
  assert.equal(en.insightsBucketInProgress, 'In progress')
  assert.equal(en.insightsTimePending('Validator · CI'), 'Pending: Validator · CI')
  assert.equal(en.execInspectorHintOpen, 'Click a bot or bar to open the Inspector')
  assert.equal(en.execInspectorClose, '× Close')
  assert.equal(en.insightsKpiSlicingValue(3, 2), '3 stages · 2 workers')
  assert.equal(pt.insightsKpiSlicingValue(1, 1), '1 estágio · 1 worker')
  assert.equal(en.insightsKpiSkillsReadValue(2, 4), '2 / 4 read')
  assert.equal(en.insightsTimeWaitingLabel, 'Waiting:')
  assert.equal(en.insightsLongStatusTruncated, 'Truncated')
  assert.equal(en.insightsLongStatusOk, 'OK')
  assert.equal(translateUiTextToEnglish('Clique em um bot ou barra para abrir o Inspetor'), 'Click a bot or bar to open the Inspector')
  assert.equal(translateUiTextToEnglish('× Fechar'), '× Close')
  assert.equal(translateUiTextToEnglish('Aguardando:'), 'Waiting:')
  assert.equal(translateUiTextToEnglish('Sem manifesto formal'), 'No formal manifesto')
  assert.equal(translateUiTextToEnglish('Corte OpenCode: 50 KB'), 'OpenCode cutoff: 50 KB')
  assert.equal(translateUiTextToEnglish('Fluxo'), 'Flow')
  assert.equal(translateUiTextToEnglish('Pronto quando'), 'Ready when')
  assert.equal(translateUiTextToEnglish('▸ Expandir'), '▸ Expand')
  assert.equal(translateUiTextToEnglish('▾ Recolher'), '▾ Collapse')
  assert.equal(translateUiTextToEnglish('Auditoria, Skills & Tempo'), 'Audit, Skills & Time')
  assert.equal(translateUiTextToEnglish('Workers concluídos'), 'Completed workers')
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
    { nodeType: 3, nodeValue: 'Aguardando:' }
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
    '.insights-audit-title'
  ]) {
    assert.ok(seenSelector.includes(token), `selector EN ausente: ${token}`)
  }
  assert.deepEqual(
    list.map((node) => node.nodeValue),
    ['Flow', '▸ Expand', 'Audit, Skills & Time', 'Waiting:']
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
  assert.ok(ptHtml.includes('2 estágios · 2 workers'))
  assert.ok(ptHtml.includes('Sem manifesto formal'))
  const enHtml = renderItemInsightsHtml({ loading: false, insights }, en)
  assert.ok(enHtml.includes('2 stages'))
  assert.ok(enHtml.includes('1h34m elapsed (45m in workers)'))
  assert.ok(enHtml.includes('2 stages · 2 workers'))
  assert.ok(enHtml.includes('No formal manifesto'))
})
