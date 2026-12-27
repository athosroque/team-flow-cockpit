import { assert, test } from 'orca/testing'
import { getPanelStrings } from './data/i18n'
import { renderItemInsightsHtml } from './data/item-insights-view'
import type { ItemInsights, TaskFlowItem } from './types'
import { readPanelCss } from './panel-css-helper'
import { resolveDrawerPr } from './panel/item-drawer-parts/header-participants'

const pt = getPanelStrings('pt-BR')
const en = getPanelStrings('en')

function baseInsights(overrides: Partial<ItemInsights> = {}): ItemInsights {
  return {
    itemNumber: 192,
    found: true,
    generatedAtMs: 1_700_000_000_000,
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false },
    ...overrides
  }
}

function makeItem(overrides: Partial<TaskFlowItem> = {}): TaskFlowItem {
  return {
    number: 192,
    title: 'Item 192',
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead',
    currentStage: 'autor',
    nextStepLabel: '',
    status: 'in-progress',
    progressPct: 50,
    linkedDispatches: [],
    updatedAtMs: 1_700_000_000_000,
    ...overrides
  }
}

test('Item 192 P1.7: LEITURAS LONGAS com subtítulo explícito e basename preservado ao truncar', () => {
  const longPath = 'C:\\repo\\app\\src\\panel\\item-drawer-parts\\tokens-cost-view.ts'
  const hugeDirPath = `C:\\repo\\${'a'.repeat(48)}\\tokens-cost-view.ts`
  const insights = baseInsights({
    skills: {
      prescribed: [],
      read: [],
      comparison: [],
      longReads: [
        {
          sessionId: 's1',
          path: longPath,
          outputBytes: 36_864,
          truncated50k: false,
          sources: ['W#1', 'W#2']
        },
        {
          sessionId: 's2',
          path: hugeDirPath,
          outputBytes: 20_480,
          truncated50k: false
        }
      ]
    }
  })
  const html = renderItemInsightsHtml({ loading: false, insights }, pt)
  assert.ok(html.includes('insights-kpi-label">Leituras longas</span>'))
  assert.ok(html.includes('Corte OpenCode: 50 KB'))
  assert.equal(html.includes('Arquivos &gt; 50 KB'), false)
  assert.equal(html.includes('Arquivos > 50 KB'), false)
  assert.ok(html.includes('insights-subpanel-title insights-block-title">Leituras longas</span>'))
  assert.ok(html.includes('…/item-drawer-parts/tokens-cost-view.ts'))
  assert.ok(html.includes('…/tokens-cost-view.ts'))
  assert.ok(html.includes(`title="${longPath} · 36 KB`))
  assert.ok(html.includes(`title="${hugeDirPath} · 20 KB`))
  assert.ok(html.includes('data-audit-reader-label="W1"'))
  assert.ok(html.includes('(W1, W2)'))
  assert.equal(html.includes('W#1'), false)

  const enHtml = renderItemInsightsHtml({ loading: false, insights }, en)
  assert.ok(enHtml.includes('insights-kpi-label">Long reads</span>'))
  assert.ok(enHtml.includes('OpenCode cutoff: 50 KB'))
  assert.ok(enHtml.includes('insights-subpanel-title insights-block-title">Long reads</span>'))
})

test('Item 192 P1.7: ondas vs workers no KPI de Fatiamento', () => {
  const insights = baseInsights({
    triage: {
      found: false,
      hasFormalManifesto: false,
      detectedStagesCount: 3,
      detectedWorkersCount: 4,
      detectedWavesCount: 3,
      sourceEventIds: [],
      scout: 'unknown',
      stages: []
    }
  })
  const ptHtml = renderItemInsightsHtml({ loading: false, insights }, pt)
  assert.ok(ptHtml.includes('3 ondas · 4 workers'))
  assert.equal(ptHtml.includes('3 estágios · 4 workers'), false)
  const enHtml = renderItemInsightsHtml({ loading: false, insights }, en)
  assert.ok(enHtml.includes('3 waves · 4 workers'))

  const equalWorkers = baseInsights({
    triage: {
      found: false,
      detectedStagesCount: 1,
      detectedWorkersCount: 1,
      detectedWavesCount: 1,
      sourceEventIds: [],
      scout: 'unknown',
      stages: []
    }
  })
  assert.ok(renderItemInsightsHtml({ loading: false, insights: equalWorkers }, pt).includes('1 estágio · 1 worker'))
})

test('Item 192 P1.7: parede vs esforço dos workers na Distribuição de Tempo', () => {
  const wallMs = 36 * 60_000
  const effortMs = 45 * 60_000
  const insights = baseInsights({
    time: {
      totalMs: wallMs,
      workersCompletedMs: wallMs,
      workersEffortMs: effortMs,
      buckets: [{ key: 'workers', ms: wallMs, pct: 100, intervalCount: 2 }],
      overlapsResolvedByUnion: false
    }
  })
  const ptHtml = renderItemInsightsHtml({ loading: false, insights }, pt)
  assert.ok(ptHtml.includes('36m parede (45m esforço)'))
  assert.ok(ptHtml.includes('data-workers-wall-effort="1"'))
  const enHtml = renderItemInsightsHtml({ loading: false, insights }, en)
  assert.ok(enHtml.includes('36m wall (45m effort)'))

  const minorEffort = baseInsights({
    time: {
      totalMs: wallMs,
      workersCompletedMs: wallMs,
      workersEffortMs: wallMs + 30_000,
      buckets: [{ key: 'workers', ms: wallMs, pct: 100, intervalCount: 1 }],
      overlapsResolvedByUnion: false
    }
  })
  const minorHtml = renderItemInsightsHtml({ loading: false, insights: minorEffort }, pt)
  assert.equal(minorHtml.includes('parede'), false)
  assert.equal(minorHtml.includes('data-workers-wall-effort'), false)

  const toolActiveFallback = baseInsights({
    time: {
      totalMs: wallMs,
      toolActiveDurationMs: wallMs,
      workersEffortMs: effortMs,
      buckets: [{ key: 'workers', intervalCount: 0, unavailable: true }],
      overlapsResolvedByUnion: false
    }
  })
  assert.ok(
    renderItemInsightsHtml({ loading: false, insights: toolActiveFallback }, pt).includes(
      '36m parede (45m esforço)'
    )
  )
})

test('Item 192 P1.5: DISTRIBUIÇÃO DE TEMPO usa cores coerentes por papel (azul/roxo/verde)', () => {
  const css = readPanelCss()
  const colorFor = (key: string): string => {
    const match = new RegExp(
      `\\.drawer \\.insights-time-seg\\.is-${key}[^{]*\\{[^}]*background:\\s*([^;]+);`
    ).exec(css)
    assert.ok(match, `cor de ${key} ausente`)
    return match![1].trim()
  }
  const workers = colorFor('workers')
  const inProgress = colorFor('inProgress')
  const validator = colorFor('validator')
  const coordination = colorFor('coordination')
  const ci = colorFor('ci')
  assert.ok(workers.includes('var(--tf-bot-green)'), `workers deve ser verde: ${workers}`)
  assert.ok(inProgress.includes('var(--tf-bot-green-strong)'), `inProgress deve ser verde: ${inProgress}`)
  assert.ok(validator.includes('var(--tf-bot-handoff)'), `validator deve ser roxo: ${validator}`)
  assert.ok(coordination.includes('var(--tf-bot-chat)'), `coordination deve ser azul: ${coordination}`)
  assert.equal(ci.includes('var(--tf-bot-green)'), false)
  assert.equal(ci.includes('var(--tf-bot-handoff)'), false)
  assert.equal(ci.includes('var(--tf-bot-chat)'), false)
  assert.equal(new Set([workers, inProgress, validator, coordination, ci]).size, 5)
})

test('Item 192 P2.9: controles expandir/recolher unificados e Drawer sem overflow horizontal', () => {
  const css = readPanelCss()
  const toggleRule = /\.drawer-collapse-toggle,\s*\.desc-toggle\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(toggleRule.includes('border: 1px solid var(--tf-border);'))
  assert.ok(toggleRule.includes('background: var(--tf-card);'))
  assert.ok(toggleRule.includes('border-radius: 999px;'))
  assert.ok(toggleRule.includes('font-size: 11px;'))
  assert.ok(toggleRule.includes('font-weight: 700;'))
  assert.match(css, /\.drawer-collapse-toggle:hover,\s*\.desc-toggle:hover\s*\{[^}]*border-color:\s*var\(--tf-wait\)/s)
  assert.match(css, /\.drawer-collapse-toggle:focus-visible,\s*\.desc-toggle:focus-visible\s*\{[^}]*--orca-ring/s)
  const taskHead = /\.task-checklist-head\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(taskHead.includes('font-size: 11px;'))
  assert.ok(taskHead.includes('font-weight: 700;'))

  const drawerRule = /\.drawer\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(drawerRule.includes('max-width: 100vw;'))
  assert.ok(drawerRule.includes('min-width: 0;'))
  assert.ok(drawerRule.includes('box-sizing: border-box;'))
  const actionsRule = /\.inspector-actions\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(actionsRule.includes('flex-wrap: wrap;'))
  assert.ok(actionsRule.includes('min-width: 0;'))
  const contentRule = /\.drawer-content\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(contentRule.includes('min-width: 0;'))
  assert.ok(contentRule.includes('box-sizing: border-box;'))
  const footerRule = /\.drawer-footer\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(footerRule.includes('min-width: 0;'))
  assert.ok(footerRule.includes('max-width: 100%;'))
  const ghostRule = /\.ghost-btn\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(ghostRule.includes('max-width: 100%;'))
  assert.ok(ghostRule.includes('overflow: hidden;'))
  const longPathRule = /\.drawer \.insights-long-path\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(longPathRule.includes('overflow-wrap: anywhere;'))
  assert.ok(longPathRule.includes('white-space: normal;'))
})

test('Item 192 P0.1: resolveDrawerPr usa fallback insights.resolvedPr e destaca status real', () => {
  const resolved: ItemInsights = baseInsights({
    resolvedPr: {
      url: 'https://github.com/acme/repo/pull/87',
      number: 87,
      state: 'merged',
      source: 'close-note'
    }
  })
  const merged = resolveDrawerPr(makeItem(), resolved, pt)
  assert.equal(merged.hasPr, true)
  assert.equal(merged.url, 'https://github.com/acme/repo/pull/87')
  assert.equal(merged.number, 87)
  assert.equal(merged.label, 'PR #87 · Mergeado')
  assert.equal(merged.tone, 'merged')
  assert.equal(resolveDrawerPr(makeItem(), resolved, en).label, 'PR #87 · Merged')

  const open = resolveDrawerPr(
    makeItem(),
    baseInsights({ resolvedPr: { url: 'https://github.com/acme/repo/pull/88', number: 88, state: 'open' } }),
    pt
  )
  assert.equal(open.label, 'PR #88 · Aberto')
  assert.equal(resolveDrawerPr(makeItem(), baseInsights({ resolvedPr: { url: 'https://github.com/acme/repo/pull/88', number: 88, state: 'open' } }), en).label, 'PR #88 · Open')

  const closed = resolveDrawerPr(
    makeItem(),
    baseInsights({ resolvedPr: { url: 'https://github.com/acme/repo/pull/89', number: 89, state: 'closed' } }),
    pt
  )
  assert.equal(closed.label, 'PR #89 · Fechado')
  assert.equal(resolveDrawerPr(makeItem(), baseInsights({ resolvedPr: { url: 'https://github.com/acme/repo/pull/89', number: 89, state: 'closed' } }), en).label, 'PR #89 · Closed')

  const itemWins = resolveDrawerPr(
    makeItem({
      linkedPrUrl: 'https://github.com/acme/repo/pull/90',
      linkedPrNumber: 90,
      linkedPrState: 'open'
    }),
    resolved,
    pt
  )
  assert.equal(itemWins.url, 'https://github.com/acme/repo/pull/90')
  assert.equal(itemWins.label, 'PR #90 · Aberto')

  const none = resolveDrawerPr(makeItem(), baseInsights(), pt)
  assert.equal(none.hasPr, false)
  assert.equal(none.label, '')
})
