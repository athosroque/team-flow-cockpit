import { assert, test } from 'orca/testing'
import { readPanelCss } from './panel-css-helper'
import type { ItemInsights } from './types'
import { NOW, makeItem, emptyInsights, overlapInsights146, fullInsights143, fastInsights146, slowInsights145, prepareTest, findItem, countInsightsRequests, cssRule, clickDrawerControl, handoffAndAuditFixture } from './panel-frame-insights-dom-test-helpers'

test('Drawer Insights: renderiza workers, manifesto, skills/leituras longas e tempo com checklist intacto', async () => {
  const harness = await prepareTest()
  harness.responders.set(143, () => fullInsights143())
  harness.openItem(findItem(harness, 143))
  await harness.flush()

  const graphHtml = harness.drawer.innerHTML
  assert.ok(graphHtml.includes('data-exec-graph'))
  assert.ok(graphHtml.includes('data-exec-inspector-hint="1"'))
  assert.ok(graphHtml.includes('Clique em um bot ou barra para abrir o Inspetor'))
  assert.equal(graphHtml.includes('exec-gantt-tooltip'), false)
  assert.equal(graphHtml.includes('data-exec-inspector="1"'), false)
  clickDrawerControl(harness, { execGraphNode: 'worker:ctx_a1' })
  assert.ok(harness.drawer.innerHTML.includes('data-exec-inspector-node="worker:ctx_a1"'))
  clickDrawerControl(harness, { execView: 'list' })
  const html = harness.drawer.innerHTML
  assert.ok(html.includes('data-dom-key="drawer-insights"'))
  for (const blockKey of [
    'drawer-insights-triage',
    'drawer-insights-skills',
    'drawer-insights-long-reads',
    'drawer-insights-time'
  ]) {
    assert.ok(html.includes(`data-dom-key="${blockKey}"`), `bloco ${blockKey} ausente`)
  }
  assert.ok(html.includes('data-insights-audit-expanded="true"'))
  assert.equal(html.includes('data-dom-key="drawer-insights-body" hidden'), false)

  // Ponto #1: WORKERS ACIONADOS removida; worker unificado em EXECUÇÕES com estágio/título.
  assert.equal(html.includes('drawer-insights-workers'), false)
  assert.equal(html.includes('Workers acionados'), false)
  assert.equal(html.includes('WORKERS ACIONADOS'), false)
  assert.ok(html.includes('data-dom-key="exec-block:143"'))
  assert.ok(html.includes('Worker #1 · Estágio 1/3'))
  assert.ok(html.includes('Worker #2 · Micro-fix'))
  assert.ok(html.includes('title="Worker #1 · Estágio 1/3 · Implementar bloco de insights"'))
  assert.ok(html.includes('Implementar bloco de insights'))
  assert.ok(html.includes('Ajustar CSS responsivo'))
  assert.ok(html.includes('opencode-go/deepseek-v4.1-flash#max'))
  assert.ok(html.includes('opencode-go/deepseek-v4.1-flash#high'))
  assert.ok(html.includes('1h0m0s'))
  assert.ok(html.includes('12m34s'))
  assert.equal((html.match(/class="pill insights-ctx-pill insights-ctx-alert"/g) ?? []).length, 1)
  assert.ok(html.includes('310,0k > 300k'))
  assert.ok(html.includes('82,0k'))
  assert.equal(html.includes('insights-ctx-pill insights-ctx-alert" title="Pico de contexto: 82,0k'), false)

  // Bento — 3 mini-KPIs
  assert.ok(html.includes('insights-kpi-strip'))
  assert.equal((html.match(/class="insights-kpi-card"/g) ?? []).length, 3)
  assert.ok(html.includes('Auditoria, Skills &amp; Tempo'))
  assert.ok(html.includes('Fatiamento'))
  assert.ok(html.includes('2 estágios · 2 workers'))
  assert.ok(html.includes('Perfil M'))
  assert.ok(html.includes('Estratégia: paralelo com validador dedicado'))
  assert.ok(html.includes('paralelo com validador dedicado; revisão local antes do merge'))
  assert.ok(html.includes('2 / 3 lidas'))
  assert.ok(html.includes('67% aderência'))
  assert.ok(html.includes('1 truncado'))
  assert.ok(html.includes('2 leituras longas · Corte OpenCode: 50 KB'))

  // Manifesto acessível/compacto (details)
  assert.ok(html.includes('Estágios do manifesto (2)'))
  assert.ok(html.includes('Scout: Dispensado'))
  assert.ok(html.includes('Estágio 1'))
  assert.ok(html.includes('Implementar view browser-safe'))
  assert.ok(html.includes('Estágio 2'))
  assert.ok(html.includes('Validar integração no Drawer'))
  assert.ok(html.includes('concluído'))
  assert.ok(html.includes('em andamento'))
  assert.equal(html.includes('data-dom-key="drawer-insights-triage"') && html.includes('insights-kpi-card'), true)

  // Chips de Skills com leitores/estado
  assert.ok(html.includes('Skills (Prescritas vs. Lidas)'))
  assert.ok(html.includes('insights-skills-wrap'))
  assert.ok(html.includes('insights-skill-chip is-read" data-skill-status="read"'))
  assert.ok(html.includes('✓ clean-code'))
  assert.ok(html.includes('✓ frontend-design'))
  assert.ok(html.includes('insights-skill-chip is-unread" data-skill-status="unread"'))
  assert.ok(html.includes('○ verify-changes'))
  assert.ok(html.includes('insights-skill-chip is-extra" data-skill-status="extra"'))
  assert.ok(html.includes('✓ orca-cli'))
  assert.ok(html.includes('insights-reader-badge is-miss">Não lida</span>'))
  assert.equal(html.includes('Lida ✓'), false)
  assert.equal(html.includes('Não lida ○'), false)

  // Leituras longas com status coerente e barra até 50 KB
  assert.ok(html.includes('Leituras longas'))
  assert.ok(html.includes('Corte OpenCode: 50 KB'))
  assert.equal(html.includes('Arquivos &gt; 50 KB'), false)
  assert.ok(html.includes('…/docs/CODEBASE_MAP.md'))
  assert.ok(html.includes('53 KB'))
  assert.ok(html.includes('33 KB'))
  assert.ok(html.includes('insights-long-status is-trunc">Truncado</span>'))
  assert.ok(html.includes('insights-long-status is-ok">OK</span>'))
  assert.ok(html.includes('width:100%'))
  assert.ok(html.includes('width:66%'))
  assert.equal(html.includes('&gt; 50 KB (truncado)'), false)
  assert.ok(html.includes('Skills do Antigravity indisponíveis'))
  assert.ok(html.includes('Banco do OpenCode indisponível'))

  // Distribuição de tempo em pílulas + pendências reais com chips
  assert.ok(html.includes('Distribuição de tempo'))
  assert.ok(html.includes('100% sobre tempo efetivo'))
  assert.ok(html.includes('insights-time-bar'))
  assert.ok(html.includes('insights-time-pills'))
  assert.ok(html.includes('insights-time-seg is-workers'))
  assert.ok(html.includes('width:72.3%'))
  assert.ok(html.includes('insights-time-seg is-coordination'))
  assert.ok(html.includes('width:27.7%'))
  assert.ok(html.includes('1h12m · 72,3%'))
  assert.ok(html.includes('27m · 27,7%'))
  assert.ok(html.includes('>Aguardando:</span>'))
  assert.ok(html.includes('<span class="insights-pending-chip">Validador</span>'))
  assert.ok(html.includes('<span class="insights-pending-chip">CI</span>'))
  assert.equal(html.includes('Pendentes:'), false)
  assert.equal(html.includes('— sem dados'), false)
  for (const key of ['validator', 'ci']) {
    assert.equal(html.includes(`data-time-bucket="${key}"`), false, `bucket ${key} pendente não deve renderizar linha`)
  }
  assert.equal(html.includes('0s · 0,0%'), false)
  assert.equal(html.includes('>0,0%<'), false)
  assert.ok(html.includes('Sobreposições resolvidas por união de intervalos'))

  // Hierarquia: metadados → Tarefas (barra de progresso) → PRONTO QUANDO → EXECUÇÕES → Auditoria
  assert.ok(html.includes('task-checklist-slot'))
  assert.ok(html.includes('task-checklist-label">Tarefas</span>'))
  assert.ok(html.includes('task-checklist-count">1/2</span>'))
  assert.ok(html.includes('Revisar insights'))
  assert.ok(html.includes('task-checklist-progress'))
  assert.ok(html.includes('role="progressbar"'))
  assert.ok(html.includes('aria-valuenow="1"'))
  assert.ok(html.includes('aria-valuemax="2"'))
  assert.ok(html.includes('width:50%'))
  const propsPos = html.indexOf('data-dom-key="drawer-props"')
  const tasksPos = html.indexOf('task-checklist-slot')
  const donePos = html.indexOf('data-dom-key="drawer-done"')
  const execPos = html.indexOf('data-dom-key="exec-block:143"')
  const auditPos = html.indexOf('data-dom-key="drawer-insights"')
  assert.ok(propsPos >= 0 && tasksPos > propsPos, 'Tarefas deve vir logo após os metadados do topo')
  assert.ok(donePos > tasksPos, 'PRONTO QUANDO deve vir depois de Tarefas')
  assert.ok(execPos > donePos, 'EXECUÇÕES deve vir depois de PRONTO QUANDO')
  assert.ok(auditPos > execPos, 'Auditoria, Skills & Tempo deve ficar no final')
  assert.equal(html.includes('Exportar MD'), false)
  assert.equal(html.includes('Importar MD'), false)

  // Cache válido (mesmo updatedAtMs dentro do TTL) evita nova RPC ao reprocessar snapshot
  assert.equal(countInsightsRequests(harness, 143), 1)
  await harness.updateSnapshot({})
  assert.equal(countInsightsRequests(harness, 143), 1)
  assert.ok(harness.drawer.innerHTML.includes('<span class="insights-pending-chip">Validador</span>'))

  // Higiene de CSS: escopo .drawer .insights-*, box-sizing/min-width/wrap, Bento e cores semânticas
  const css = readPanelCss()
  const sectionRule = cssRule(css, '.drawer .insights-section')
  assert.ok(sectionRule.includes('box-sizing: border-box;'))
  assert.ok(sectionRule.includes('min-width: 0;'))
  assert.ok(sectionRule.includes('overflow-wrap: anywhere;'))
  const subpanelRule = cssRule(css, '.drawer .insights-subpanel')
  assert.ok(subpanelRule.includes('min-width: 0;'))
  assert.ok(subpanelRule.includes('border:'))
  const kpiStripRule = cssRule(css, '.drawer .insights-kpi-strip')
  assert.ok(kpiStripRule.includes('grid-template-columns: repeat(3, minmax(0, 1fr));'))
  const skillChipRule = cssRule(css, '.drawer .insights-skill-chip')
  assert.ok(skillChipRule.includes('flex-wrap: wrap;'))
  assert.ok(skillChipRule.includes('min-width: 0;'))
  const longRowRule = cssRule(css, '.drawer .insights-long-row')
  assert.ok(longRowRule.includes('flex-wrap: wrap;'))
  assert.ok(longRowRule.includes('min-width: 0;'))
  for (const selector of [
    '.drawer .insights-ctx-alert',
    '.drawer .insights-kpi-value.is-warn',
    '.drawer .insights-long-status.is-trunc',
    '.drawer .insights-long-status.is-ok',
    '.drawer .insights-reader-badge',
    '.drawer .insights-reader-badge.is-miss'
  ]) {
    assert.ok(cssRule(css, selector).length > 0, `regra ${selector} ausente`)
  }
  for (const selector of [
    '.drawer .insights-reader-badge.is-worker',
    '.drawer .insights-reader-badge.is-handoff',
    '.drawer .insights-reader-badge.is-principal',
    '.drawer .insights-reader-badge.is-validator'
  ]) {
    assert.ok(css.includes(selector), `seletor de badge ausente: ${selector}`)
  }
  assert.equal(css.includes('.exec-gantt-tooltip'), false, 'card redundante .exec-gantt-tooltip deve ser removido do CSS')
  const segmentColors: string[] = []
  for (const key of ['workers', 'inProgress', 'validator', 'ci', 'coordination']) {
    const match = new RegExp(
      `\\.drawer \\.insights-time-seg\\.is-${key}[^{]*\\{[^}]*background:\\s*([^;]+);`
    ).exec(css)
    assert.ok(match, `cor do segmento ${key} ausente`)
    segmentColors.push(match![1].trim())
  }
  assert.equal(new Set(segmentColors).size, 5, 'os 5 segmentos de tempo devem ter cores distintas')
  assert.ok(css.includes('@media (max-width: 480px)'))
  assert.ok(css.includes('.drawer .insights-kpi-strip { grid-template-columns: minmax(0, 1fr); }'))
  assert.ok(css.includes('.drawer-collapse-toggle'))
  assert.ok(css.includes('.drawer-flow'))
  assert.ok(css.includes('.exec-handoff-workers'))
  assert.ok(css.includes('.task-checklist-progress'))
  assert.equal(/^\s*\.insights-/m.test(css), false, 'nenhum seletor novo pode ficar fora de .drawer .insights-*')

  harness.closeDrawer()
})

test('Drawer Insights: idioma en traduz os rótulos dos blocos Bento', async () => {
  const harness = await prepareTest()
  await harness.updateSnapshot({ language: 'en' })
  harness.responders.set(143, () => fullInsights143())
  harness.openItem(findItem(harness, 143))
  await harness.flush()

  const html = harness.drawer.innerHTML
  assert.ok(html.includes('Audit, Skills &amp; Time'))
  assert.ok(html.includes('Ready when'))
  assert.ok(html.includes('▾ Collapse'))
  assert.ok(html.includes('Audit, Skills &amp; Time'))
  assert.ok(html.includes('Slicing'))
  assert.ok(html.includes('2 stages · 2 workers'))
  assert.ok(html.includes('Profile M'))
  assert.ok(html.includes('Scout: Skipped'))
  assert.ok(html.includes('Stage 1'))
  assert.ok(html.includes('Strategy: '))
  assert.ok(html.includes('Manifest stages (2)'))
  assert.ok(html.includes('Skills (Prescribed vs. Read)'))
  assert.ok(html.includes('✓ clean-code'))
  assert.ok(html.includes('○ verify-changes'))
  assert.ok(html.includes('Unread'))
  assert.ok(html.includes('2 / 3 read'))
  assert.ok(html.includes('67% adherence'))
  assert.ok(html.includes('1 truncated'))
  assert.ok(html.includes('2 long reads · OpenCode cutoff: 50 KB'))
  assert.ok(html.includes('Long reads'))
  assert.ok(html.includes('OpenCode cutoff: 50 KB'))
  assert.ok(html.includes('Truncated'))
  assert.ok(html.includes('>OK<'))
  assert.ok(html.includes('Time distribution'))
  assert.ok(html.includes('100% over effective time'))
  assert.ok(html.includes('Completed workers'))
  assert.ok(html.includes('Coordination'))
  assert.ok(html.includes('Waiting:'))
  assert.ok(html.includes('<span class="insights-pending-chip">Validator</span>'))
  assert.ok(html.includes('<span class="insights-pending-chip">CI</span>'))
  assert.ok(html.includes('Overlaps resolved by interval union'))
  assert.equal(html.includes('— no data'), false)

  assert.equal(html.includes('Workers dispatched'), false)
  assert.equal(html.includes('Workers acionados'), false)
  assert.equal(html.includes('Triagem / Fatiamento'), false)
  assert.equal(html.includes('Distribuição de tempo'), false)
  assert.equal(html.includes('Sobreposições resolvidas'), false)
  assert.equal(html.includes('Pendentes:'), false)
  assert.equal(html.includes('Aguardando:'), false)
  assert.equal(html.includes('Workers concluídos'), false)
  assert.equal(html.includes('Pronto quando'), false)
  assert.equal(html.includes('Auditoria, Skills &amp; Tempo'), false)
  assert.equal(html.includes('Fatiamento'), false)
  assert.equal(html.includes('Sem manifesto formal'), false)
  assert.equal(html.includes('Corte OpenCode'), false)
  assert.equal(html.includes('Truncado<'), false)
  assert.equal(html.includes('Não lida'), false)

  harness.closeDrawer()
})

test('Drawer Insights: item sem dados e RPC indisponível degradam em silêncio sem quebrar o Drawer', async () => {
  const harness = await prepareTest()
  harness.responders.set(144, () => emptyInsights(144, { found: true }))
  harness.responders.set(147, () => {
    throw new Error('RPC indisponível')
  })
  harness.responders.set(148, () => ({ revision: 1 }))

  harness.openItem(findItem(harness, 144))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('ITEM #144'))
  assert.ok(html.includes('Sem telemetria detalhada registrada para este item'))
  for (const blockKey of [
    'drawer-insights-workers',
    'drawer-insights-triage',
    'drawer-insights-skills',
    'drawer-insights-time'
  ]) {
    assert.equal(html.includes(blockKey), false, `estado vazio não deve renderizar ${blockKey}`)
  }
  assert.equal(html.includes('insights-error'), false)

  harness.openItem(findItem(harness, 147))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('ITEM #147'))
  assert.ok(html.includes('Sem telemetria detalhada registrada para este item'))
  assert.equal(html.includes('RPC indisponível'), false)
  assert.equal(countInsightsRequests(harness, 147), 1)
  await harness.updateSnapshot({})
  assert.equal(countInsightsRequests(harness, 147), 1, 'fallback fica em cache no TTL')

  harness.openItem(findItem(harness, 148))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('ITEM #148'))
  assert.ok(html.includes('Sem telemetria detalhada registrada para este item'))
  assert.equal(html.includes('drawer-insights-workers'), false)

  harness.closeDrawer()
})

test('Drawer Insights: soma de percentuais > 100% normaliza segmentos sem recorte e preserva legenda', async () => {
  const harness = await prepareTest()
  harness.responders.set(146, () => overlapInsights146())
  harness.openItem(findItem(harness, 146))
  await harness.flush()

  const html = harness.drawer.innerHTML
  const bar = /<div class="insights-time-bar"[\s\S]*?<\/div>/.exec(html)?.[0] ?? ''
  assert.ok(bar.includes('insights-time-seg is-workers'))
  const widths = [...bar.matchAll(/style="width:([0-9.]+)%"/g)].map((match) => Number(match[1]))
  assert.equal(widths.length, 3)
  const sum = widths.reduce((total, width) => total + width, 0)
  assert.ok(sum <= 100, `soma das larguras ${sum}% não pode exceder 100%`)
  assert.ok(sum > 99.9, `soma das larguras ${sum}% deve preencher a barra`)
  for (const [key, expected] of [
    ['workers', '65,0%'],
    ['validator', '30,0%'],
    ['ci', '20,0%']
  ] as const) {
    const row = new RegExp(`data-time-bucket="${key}"[\\s\\S]*?</div>`).exec(html)?.[0] ?? ''
    assert.ok(row.includes(expected), `legenda de ${key} deve manter ${expected}`)
  }
  assert.ok(html.includes('insights-overlap-note'))

  harness.closeDrawer()
})

test('Drawer Item 182: action:item-insights repassa linkedPrState/linkedPrChecks do item', async () => {
  const harness = await prepareTest()
  const item = makeItem(182, 'Item com PR e checks', {
    linkedPrState: 'merged',
    linkedPrChecks: 'passed',
    linkedDispatches: ['ctx_pr_182']
  })
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({ items: [...snapshot.items, item] })
  harness.responders.set(182, () => emptyInsights(182))
  harness.openItem(findItem(harness, 182))
  await harness.flush()
  const request = harness.requests
    .filter(
      (entry) => entry.name === 'action:item-insights' && entry.input?.itemNumber === 182
    )
    .at(-1)
  assert.ok(request, 'request action:item-insights do item 182 ausente')
  assert.equal(request!.input.linkedPrState, 'merged')
  assert.equal(request!.input.linkedPrChecks, 'passed')
})

test('Drawer Insights: race condition descarta resposta atrasada do item A ao trocar para o item B', async () => {
  const harness = await prepareTest()
  let resolveSlow: (value: ItemInsights) => void = () => undefined
  const slowPromise = new Promise<ItemInsights>((resolvePromise) => {
    resolveSlow = resolvePromise
  })
  harness.responders.set(145, () => slowPromise)
  harness.responders.set(146, () => fastInsights146())

  harness.openItem(findItem(harness, 145))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('Item lento A'))
  assert.ok(html.includes('data-dom-key="drawer-insights"'))
  assert.ok(html.includes('Carregando telemetria do item...'))
  const firstRequest = harness.requests.find(
    (request) => request.name === 'action:item-insights' && request.input?.itemNumber === 145
  )
  assert.ok(firstRequest)
  assert.equal(firstRequest!.input.ownerBotId, 'bot-team')
  assert.deepEqual(firstRequest!.input.linkedDispatches, ['ctx_race_a'])
  assert.equal(firstRequest!.input.updatedAtMs, NOW)

  harness.openItem(findItem(harness, 146))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('ITEM #146'))
  assert.ok(html.includes('Item rápido B'))
  assert.ok(html.includes('Worker #1'))
  assert.ok(html.includes('data-exec-graph="1"'))
  assert.ok(html.includes('1 estágio · 1 worker'))
  assert.ok(html.includes('Sem manifesto formal'))
  assert.equal(html.includes('Sem Manifesto de Divisão registrado'), false)
  assert.equal(html.includes('data-dom-key="drawer-insights-skills"'), false)
  assert.equal(html.includes('data-dom-key="drawer-insights-long-reads"'), false)
  assert.equal(html.includes('Nenhuma skill ou leitura longa registrada'), false)
  assert.ok(html.includes('0 prescritas'))
  assert.ok(html.includes('0 truncados'))
  assert.equal((html.match(/class="insights-time-seg /g) ?? []).length, 4)
  for (const key of ['workers', 'validator', 'ci', 'coordination']) {
    assert.ok(html.includes(`insights-time-seg is-${key}`), `segmento ${key} ausente`)
  }

  resolveSlow(slowInsights145())
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('ITEM #146'))
  assert.ok(html.includes('data-exec-graph="1"'))
  assert.equal(html.includes('SLOW_MARKER_145'), false, 'resposta atrasada de A não pode sobrescrever B')
  assert.equal(html.includes('Carregando telemetria do item...'), false)
  assert.equal(countInsightsRequests(harness, 145), 1)
  assert.equal(countInsightsRequests(harness, 146), 1)

  harness.closeDrawer()
})

test('Item 188: mini-badges de leitor (W#1, Orca-Dev, Team lead) focam o Inspetor, trocam list->graph e preservam aberto', async () => {
  const harness = await prepareTest()
  const fixture = handoffAndAuditFixture()
  const insights: ItemInsights = {
    ...fixture.insights149,
    skills: {
      ...fixture.insights149.skills,
      prescribed: [{ name: 'clean-code', source: 'manifesto' }],
      comparison: [
        {
          name: 'clean-code',
          status: 'read',
          prescribedBy: ['manifesto'],
          readCount: 1,
          truncated50k: false,
          partial: false,
          maxOutputBytes: 12_000,
          sourceTools: ['read'],
          readers: [
            { label: 'W#1', kind: 'worker', dispatchId: 'ctx_h1' },
            { label: 'Orca-Dev', kind: 'handoff', botId: 'bot-orca-dev', botName: 'Orca-Dev' },
            { label: 'Team lead', kind: 'principal' }
          ]
        }
      ]
    }
  }
  await harness.updateSnapshot({ bots: fixture.bots, items: fixture.items, language: 'pt-BR' })
  harness.responders.set(149, () => insights)
  harness.openItem(findItem(harness, 149))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('Clique em um bot ou barra para abrir o Inspetor'))
  assert.ok(
    html.includes(
      'class="insights-reader-badge is-worker" data-audit-focus-node="ctx_h1" data-audit-reader-kind="worker" data-audit-reader-label="W1" data-audit-reader-dispatch="ctx_h1"'
    )
  )
  assert.ok(
    html.includes(
      'class="insights-reader-badge is-handoff" data-audit-focus-node="bot-orca-dev" data-audit-reader-kind="handoff" data-audit-reader-label="Orca-Dev" data-audit-reader-bot="bot-orca-dev" data-audit-reader-bot-name="Orca-Dev"'
    )
  )
  assert.ok(
    html.includes(
      'class="insights-reader-badge is-principal" data-audit-focus-node="Team lead" data-audit-reader-kind="principal" data-audit-reader-label="Team lead"'
    )
  )

  clickDrawerControl(harness, { execView: 'list' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="list"'))
  const scrolled: unknown[] = []
  const drawerAny = harness.drawer as unknown as { querySelector: (selector: string) => unknown }
  const originalQuerySelector = drawerAny.querySelector
  drawerAny.querySelector = (selector: string) =>
    selector === '.exec-inspector'
      ? { scrollIntoView: (options: unknown) => scrolled.push(options) }
      : null
  try {
    clickDrawerControl(harness, {
      auditFocusNode: 'ctx_h1',
      auditReaderKind: 'worker',
      auditReaderLabel: 'W1',
      auditReaderDispatch: 'ctx_h1'
    })
    html = harness.drawer.innerHTML
    assert.ok(html.includes('data-exec-view-active="graph"'))
    assert.ok(html.includes('data-exec-graph-selected="worker:ctx_h1"'))
    assert.ok(html.includes('data-exec-inspector-node="worker:ctx_h1"'))
    assert.deepEqual(scrolled, [{ behavior: 'smooth', block: 'nearest' }])

    // Clicar de novo no mesmo leitor mantém o Inspetor aberto (sempre foca, nunca fecha)
    clickDrawerControl(harness, {
      auditFocusNode: 'ctx_h1',
      auditReaderKind: 'worker',
      auditReaderLabel: 'W1',
      auditReaderDispatch: 'ctx_h1'
    })
    html = harness.drawer.innerHTML
    assert.ok(html.includes('data-exec-inspector-node="worker:ctx_h1"'))

    clickDrawerControl(harness, {
      auditFocusNode: 'bot-orca-dev',
      auditReaderKind: 'handoff',
      auditReaderLabel: 'Orca-Dev',
      auditReaderBot: 'bot-orca-dev',
      auditReaderBotName: 'Orca-Dev'
    })
    html = harness.drawer.innerHTML
    assert.ok(html.includes('data-exec-graph-selected="handoff:handoff-1"'))
    assert.ok(html.includes('data-exec-inspector-node="handoff:handoff-1"'))
    assert.ok(html.includes('data-exec-inspector-kind="handoff"'))

    clickDrawerControl(harness, {
      auditFocusNode: 'Team lead',
      auditReaderKind: 'principal',
      auditReaderLabel: 'Team lead'
    })
    html = harness.drawer.innerHTML
    assert.ok(html.includes('data-exec-graph-selected="root"'))
    assert.ok(html.includes('data-exec-inspector-node="root"'))
    assert.ok(html.includes('data-exec-inspector-kind="root"'))
  } finally {
    drawerAny.querySelector = originalQuerySelector
  }
  harness.closeDrawer()
})

test('Item 188 DOM: leitura de 22 KB com truncated50k=true aparece OK e 58 KB com truncated50k=true aparece Truncado', async () => {
  const harness = await prepareTest()
  const fixture = handoffAndAuditFixture()
  const insights: ItemInsights = {
    ...fixture.insights149,
    skills: {
      prescribed: [],
      read: [],
      comparison: [],
      longReads: [
        {
          sessionId: 's1',
          path: 'C:\\repo\\src\\small-flagged.ts',
          outputBytes: 22 * 1024,
          truncated50k: true,
          readers: [{ label: 'W#1', kind: 'worker', dispatchId: 'ctx_h1' }]
        },
        {
          sessionId: 's2',
          path: 'C:\\repo\\src\\big-file.ts',
          outputBytes: 58 * 1024,
          truncated50k: true,
          readers: [{ label: 'Orca-Dev', kind: 'handoff', botId: 'bot-orca-dev' }]
        }
      ]
    }
  }
  await harness.updateSnapshot({ bots: fixture.bots, items: fixture.items, language: 'pt-BR' })
  harness.responders.set(149, () => insights)
  harness.openItem(findItem(harness, 149))
  await harness.flush()
  const html = harness.drawer.innerHTML
  assert.ok(html.includes('1 truncado'))
  assert.equal(html.includes('data-dom-key="drawer-insights-skills"'), false)
  const rows = [...html.matchAll(/<li class="insights-long-row">[\s\S]*?<\/li>/g)].map((match) => match[0])
  assert.equal(rows.length, 2)
  const smallRow = rows.find((row) => row.includes('small-flagged.ts')) ?? ''
  const bigRow = rows.find((row) => row.includes('big-file.ts')) ?? ''
  assert.ok(smallRow.includes('22 KB'))
  assert.ok(smallRow.includes('insights-long-status is-ok">OK</span>'))
  assert.equal(smallRow.includes('is-trunc'), false)
  assert.equal(smallRow.includes('is-over'), false)
  assert.equal(smallRow.includes('>Truncado<'), false)
  assert.ok(smallRow.includes('width:44%'))
  assert.ok(bigRow.includes('58 KB'))
  assert.ok(bigRow.includes('insights-long-status is-trunc">Truncado</span>'))
  assert.ok(bigRow.includes('insights-long-fill is-over'))
  assert.ok(bigRow.includes('width:100%'))
  assert.ok(bigRow.includes('insights-reader-badge is-handoff'))
  harness.closeDrawer()
})
