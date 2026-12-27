import { assert, test } from 'orca/testing'
import { readPanelCss } from './panel-css-helper'
import type { ItemInsights } from './types'
import { NOW, makeItem, emptyInsights, overlapInsights146, fullInsights143, fastInsights146, slowInsights145, prepareTest, findItem, countInsightsRequests, cssRule, clickDrawerControl } from './panel-frame-insights-dom-test-helpers'

test('Drawer Insights: renderiza workers, manifesto, skills/leituras longas e tempo com checklist intacto', async () => {
  const harness = await prepareTest()
  harness.responders.set(143, () => fullInsights143())
  harness.openItem(findItem(harness, 143))
  await harness.flush()

  const graphHtml = harness.drawer.innerHTML
  assert.ok(graphHtml.includes('data-exec-graph'))
  assert.ok(graphHtml.includes('data-exec-inspector-node="worker:ctx_a1"'))
  clickDrawerControl(harness, { execView: 'list' })
  const html = harness.drawer.innerHTML
  assert.ok(html.includes('data-dom-key="drawer-insights"'))
  for (const blockKey of [
    'drawer-insights-triage',
    'drawer-insights-skills',
    'drawer-insights-time'
  ]) {
    assert.ok(html.includes(`data-dom-key="${blockKey}"`), `bloco ${blockKey} ausente`)
  }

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

  // Bloco 2 — triagem / manifesto
  assert.ok(html.includes('Auditoria, Skills &amp; Tempo'))
  assert.ok(html.includes('Triagem / Fatiamento'))
  assert.ok(html.includes('Perfil M'))
  assert.ok(html.includes('Scout: Dispensado'))
  assert.ok(html.includes('Estratégia: paralelo com validador dedicado; revisão local antes do merge'))
  assert.ok(html.includes('Estágio 1'))
  assert.ok(html.includes('Implementar view browser-safe'))
  assert.ok(html.includes('Estágio 2'))
  assert.ok(html.includes('Validar integração no Drawer'))
  assert.ok(html.includes('concluído'))
  assert.ok(html.includes('em andamento'))

  // Bloco 3 — skills e leituras longas
  assert.ok(html.includes('Skills (Prescritas vs. Lidas)'))
  assert.ok(html.includes('Lida ✓'))
  assert.ok(html.includes('Não lida ○'))
  assert.ok(html.includes('Extra'))
  assert.ok(html.includes('×2'))
  assert.ok(html.includes('Parcial'))
  assert.ok(html.includes('Truncado &gt; 50 KB'))
  assert.ok(html.includes('Leituras longas / docs grandes'))
  assert.ok(html.includes('…/docs/CODEBASE_MAP.md'))
  assert.ok(html.includes('53 KB'))
  assert.ok(html.includes('33 KB'))
  assert.ok(html.includes('&gt; 50 KB (truncado)'))
  assert.ok(html.includes('Skills do Antigravity indisponíveis'))
  assert.ok(html.includes('Banco do OpenCode indisponível'))

  // Bloco 4 — distribuição de tempo (pendentes agrupados, sem linhas “— sem dados”)
  assert.ok(html.includes('Distribuição de tempo'))
  assert.ok(html.includes('insights-time-bar'))
  assert.ok(html.includes('insights-time-seg is-workers'))
  assert.ok(html.includes('width:72.3%'))
  assert.ok(html.includes('insights-time-seg is-coordination'))
  assert.ok(html.includes('width:27.7%'))
  assert.ok(html.includes('1h12m · 72,3%'))
  assert.ok(html.includes('27m · 27,7%'))
  assert.ok(html.includes('Pendentes: Validador · CI'))
  assert.equal(html.includes('— sem dados'), false)
  for (const key of ['validator', 'ci']) {
    assert.equal(html.includes(`data-time-bucket="${key}"`), false, `bucket ${key} pendente não deve renderizar linha`)
  }
  assert.equal(html.includes('0,0%'), false)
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
  assert.ok(harness.drawer.innerHTML.includes('Pendentes: Validador · CI'))

  // Higiene de CSS: escopo .drawer .insights-*, box-sizing/min-width/wrap e cores distintas
  const css = readPanelCss()
  const sectionRule = cssRule(css, '.drawer .insights-section')
  assert.ok(sectionRule.includes('box-sizing: border-box;'))
  assert.ok(sectionRule.includes('min-width: 0;'))
  assert.ok(sectionRule.includes('overflow-wrap: anywhere;'))
  const rowRule = cssRule(css, '.drawer .insights-skill-row')
  assert.ok(rowRule.includes('flex-wrap: wrap;'))
  assert.ok(rowRule.includes('gap:'))
  assert.ok(rowRule.includes('min-width: 0;'))
  for (const selector of [
    '.drawer .insights-ctx-alert',
    '.drawer .insights-badge-trunc',
    '.drawer .insights-badge-partial',
    '.drawer .insights-skill-status.is-read',
    '.drawer .insights-skill-status.is-unread',
    '.drawer .insights-skill-status.is-extra'
  ]) {
    assert.ok(cssRule(css, selector).length > 0, `regra ${selector} ausente`)
  }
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
  assert.ok(css.includes('.drawer .insights-section '))
  assert.ok(css.includes('.drawer-collapse-toggle'))
  assert.ok(css.includes('.drawer-flow'))
  assert.ok(css.includes('.exec-handoff-workers'))
  assert.ok(css.includes('.task-checklist-progress'))
  assert.equal(/^\s*\.insights-/m.test(css), false, 'nenhum seletor novo pode ficar fora de .drawer .insights-*')

  harness.closeDrawer()
})

test('Drawer Insights: idioma en traduz os rótulos dos 4 blocos', async () => {
  const harness = await prepareTest()
  await harness.updateSnapshot({ language: 'en' })
  harness.responders.set(143, () => fullInsights143())
  harness.openItem(findItem(harness, 143))
  await harness.flush()

  const html = harness.drawer.innerHTML
  assert.ok(html.includes('Audit, Skills &amp; Time'))
  assert.ok(html.includes('Ready when'))
  assert.ok(html.includes('▸ Expand'))
  assert.ok(html.includes('Audit, Skills &amp; Time'))
  assert.ok(html.includes('Triage / Breakdown'))
  assert.ok(html.includes('Profile M'))
  assert.ok(html.includes('Scout: Skipped'))
  assert.ok(html.includes('Stage 1'))
  assert.ok(html.includes('Strategy: '))
  assert.ok(html.includes('Skills (Prescribed vs. Read)'))
  assert.ok(html.includes('Read ✓'))
  assert.ok(html.includes('Unread ○'))
  assert.ok(html.includes('Extra'))
  assert.ok(html.includes('Read 2 times'))
  assert.ok(html.includes('Truncated &gt; 50 KB'))
  assert.ok(html.includes('Partial'))
  assert.ok(html.includes('Long reads / large docs'))
  assert.ok(html.includes('&gt; 50 KB (truncated)'))
  assert.ok(html.includes('Time distribution'))
  assert.ok(html.includes('Completed workers'))
  assert.ok(html.includes('Coordination'))
  assert.ok(html.includes('Pending: Validator · CI'))
  assert.ok(html.includes('Overlaps resolved by interval union'))
  assert.equal(html.includes('— no data'), false)

  assert.equal(html.includes('Workers dispatched'), false)
  assert.equal(html.includes('Workers acionados'), false)
  assert.equal(html.includes('Triagem / Fatiamento'), false)
  assert.equal(html.includes('Distribuição de tempo'), false)
  assert.equal(html.includes('Sobreposições resolvidas'), false)
  assert.equal(html.includes('Pendentes:'), false)
  assert.equal(html.includes('Workers concluídos'), false)
  assert.equal(html.includes('Pronto quando'), false)
  assert.equal(html.includes('Auditoria, Skills &amp; Tempo'), false)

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
  assert.ok(html.includes('Worker #1 · Rápido'))
  assert.ok(html.includes('Responder rápido'))
  assert.ok(
    html.includes('Fatiamento: 1 estágio detectado · 1 worker acionado · sem manifesto formal')
  )
  assert.equal(html.includes('Sem Manifesto de Divisão registrado'), false)
  assert.ok(html.includes('Nenhuma skill ou leitura longa registrada'))
  assert.equal((html.match(/class="insights-time-seg /g) ?? []).length, 4)
  for (const key of ['workers', 'validator', 'ci', 'coordination']) {
    assert.ok(html.includes(`insights-time-seg is-${key}`), `segmento ${key} ausente`)
  }

  resolveSlow(slowInsights145())
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('ITEM #146'))
  assert.ok(html.includes('Rápido'))
  assert.equal(html.includes('SLOW_MARKER_145'), false, 'resposta atrasada de A não pode sobrescrever B')
  assert.equal(html.includes('Carregando telemetria do item...'), false)
  assert.equal(countInsightsRequests(harness, 145), 1)
  assert.equal(countInsightsRequests(harness, 146), 1)

  harness.closeDrawer()
})
