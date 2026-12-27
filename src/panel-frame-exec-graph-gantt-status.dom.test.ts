import { assert, test } from 'orca/testing'
import type { ItemInsights, TaskFlowItem } from './types'
import { NOW, MockElement, makeBot, makeItem, worker, emptyInsights, prepareTest, findItem, clickDrawer, activeGanttTooltipHtml, ganttRowMarkup } from './panel-frame-exec-graph-dom-test-helpers'

function unifiedPeakFixture(
  number: number,
  insightPeakTokens: number,
  roundInput: number,
  roundCacheRead: number
): { item: TaskFlowItem; insights: ItemInsights } {
  const dispatchId = `ctx_${number}_peak`
  const context = roundInput + roundCacheRead
  const workerItem = worker(dispatchId, 1, `Onda ${number}: pico unificado Gantt x Inspetor`, {
    startedAtMs: NOW - 300_000,
    completedAtMs: NOW - 60_000,
    durationMs: 240_000,
    status: 'succeeded',
    peakContextTokens: insightPeakTokens,
    contextLimit: 1_000_000,
    tokensTotal: insightPeakTokens,
    cleanTitle: `Onda ${number}: pico unificado Gantt x Inspetor`,
    title: `Onda ${number}: pico unificado Gantt x Inspetor`
  })
  const item = makeItem(number, `Item ${number} pico unificado`, {
    linkedDispatches: [dispatchId],
    usage: {
      timeStatus: 'closed',
      createdAtMs: NOW - 400_000,
      closedAtMs: NOW - 40_000,
      dispatches: {
        [dispatchId]: {
          dispatchedAtMs: NOW - 300_000,
          completedAtMs: NOW - 60_000,
          timingStatus: 'completed',
          workerState: 'succeeded',
          model: 'deepseek-v4.1-flash',
          tokens: {
            input: roundInput,
            output: 200,
            cacheRead: roundCacheRead,
            cacheWrite: 0,
            reasoning: 0
          },
          rounds: {
            rounds: [
              {
                atMs: NOW - 100_000,
                input: roundInput,
                cacheRead: roundCacheRead,
                cacheWrite: 0,
                context,
                output: 200
              }
            ],
            total: 3,
            medianContext: 300_000,
            peakContext: context,
            peakRound: 3,
            lastContext: context
          },
          modelContextLimit: 1_000_000
        }
      }
    }
  })
  const insights: ItemInsights = {
    itemNumber: number,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 1, highContextCount: 0, items: [workerItem] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  return { item, insights }
}

function assertGanttAndInspectorPeakAgree(html: string, nodeId: string): { tokensText: string; pctText: string } {
  const tooltip = activeGanttTooltipHtml(html)
  const tooltipPctRaw =
    /exec-gantt-tooltip-pct[^>]*>([^<]+)</.exec(tooltip)?.[1] ?? ''
  const tooltipMatch = /^(\d+(?:[.,]\d+)?%)\s*\(([^)]+)\)$/.exec(tooltipPctRaw.trim())
  assert.ok(tooltipMatch, `tooltip do Gantt sem pico formatado: "${tooltipPctRaw}"`)
  const row = ganttRowMarkup(html, nodeId)
  assert.ok(
    row.includes(`<span class="exec-graph-gantt-bar-text">${tooltipMatch![1]}</span>`),
    `barra do Gantt deve usar o mesmo percentual do tooltip: ${tooltipMatch![1]}`
  )
  const inspectorMarker = `data-exec-inspector-node="${nodeId}"`
  const inspectorStart = html.indexOf(inspectorMarker)
  assert.ok(inspectorStart >= 0, 'inspetor do nó ausente')
  const inspectorHtml = html.slice(html.lastIndexOf('<div', inspectorStart))
  const inspectorPeak = /pico <b[^>]*>([^ ·<]+) · ([^<]+)<\/b>/.exec(inspectorHtml)
  assert.ok(inspectorPeak, 'pico do Inspetor ausente')
  assert.equal(inspectorPeak![1], tooltipMatch![2], 'tokens do pico idênticos entre Gantt e Inspetor')
  assert.equal(inspectorPeak![2], tooltipMatch![1], 'percentual do pico idêntico entre Gantt e Inspetor')
  return { tokensText: tooltipMatch![2], pctText: tooltipMatch![1] }
}

test('Item 182 Gantt/Inspetor: limiar único 50%/cache miss fica verde saudável ou âmbar alerta', async () => {
  const harness = await prepareTest()
  const cases: Array<{
    id: string
    peak: number
    miss?: boolean
    insight?: boolean
    tone: 'green' | 'amber'
    label: 'ok' | 'alerta'
  }> = [
    { id: 'ctx_35', peak: 350_000, tone: 'green', label: 'ok' },
    { id: 'ctx_49', peak: 490_000, insight: true, tone: 'green', label: 'ok' },
    { id: 'ctx_50', peak: 500_000, tone: 'amber', label: 'alerta' },
    { id: 'ctx_62', peak: 620_000, tone: 'amber', label: 'alerta' },
    { id: 'ctx_30_miss', peak: 300_000, miss: true, tone: 'amber', label: 'alerta' }
  ]
  const workers = cases.map((entry, index) =>
    worker(entry.id, index + 1, `Caso ${entry.id}`, {
      startedAtMs: NOW - (400_000 - index * 10_000),
      completedAtMs: NOW - (300_000 - index * 10_000),
      durationMs: 100_000,
      peakContextTokens: entry.peak,
      contextLimit: 1_000_000,
      contextAlert: entry.insight === true
    })
  )
  const dispatches = Object.fromEntries(
    cases.map((entry, index) => [
      entry.id,
      {
        dispatchedAtMs: NOW - (400_000 - index * 10_000),
        completedAtMs: NOW - (300_000 - index * 10_000),
        timingStatus: 'completed',
        workerState: 'succeeded',
        modelContextLimit: 1_000_000,
        rounds: {
          rounds: [
            {
              atMs: NOW - (350_000 - index * 10_000),
              input: 1_000,
              cacheRead: 99_000,
              cacheWrite: 0,
              context: entry.peak,
              output: 100,
              ...(entry.miss ? { cacheMiss: true } : {})
            }
          ],
          total: 1,
          medianContext: entry.peak,
          peakContext: entry.peak,
          peakRound: 1,
          lastContext: entry.peak,
          missCount: entry.miss ? 1 : 0
        }
      }
    ])
  )
  const item = makeItem(420, 'Item limiar unificado Gantt/Inspetor', {
    linkedDispatches: cases.map((entry) => entry.id),
    usage: {
      timeStatus: 'closed',
      createdAtMs: NOW - 500_000,
      closedAtMs: NOW - 200_000,
      dispatches
    }
  })
  const insights: ItemInsights = {
    ...emptyInsights(420),
    found: true,
    workers: {
      total: workers.length,
      highContextCount: cases.filter((entry) => entry.tone === 'amber').length,
      items: workers
    }
  }
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({ items: [...snapshot.items, item] })
  harness.responders.set(420, () => insights)
  harness.openItem(findItem(harness, 420))
  await harness.flush()

  for (const entry of cases) {
    const nodeId = `worker:${entry.id}`
    const html = harness.drawer.innerHTML
    const rowMarker = `data-exec-gantt-row="${nodeId}"`
    const rowStart = html.indexOf(rowMarker)
    assert.ok(rowStart >= 0, `${entry.id}: linha do Gantt ausente`)
    const nextRow = html.indexOf('data-exec-gantt-row="', rowStart + rowMarker.length)
    const rowHtml = html.slice(html.lastIndexOf('<div', rowStart), nextRow > 0 ? nextRow : undefined)
    const rowOpen = rowHtml.slice(0, rowHtml.indexOf('>') + 1)
    assert.ok(rowOpen.includes(`tone-${entry.tone}`), `${entry.id}: tom da linha ${entry.tone}`)
    assert.ok(rowOpen.includes(`data-tone="${entry.tone}"`), `${entry.id}: data-tone ${entry.tone}`)
    assert.ok(
      rowHtml.includes(
        `exec-graph-gantt-bar tone-${entry.tone}${entry.tone === 'amber' ? ' is-alert' : ''}`
      ),
      `${entry.id}: barra do Gantt ${entry.tone}`
    )

    clickDrawer(harness, { execGraphNode: nodeId })
    const selected = harness.drawer.innerHTML
    const inspectorStart = selected.indexOf(`data-exec-inspector-node="${nodeId}"`)
    assert.ok(inspectorStart >= 0, `${entry.id}: nó não selecionado no Inspetor`)
    const inspectorTagEnd = selected.indexOf('>', inspectorStart) + 1
    const nextInspector = selected.indexOf('data-exec-inspector-node="', inspectorTagEnd)
    const inspector = selected.slice(
      selected.lastIndexOf('<div', inspectorStart),
      nextInspector > 0 ? selected.lastIndexOf('<div', nextInspector) : undefined
    )
    assert.ok(
      inspector.includes(`rr-badge ctx-tone-${entry.tone}`),
      `${entry.id}: badge do Inspetor ${entry.tone}`
    )
    assert.ok(
      inspector.includes(`>${entry.label}</span>`),
      `${entry.id}: rótulo ${entry.label} no badge do Inspetor`
    )
  }
  harness.closeDrawer()
})

test('Item 182 Inspetor fallback: insight 35%/49% saudável e 50%/62% alerta mesmo sem rodadas', async () => {
  const harness = await prepareTest()
  const cases: Array<{ id: string; peak: number; tone: 'green' | 'amber'; label: 'ok' | 'alerta' }> = [
    { id: 'ctx_i35', peak: 350_000, tone: 'green', label: 'ok' },
    { id: 'ctx_i49', peak: 490_000, tone: 'green', label: 'ok' },
    { id: 'ctx_i50', peak: 500_000, tone: 'amber', label: 'alerta' },
    { id: 'ctx_i62', peak: 620_000, tone: 'amber', label: 'alerta' }
  ]
  const workers = cases.map((entry, index) =>
    worker(entry.id, index + 1, `Insight ${entry.id}`, {
      startedAtMs: NOW - (400_000 - index * 10_000),
      completedAtMs: NOW - (300_000 - index * 10_000),
      durationMs: 100_000,
      peakContextTokens: entry.peak,
      contextLimit: 1_000_000,
      contextAlert: entry.peak < 500_000
    })
  )
  const item = makeItem(421, 'Item Inspetor fallback insight', {
    linkedDispatches: cases.map((entry) => entry.id)
  })
  const insights: ItemInsights = {
    ...emptyInsights(421),
    found: true,
    workers: {
      total: workers.length,
      highContextCount: 2,
      items: workers
    }
  }
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({ items: [...snapshot.items, item] })
  harness.responders.set(421, () => insights)
  harness.openItem(findItem(harness, 421))
  await harness.flush()

  for (const entry of cases) {
    const nodeId = `worker:${entry.id}`
    const html = harness.drawer.innerHTML
    const rowMarker = `data-exec-gantt-row="${nodeId}"`
    const rowStart = html.indexOf(rowMarker)
    assert.ok(rowStart >= 0)
    const rowOpen = html.slice(html.lastIndexOf('<div', rowStart), html.indexOf('>', rowStart) + 1)
    assert.ok(rowOpen.includes(`tone-${entry.tone}`), `${entry.id}: linha do Gantt ${entry.tone}`)

    clickDrawer(harness, { execGraphNode: nodeId })
    const selected = harness.drawer.innerHTML
    const inspectorStart = selected.indexOf(`data-exec-inspector-node="${nodeId}"`)
    const inspectorTagEnd = selected.indexOf('>', inspectorStart) + 1
    const nextInspector = selected.indexOf('data-exec-inspector-node="', inspectorTagEnd)
    const inspector = selected.slice(
      selected.lastIndexOf('<div', inspectorStart),
      nextInspector > 0 ? selected.lastIndexOf('<div', nextInspector) : undefined
    )
    const alertPill = inspector.includes('insights-ctx-pill insights-ctx-alert')
    assert.equal(alertPill, entry.tone === 'amber', `${entry.id}: pill de alerta coerente`)
    if (entry.tone === 'green') {
      assert.equal(inspector.includes('> 300k'), false, `${entry.id}: sem falso > 300k`)
    }
  }
  harness.closeDrawer()
})

test('Item 183 Handoff no Gantt: bot real + avatar S5 na cadeia, título sem Item N duplicado, pílula roxa, cache hit igual ao Inspetor, janela 18:58→19:00 e seleção só por clique', async () => {
  const harness = await prepareTest()
  const day = Date.UTC(2026, 11, 26, 0, 0, 0)
  const brt = (hour: number, minute: number): number =>
    day + (hour + 3) * 3_600_000 + minute * 60_000
  const sessionId = 'sess-h183-dom'
  const teamLead = makeBot('bot-team', 'Team lead', 'team-lead', 'assets/bot-mascots/A1.svg')
  const orcaDev = makeBot('bot-dev', 'Orca-Dev', 'orca-dev', 'assets/bot-mascots/D1.svg')
  const worker1 = worker('ctx_h183_w1', 1, 'Item 182 Frente A: executar entrega', {
    startedAtMs: brt(19, 5),
    completedAtMs: brt(19, 9),
    durationMs: 4 * 60_000,
    peakContextTokens: 100_000,
    contextLimit: 1_000_000
  })
  const item = makeItem(182, 'Item 182 — Micro-fix Handoff no Gantt', {
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead',
    linkedDispatches: ['ctx_h183_w1'],
    usage: {
      timeStatus: 'closed',
      createdAtMs: brt(18, 50),
      closedAtMs: brt(19, 10),
      delegatedSessions: [
        {
          sessionId,
          messageId: 'msg-h183',
          chatId: sessionId,
          subject: 'Item 182 — Validar handoff do Gantt',
          createdAtMs: brt(18, 58),
          tokens: { input: 22_000, output: 500, cacheRead: 78_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: brt(18, 59), input: 22_000, cacheRead: 78_000, cacheWrite: 0, context: 100_000, output: 500 },
              { atMs: brt(19, 0), input: 0, cacheRead: 0, cacheWrite: 0, context: 100_000, output: 0 }
            ],
            total: 4,
            medianContext: 100_000,
            peakContext: 100_000,
            peakRound: 4,
            lastContext: 100_000
          },
          workerDispatchIds: []
        }
      ],
      dispatches: {
        ctx_h183_w1: {
          dispatchedAtMs: brt(19, 5),
          completedAtMs: brt(19, 9),
          timingStatus: 'completed',
          workerState: 'succeeded',
          modelContextLimit: 1_000_000,
          tokens: { input: 1_000, output: 500, cacheRead: 99_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: brt(19, 8), input: 1_000, cacheRead: 99_000, cacheWrite: 0, context: 100_000, output: 500 }
            ],
            total: 2,
            medianContext: 100_000,
            peakContext: 100_000,
            peakRound: 2,
            lastContext: 100_000
          }
        }
      }
    }
  })
  const insights: ItemInsights = {
    itemNumber: 182,
    found: true,
    generatedAtMs: brt(19, 12),
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead',
    handoffs: [
      {
        id: 'h183',
        sessionId,
        chatId: sessionId,
        messageId: 'msg-h183',
        subject: 'Item 182 — Validar handoff do Gantt',
        workerDispatchIds: []
      }
    ],
    workers: { total: 1, highContextCount: 0, items: [worker1] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({
    language: 'pt-BR',
    bots: [...snapshot.bots.filter((bot) => bot.id !== 'bot-team' && bot.id !== 'bot-dev'), teamLead, orcaDev],
    sessionBots: { [`orca_session_id:${sessionId}`]: { botId: 'bot-dev', botName: 'Orca-Dev' } },
    items: [...snapshot.items.filter((entry) => entry.number !== 182), item]
  })
  harness.responders.set(182, () => insights)
  harness.openItem(findItem(harness, 182))
  await harness.flush()
  let html = harness.drawer.innerHTML

  assert.ok(html.includes('data-exec-graph-selected="handoff:h183"'))
  assert.ok(html.includes('data-exec-inspector-node="handoff:h183"'))

  const chainStart = html.indexOf('data-exec-graph-node="handoff:h183"')
  assert.ok(chainStart >= 0, 'chip de handoff ausente na Cadeia Macro')
  const chainSnippet = html.slice(html.lastIndexOf('<div', chainStart), html.indexOf('</div>', chainStart) + 6)
  assert.ok(chainSnippet.includes('exec-graph-chain-name">Orca-Dev</span>'))
  assert.ok(chainSnippet.includes('src="../assets/bot-mascots/D1.svg"'))
  assert.ok(chainSnippet.includes('data-tone="purple"'))
  assert.equal(chainSnippet.includes('>H</span>'), false)

  const rowMarker = 'data-exec-gantt-row="handoff:h183"'
  const rowStart = html.indexOf(rowMarker)
  assert.ok(rowStart >= 0, 'linha de handoff no Gantt ausente')
  const rowHtml = html.slice(html.lastIndexOf('<div', rowStart), html.indexOf('</div>', rowStart) + 6)
  assert.ok(rowHtml.includes('<span class="exec-graph-gantt-label">Orca-Dev</span>'))
  assert.equal(rowHtml.includes('Item 182'), false)

  let tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('data-tooltip-node="handoff:h183"'))
  assert.ok(tooltip.includes('class="exec-gantt-tooltip-title">Orca-Dev — Validar handoff do Gantt<'))
  assert.equal(tooltip.includes('Item 182 — Item 182'), false)
  assert.equal(tooltip.includes('Item 182 — Orca-Dev'), false)
  assert.ok(tooltip.includes('exec-gantt-tooltip-status is-handoff'))
  assert.ok(tooltip.includes('● Handoff'))
  assert.ok(tooltip.includes('exec-gantt-tooltip-cache is-warn'))
  assert.ok(tooltip.includes('cache hit 78%'))
  assert.ok(tooltip.includes('18:58 → 19:00 BRT'))

  const inspectorMarker = 'data-exec-inspector-node="handoff:h183"'
  const inspectorIndex = html.indexOf(inspectorMarker)
  assert.ok(inspectorIndex >= 0)
  const inspectorHtml = html.slice(html.lastIndexOf('<div', inspectorIndex))
  assert.ok(inspectorHtml.includes('cache-hit-pill is-warn'))
  assert.ok(inspectorHtml.includes('cache hit 78%'))
  assert.ok(inspectorHtml.includes('26/12 18:58 BRT → 26/12 19:00 BRT'))
  assert.equal(inspectorHtml.includes('19:10 BRT'), false)

  harness.drawer.dispatch('mouseenter', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_h183_w1' } })
  })
  harness.drawer.dispatch('mouseover', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_h183_w1' } })
  })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="handoff:h183"'), 'hover não pode trocar seleção')
  tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('data-tooltip-node="handoff:h183"'), 'hover não pode trocar o card')

  clickDrawer(harness, { execGanttRow: 'worker:ctx_h183_w1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_h183_w1"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_h183_w1"'))
  tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('data-tooltip-node="worker:ctx_h183_w1"'))

  clickDrawer(harness, { execGanttRow: 'handoff:h183' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="handoff:h183"'))
  assert.ok(html.includes('data-exec-inspector-node="handoff:h183"'))
  tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('data-tooltip-node="handoff:h183"'))
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'handler inline proibido por CSP')
  harness.closeDrawer()
})

test('Item 185 pico unificado: Gantt (barra/tooltip) e Inspetor usam mesma fonte e formatador com tokens.total 380,9k vs input+cache 380,7k', async () => {
  const harness = await prepareTest()
  const fixture = unifiedPeakFixture(185, 380_900, 1_000, 379_700)
  await harness.updateSnapshot({ items: [...harness.currentSnapshot().items, fixture.item] })
  harness.responders.set(185, () => fixture.insights)
  harness.openItem(fixture.item)
  await harness.flush()

  const html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_185_peak"'))
  const tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('38% (380,7k)'))
  assert.equal(tooltip.includes('380,9k'), false)
  assert.equal(html.includes('380,9k'), false, 'insight com 380,9k não pode divergir do pico 380,7k no DOM')
  const agreed = assertGanttAndInspectorPeakAgree(html, 'worker:ctx_185_peak')
  assert.equal(agreed.tokensText, '380,7k')
  assert.equal(agreed.pctText, '38%')
  harness.closeDrawer()
})

test('Item 185 pico unificado <10%: barra, tooltip e Inspetor usam o mesmo percentual com vírgula (9,7%)', async () => {
  const harness = await prepareTest()
  const fixture = unifiedPeakFixture(186, 97_000, 1_200, 95_800)
  await harness.updateSnapshot({ items: [...harness.currentSnapshot().items, fixture.item] })
  harness.responders.set(186, () => fixture.insights)
  harness.openItem(fixture.item)
  await harness.flush()

  const html = harness.drawer.innerHTML
  const tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('9,7% (97,0k)'))
  assert.equal(tooltip.includes('10% (97,0k)'), false)
  const agreed = assertGanttAndInspectorPeakAgree(html, 'worker:ctx_186_peak')
  assert.equal(agreed.tokensText, '97,0k')
  assert.equal(agreed.pctText, '9,7%')
  harness.closeDrawer()
})
