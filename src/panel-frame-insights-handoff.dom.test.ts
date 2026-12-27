import { assert, test } from 'orca/testing'
import type { BotNode, ItemInsightWorker, ItemInsights } from './types'
import { NOW, makeBot, makeItem, unavailableTimeBuckets, emptyInsights, fullInsights143, prepareTest, findItem, clickDrawerControl, handoffAndAuditFixture } from './panel-frame-insights-dom-test-helpers'

test('Drawer Item 161: fluxo Dono → Executor, Handoff → Bot com Abrir chat e workers aninhados sem duplicação', async () => {
  const harness = await prepareTest()
  const fixture = handoffAndAuditFixture()
  await harness.updateSnapshot({ bots: fixture.bots, items: fixture.items })
  harness.responders.set(149, () => fixture.insights149)
  harness.responders.set(151, () => fixture.insights151)

  harness.openItem(findItem(harness, 149))
  await harness.flush()
  clickDrawerControl(harness, { execView: 'list' })
  const html = harness.drawer.innerHTML

  assert.equal(html.includes('WORKERS ACIONADOS'), false)
  assert.equal(html.includes('Workers acionados'), false)
  assert.equal(html.includes('drawer-insights-workers'), false)

  const flowStart = html.indexOf('data-dom-key="prop:flow:Bots participantes"')
  const flowEnd = html.indexOf('data-dom-key="drawer-done"', flowStart + 1)
  const flowRow = flowStart >= 0 ? html.slice(flowStart, flowEnd > flowStart ? flowEnd : undefined) : ''
  assert.ok(flowRow.includes('data-dom-key="drawer-participants"'))
  assert.ok(flowRow.includes('Team lead-3D'))
  assert.ok(flowRow.includes('Orca-Dev'))
  assert.ok(flowRow.includes('→'))
  assert.ok(flowRow.includes('assets/bot-mascots/A1.svg'))
  assert.ok(flowRow.includes('assets/bot-mascots/C1.svg'))
  assert.equal((flowRow.match(/class="avatar xs"/g) ?? []).length, 2)
  assert.equal(flowRow.includes('owner-model'), false)
  assert.equal(flowRow.includes('owner-engine'), false)
  assert.equal(flowRow.includes('owner-chip'), false)
  const ownerChip = /class="drawer-participant drawer-participant-owner[^"]*"[^>]*title="([^"]*)"/.exec(flowRow)
  assert.ok(ownerChip, 'chip compacto do dono deve ter title com detalhes')
  assert.ok(ownerChip[1].includes('Team lead-3D (dono)'))
  assert.ok(ownerChip[1].includes('Motor OpenCode'))
  assert.ok(ownerChip[1].includes('Modelo OpenCode Go'))
  assert.ok(flowRow.includes('class="drawer-flow-name"'))

  const handoffStart = html.indexOf('data-exec-handoff="handoff-1"')
  assert.ok(handoffStart > 0)
  const handoffEnd = html.indexOf('data-exec-handoff', handoffStart + 1)
  const handoffBlock = html.slice(handoffStart, handoffEnd > handoffStart ? handoffEnd : undefined)
  assert.ok(html.includes('Handoff → Orca-Dev'))
  assert.ok(handoffBlock.includes('assets/bot-mascots/C1.svg'))
  assert.ok(handoffBlock.includes('data-open-bot="bot-orca-dev"'))
  assert.ok(handoffBlock.includes('data-bot-name="Orca-Dev"'))
  assert.ok(handoffBlock.includes('data-bot-folder="orca-dev"'))
  assert.ok(handoffBlock.includes('data-chat-id="chat-handoff-123"'))
  assert.ok(handoffBlock.includes('Abrir chat ↗'))

  assert.ok(handoffBlock.includes('data-handoff-workers="handoff-1"'))
  assert.ok(handoffBlock.includes('data-dom-key="exec:ctx_h2"'))
  assert.ok(handoffBlock.includes('data-dom-key="exec:ctx_h3"'))
  assert.equal((handoffBlock.match(/data-exec-nested="1"/g) ?? []).length, 2)
  assert.equal((html.match(/data-dom-key="exec:ctx_h1"/g) ?? []).length, 1)
  assert.equal((html.match(/data-dom-key="exec:ctx_h2"/g) ?? []).length, 1)
  assert.equal((html.match(/data-dom-key="exec:ctx_h3"/g) ?? []).length, 1)
  assert.ok(html.includes('Worker #2 · Estágio 2/3'))
  assert.ok(html.includes('Implementar API'))
  assert.ok(html.includes('310,0k &gt; 300k') || html.includes('310,0k > 300k'))

  harness.responders.set(143, () => fullInsights143())
  harness.openItem(findItem(harness, 143))
  await harness.flush()
  const noHandoffHtml = harness.drawer.innerHTML
  assert.ok(noHandoffHtml.includes('data-dom-key="prop:flow:Bots participantes"'))
  assert.ok(noHandoffHtml.includes('data-dom-key="drawer-participants"'))
  assert.ok(noHandoffHtml.includes('data-participant-count="1"'))
  assert.equal(noHandoffHtml.includes('drawer-participant-arrow'), false)
  assert.equal(noHandoffHtml.includes('Handoff →'), false)

  harness.openItem(findItem(harness, 151))
  await harness.flush()
  const noChatHtml = harness.drawer.innerHTML
  assert.ok(noChatHtml.includes('Handoff → Orca-Dev'))
  const noChatStart = noChatHtml.indexOf('data-exec-handoff="h-nochat"')
  const noChatEnd = noChatHtml.indexOf('data-exec-handoff', noChatStart + 1)
  const noChatBlock = noChatHtml.slice(noChatStart, noChatEnd > noChatStart ? noChatEnd : undefined)
  assert.equal(noChatBlock.includes('Abrir chat ↗'), false)
  assert.equal(noChatBlock.includes('data-open-bot='), false)

  harness.closeDrawer()
})

test('Drawer Item 161: fatiamento compacto, leituras deduplicadas, tempo separado e cache hit no topo', async () => {
  const harness = await prepareTest()
  const fixture = handoffAndAuditFixture()
  await harness.updateSnapshot({ bots: fixture.bots, items: fixture.items })
  harness.responders.set(149, () => fixture.insights149)
  harness.responders.set(150, () => emptyInsights(150, { found: true }))

  harness.openItem(findItem(harness, 149))
  await harness.flush()
  const html = harness.drawer.innerHTML

  assert.ok(html.includes('3 estágios · 2 workers'))
  assert.ok(html.includes('Sem manifesto formal'))
  assert.equal(html.includes('Sem Manifesto de Divisão registrado'), false)
  assert.equal(html.includes('data-dom-key="drawer-insights-skills"'), false)
  assert.ok(html.includes('data-dom-key="drawer-insights-long-reads"'))

  assert.ok(html.includes('…/docs/CODEBASE_MAP.md'))
  assert.ok(html.includes('36 KB'))
  assert.ok(html.includes('…/docs/README.md'))
  assert.ok(html.includes('20 KB'))
  assert.ok(html.includes('title="C:\\repo\\docs\\CODEBASE_MAP.md · 36 KB · ×2 · (W1, W2)"'))
  for (const label of ['W1', 'W2']) {
    assert.ok(
      html.includes(`class="insights-reader-badge is-worker" data-audit-focus-node="${label}" data-audit-reader-kind="worker" data-audit-reader-label="${label}"`),
      `badge de leitor ausente: ${label}`
    )
  }
  assert.equal(html.includes('×1'), false)
  assert.ok(html.includes('insights-long-status is-ok">OK</span>'))
  assert.equal(html.includes('insights-long-status is-trunc'), false)

  assert.ok(html.includes('Workers concluídos'))
  assert.ok(html.includes('Em curso'))
  assert.ok(html.includes('Coordenação'))
  assert.ok(html.includes('>Aguardando:</span>'))
  assert.ok(html.includes('<span class="insights-pending-chip">Validador</span>'))
  assert.ok(html.includes('<span class="insights-pending-chip">CI</span>'))
  assert.equal(html.includes('Pendentes:'), false)
  assert.equal(html.includes('— sem dados'), false)
  assert.ok(html.includes('insights-time-seg is-workers'))
  assert.ok(html.includes('insights-time-seg is-inProgress'))
  assert.ok(html.includes('insights-time-seg is-coordination'))
  assert.ok(html.includes('width:60%'))
  assert.ok(html.includes('width:15%'))
  assert.ok(html.includes('width:25%'))
  const inProgressRow = /<div class="insights-time-row is-active" data-time-bucket="inProgress"[\s\S]*?<\/div>/.exec(html)?.[0] ?? ''
  assert.ok(inProgressRow.includes('15m · 15,0%'))

  const tokenStart = html.indexOf('data-dom-key="prop:tokens:Tokens do item"')
  const tokenEnd = html.indexOf('<div class="drawer-meta-cell', tokenStart + 1)
  const tokenRow = tokenStart >= 0 ? html.slice(tokenStart, tokenEnd > tokenStart ? tokenEnd : undefined) : ''
  assert.ok(tokenRow.includes('item-cache-hit'))
  assert.ok(tokenRow.includes('cache hit ~96,8% · 17,9M lidos'))
  assert.ok(tokenRow.includes('class="exec-token-seg"'))
  assert.ok(tokenRow.includes('↑ 590,0k'))
  assert.ok(tokenRow.includes('↓ 12,0k'))
  assert.ok(tokenRow.includes('class="exec-token-sep"'))
  const tokenText = tokenRow.replace(/<[^>]*>/g, '')
  assert.ok(tokenText.includes('↑ 590,0k · ↓ 12,0k'))
  assert.equal(/(\d|k|M)[↓↻]/.test(tokenText), false)

  harness.openItem(findItem(harness, 150))
  await harness.flush()
  const noCacheHtml = harness.drawer.innerHTML
  assert.ok(noCacheHtml.includes('prop:tokens:Tokens do item'))
  assert.equal(noCacheHtml.includes('item-cache-hit'), false)
  assert.equal(noCacheHtml.includes('cache hit ~'), false)

  harness.closeDrawer()
})

test('Drawer Item 161: dispatchUsage + insightWorker não duplicam métricas e cache lido não duplica com cache hit', async () => {
  const harness = await prepareTest()
  const dupDispatch = 'ctx_dup_w1'
  const partialDispatch = 'ctx_partial_w2'
  const dupTokens = {
    input: 500_000,
    output: 20_000,
    cacheRead: 5_000_000,
    cacheWrite: 0,
    reasoning: 0
  }
  const itemDup = makeItem(152, 'Item combinado dispatchUsage + insightWorker', {
    linkedDispatches: [dupDispatch],
    timelineNodes: [
      {
        id: 'tn-dup',
        kind: 'worker',
        order: 1,
        title: 'Worker dup',
        subtitle: '',
        badge: '',
        tone: 'worker',
        agent: 'opencode',
        modelLabel: 'opencode-go/deepseek-v4.1-flash',
        modelStatus: 'standard',
        timestampMs: NOW - 5_000,
        dispatchId: dupDispatch
      }
    ],
    usage: {
      tokens: { ...dupTokens, cacheWrite: 123_456 },
      timeStatus: 'running',
      createdAtMs: NOW - 3_000_000,
      dispatches: {
        [dupDispatch]: {
          dispatchedAtMs: NOW - 2_400_000,
          completedAtMs: NOW - 1_137_000,
          timingStatus: 'completed',
          workerState: 'succeeded',
          tokens: dupTokens,
          rounds: {
            rounds: [
              {
                atMs: NOW - 1_200_000,
                input: 10_000,
                cacheRead: 495_000,
                cacheWrite: 0,
                context: 505_000,
                output: 2_000
              }
            ],
            total: 1,
            medianContext: 505_000,
            peakContext: 505_000,
            peakRound: 1,
            lastContext: 505_000
          }
        }
      }
    }
  })
  const itemPartial = makeItem(153, 'Item parcial com dispatchUsage sem rounds', {
    linkedDispatches: [partialDispatch],
    usage: {
      tokens: { input: 1_000, output: 200, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
      timeStatus: 'running',
      createdAtMs: NOW - 600_000,
      dispatches: {
        [partialDispatch]: {
          dispatchedAtMs: NOW - 500_000,
          completedAtMs: NOW - 140_000,
          timingStatus: 'completed',
          workerState: 'succeeded'
        }
      }
    }
  })
  const insightsFor = (itemNumber: number, worker: ItemInsightWorker): ItemInsights => ({
    itemNumber,
    found: true,
    generatedAtMs: NOW,
    workers: {
      total: 1,
      highContextCount: 1,
      items: [worker]
    },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: unavailableTimeBuckets()
  })
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({ items: [...snapshot.items, itemDup, itemPartial] })
  harness.responders.set(
    152,
    () =>
      insightsFor(152, {
        dispatchId: dupDispatch,
        ordinal: 1,
        workerLabel: 'Worker #1',
        stageLabel: 'Estágio 1/2',
        title: 'Executar bloco',
        model: 'opencode-go/deepseek-v4.1-flash',
        effort: 'high',
        status: 'completed',
        durationMs: 1_263_000,
        peakContextTokens: 505_000,
        contextAlert: true,
        source: 'item-link'
      })
  )
  harness.responders.set(
    153,
    () =>
      insightsFor(153, {
        dispatchId: partialDispatch,
        ordinal: 1,
        workerLabel: 'Worker #1',
        stageLabel: 'Estágio 1/2',
        title: 'Executar parcial',
        model: 'opencode-go/deepseek-v4.1-flash',
        effort: 'high',
        status: 'completed',
        durationMs: 360_000,
        peakContextTokens: 310_000,
        contextAlert: true,
        source: 'item-link'
      })
  )

  harness.openItem(findItem(harness, 152))
  await harness.flush()
  clickDrawerControl(harness, { execView: 'list' })
  let html = harness.drawer.innerHTML
  const dupStart = html.indexOf('data-dom-key="exec:ctx_dup_w1"')
  const dupEnd = html.indexOf('</div>', dupStart)
  const dupRow = html.slice(dupStart, dupEnd)
  assert.ok(dupStart >= 0)
  assert.equal(dupRow.includes('exec-usage-insights'), false, 'wrapper vazio não deve renderizar')
  assert.equal(dupRow.includes('insights-duration'), false)
  assert.equal(dupRow.includes('insights-ctx-pill'), false)
  assert.equal(dupRow.includes('> 300k'), false)
  assert.equal((dupRow.match(/21m3s/g) ?? []).length, 1)
  assert.ok(dupRow.includes('exec-rounds'))
  assert.equal(dupRow.includes('insights-model-pill'), false)
  assert.ok(dupRow.includes('deepseek-v4.1-flash'))

  const tokenStart = html.indexOf('data-dom-key="prop:tokens:Tokens do item"')
  const tokenEnd = html.indexOf('<div class="drawer-meta-cell', tokenStart + 1)
  const tokenRow = tokenStart >= 0 ? html.slice(tokenStart, tokenEnd > tokenStart ? tokenEnd : undefined) : ''
  assert.ok(tokenRow.includes('cache hit ~90,9% · 5,00M lidos'))
  assert.equal(tokenRow.includes('cache lido'), false)
  assert.ok(tokenRow.includes('cache escrito 123,5k'))

  clickDrawerControl(harness, { execView: 'graph' })
  harness.openItem(findItem(harness, 153))
  await harness.flush()
  clickDrawerControl(harness, { execGraphNode: 'worker:ctx_partial_w2' })
  html = harness.drawer.innerHTML
  const partialStart = html.indexOf('data-dom-key="exec:ctx_partial_w2"')
  const partialEnd = html.indexOf('</div>', partialStart)
  const partialRow = html.slice(partialStart, partialEnd)
  assert.ok(partialStart >= 0)
  assert.ok(partialRow.includes('exec-usage-insights'))
  assert.equal(partialRow.includes('insights-duration'), false, 'duração vem do dispatchUsage')
  assert.ok(partialRow.includes('insights-ctx-pill'))
  assert.ok(partialRow.includes('310,0k'), 'pico continua como fallback sem rounds')
  assert.equal(
    partialRow.includes('insights-ctx-alert'),
    false,
    '31% de pico fica saudável sem alerta âmbar (> 300k absoluto não vale como limiar)'
  )
  assert.ok((partialRow.match(/6m0s/g) ?? []).length === 1)

  await harness.updateSnapshot({ language: 'en' })
  harness.openItem(findItem(harness, 152))
  await harness.flush()
  clickDrawerControl(harness, { execGraphNode: 'worker:ctx_dup_w1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('cache hit ~90.9% · 5.00M read'))
  assert.ok(html.includes('cache written'))
  assert.equal(html.includes('cache read'), false)
  assert.equal(html.includes('lidos'), false)
  harness.closeDrawer()
})

test('Drawer Item 161: Tarefas com barra, PRONTO QUANDO recolhido e Auditoria no final preservam estado no patch', async () => {
  const harness = await prepareTest()
  const fixture = handoffAndAuditFixture()
  await harness.updateSnapshot({ bots: fixture.bots, items: fixture.items })
  harness.responders.set(149, () => fixture.insights149)
  await harness.updateSnapshot({})

  harness.openItem(findItem(harness, 149))
  await harness.flush()
  let html = harness.drawer.innerHTML

  const propsPos = html.indexOf('data-dom-key="drawer-props"')
  const tasksPos = html.indexOf('task-checklist-slot')
  assert.ok(propsPos >= 0 && tasksPos > propsPos)
  assert.ok(html.includes('role="progressbar"'))
  assert.ok(html.includes('aria-valuenow="2"'))
  assert.ok(html.includes('aria-valuemax="5"'))
  assert.ok(html.includes('width:40%'))
  assert.ok(html.includes('class="task-checklist-item is-in_progress"'))
  assert.ok(html.includes('Implementar API'))

  assert.ok(html.includes('data-dom-key="drawer-done"'))
  assert.ok(html.includes('data-drawer-done-state="collapsed"'))
  assert.ok(html.includes('data-open="false"'))
  assert.ok(html.includes('data-toggle-drawer-done="1" aria-expanded="false"'))
  assert.ok(html.includes('▸ Expandir'))
  assert.ok(html.includes('Pronto quando (2 critérios)'))
  const donePreview = /<p class="drawer-done-preview"[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? ''
  assert.ok(donePreview.includes('Critério A'))
  assert.equal(html.includes('data-dom-key="drawer-done-body" hidden'), true)
  assert.ok(html.includes('data-dom-key="drawer-done-body" hidden></div>'))
  clickDrawerControl(harness, { toggleDrawerDone: '1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-done-state="expanded"'))
  assert.ok(html.includes('data-open="true"'))
  assert.ok(html.includes('data-toggle-drawer-done="1" aria-expanded="true"'))
  assert.ok(html.includes('▾ Recolher'))
  assert.equal(html.includes('data-dom-key="drawer-done-body" hidden'), false)
  assert.equal(html.includes('drawer-done-preview'), false)
  assert.ok(html.includes('Próximo passo'))
  assert.ok(html.includes('Validar entrega final no harness'))
  assert.ok(html.includes('Critério B'))
  assert.ok(html.includes('class="done-num" aria-hidden="true">1</span>'))
  assert.ok(html.includes('class="done-num" aria-hidden="true">2</span>'))

  // Auditoria abre expandida por padrão e recolhe/expande via data-toggle-drawer-audit
  assert.ok(html.includes('data-insights-audit-expanded="true"'))
  assert.ok(html.includes('data-toggle-drawer-audit="1" aria-expanded="true"'))
  assert.equal(html.includes('data-dom-key="drawer-insights-body" hidden'), false)
  assert.ok(html.includes('▾ Recolher'))
  assert.ok(
    html.indexOf('data-dom-key="exec-block:149"') < html.indexOf('data-dom-key="drawer-insights"')
  )
  clickDrawerControl(harness, { toggleDrawerAudit: '1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-insights-audit-expanded="false"'))
  assert.ok(html.includes('data-toggle-drawer-audit="1" aria-expanded="false"'))
  assert.ok(html.includes('data-dom-key="drawer-insights-body" hidden'))
  assert.ok(html.includes('▸ Expandir'))

  await harness.updateSnapshot({})
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-done-state="expanded"'))
  assert.ok(html.includes('data-insights-audit-expanded="false"'))
  assert.equal(html.includes('data-dom-key="drawer-done-body" hidden'), false)
  assert.ok(html.includes('data-dom-key="drawer-insights-body" hidden'))

  clickDrawerControl(harness, { toggleDrawerAudit: '1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-insights-audit-expanded="true"'))
  assert.ok(html.includes('data-toggle-drawer-audit="1" aria-expanded="true"'))
  assert.equal(html.includes('data-dom-key="drawer-insights-body" hidden'), false)

  clickDrawerControl(harness, { toggleDrawerDone: '1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-done-state="collapsed"'))
  assert.ok(html.includes('data-dom-key="drawer-done-body" hidden'))

  harness.closeDrawer()
})

test('Drawer Item 188: fechar o Drawer reabre a Auditoria expandida por padrão', async () => {
  const harness = await prepareTest()
  const fixture = handoffAndAuditFixture()
  await harness.updateSnapshot({ bots: fixture.bots, items: fixture.items })
  harness.responders.set(149, () => fixture.insights149)
  harness.openItem(findItem(harness, 149))
  await harness.flush()
  clickDrawerControl(harness, { toggleDrawerAudit: '1' })
  assert.ok(harness.drawer.innerHTML.includes('data-insights-audit-expanded="false"'))
  harness.closeDrawer()
  harness.openItem(findItem(harness, 149))
  await harness.flush()
  const reopened = harness.drawer.innerHTML
  assert.ok(reopened.includes('data-insights-audit-expanded="true"'))
  assert.equal(reopened.includes('data-dom-key="drawer-insights-body" hidden'), false)
  harness.closeDrawer()
})

test('Drawer Item 161: EN traduz os novos elementos sem vazar strings PT-BR', async () => {
  const harness = await prepareTest()
  const fixture = handoffAndAuditFixture()
  await harness.updateSnapshot({ bots: fixture.bots, items: fixture.items, language: 'en' })
  harness.responders.set(149, () => fixture.insights149)

  harness.openItem(findItem(harness, 149))
  await harness.flush()
  clickDrawerControl(harness, { execView: 'list' })
  const html = harness.drawer.innerHTML
  for (const expected of [
    'Participating bots',
    'Handoff → Orca-Dev',
    'Open chat ↗',
    'Ready when',
    '▾ Collapse',
    'Audit, Skills &amp; Time',
    '3 stages · 2 workers',
    'No formal manifesto',
    '0 prescribed',
    'Surgical spec',
    '0 truncated',
    '2 long reads · OpenCode cutoff: 50 KB',
    'Completed workers',
    'In progress',
    'Waiting:',
    '<span class="insights-pending-chip">Validator</span>',
    '<span class="insights-pending-chip">CI</span>',
    'cache hit ~96.8% · 17.9M read',
    '>OK<'
  ]) {
    assert.ok(html.includes(expected), `EN ausente: ${expected}`)
  }
  for (const leaked of [
    'Fluxo',
    'Abrir chat ↗',
    'Pronto quando',
    '▸ Expandir',
    'Auditoria, Skills &amp; Tempo',
    'Workers concluídos',
    'Em curso',
    'Pendentes:',
    'Aguardando:',
    'Fatiamento:',
    'Sem manifesto formal',
    'Corte OpenCode',
    'Truncado<',
    'cache hit ~96,8%',
    'lidos',
    'Workers acionados'
  ]) {
    assert.equal(html.includes(leaked), false, `string PT vazou em EN: ${leaked}`)
  }
  harness.closeDrawer()
})

test('Drawer Item 172: BOTS PARTICIPANTES inclui handoffs frescos (Orca-Dev) mesmo sem targetBot no usage/sessionBots e bate com o Grafo DAG', async () => {
  const harness = await prepareTest()
  const devBot: BotNode = {
    ...makeBot(),
    id: 'bot-orca-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    roleLabel: 'Dev',
    fullRoleLabel: 'Dev'
  }
  const item170 = makeItem(170, 'Item concluído com handoff real para Orca-Dev', {
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead-3D',
    status: 'in-progress',
    linkedDispatches: ['ctx_170_handoff'],
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 1_000_000,
      delegatedSessions: [
        {
          sessionId: 'sess-170-dev',
          messageId: 'msg-170-dev',
          chatId: 'sess-170-dev',
          depth: 1,
          createdAtMs: NOW - 900_000
        }
      ]
    }
  })
  const insights170: ItemInsights = {
    itemNumber: 170,
    found: true,
    generatedAtMs: NOW,
    handoffs: [
      {
        id: 'handoff-170',
        sessionId: 'sess-170-dev',
        chatId: 'sess-170-dev',
        messageId: 'msg-170-dev',
        handoffMessageId: 'msg-170-dev',
        subject: 'Delegar entrega do item 170',
        depth: 1,
        createdAtMs: NOW - 900_000,
        targetBotId: 'bot-orca-dev',
        targetBotName: 'Orca-Dev',
        targetBotFolder: 'orca-dev',
        workerDispatchIds: [],
        workers: []
      }
    ],
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  const current = harness.currentSnapshot()
  await harness.updateSnapshot({
    bots: [makeBot(), devBot],
    sessionBots: {},
    items: [...current.items.filter((entry) => entry.number !== 170), item170]
  })
  harness.responders.set(170, () => insights170)
  harness.openItem(findItem(harness, 170))
  await harness.flush()

  const html = harness.drawer.innerHTML
  const flowStart = html.indexOf('data-dom-key="prop:flow:Bots participantes"')
  const flowMarkers = [
    'data-dom-key="prop:',
    'data-dom-key="drawer-insights"',
    'data-dom-key="exec-block:',
    'data-dom-key="drawer-done"'
  ]
    .map((marker) => html.indexOf(marker, flowStart + 1))
    .filter((index) => index > flowStart)
  const flowEnd = flowMarkers.length > 0 ? Math.min(...flowMarkers) : html.length
  assert.ok(flowStart >= 0)
  const flowRow = html.slice(flowStart, flowEnd)
  assert.ok(flowRow.includes('data-participant-count="2"'))
  assert.ok(flowRow.includes('Team lead-3D'))
  assert.ok(flowRow.includes('Orca-Dev'))
  assert.ok(flowRow.includes('drawer-participant-arrow'))
  assert.equal((flowRow.match(/class="avatar xs"/g) ?? []).length, 2)
  assert.ok(html.includes('data-exec-graph-node="handoff:handoff-170"'))
  assert.ok(html.includes('Orca-Dev · Handoff'))
  assert.ok(html.includes('data-exec-graph-node="root"'))
  assert.equal(html.includes('Validador-Entregas'), false)
  harness.closeDrawer()
})

test('Item 178: cabeçalho EXECUÇÕES alinha Handoffs (H) aos nós delegados do Grafo DAG', async () => {
  const harness = await prepareTest()
  const devBot: BotNode = {
    ...makeBot(),
    id: 'bot-orca-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    roleLabel: 'Dev',
    fullRoleLabel: 'Dev',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/C1.svg' },
    accentHex: '#0284c7'
  }
  const valBot: BotNode = {
    ...makeBot(),
    id: 'bot-val-185',
    name: 'Validador-Entregas',
    folder: 'validador-entregas',
    roleLabel: 'Validador',
    fullRoleLabel: 'Validador',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/D1.svg' },
    accentHex: '#7c3aed'
  }
  const item185 = makeItem(185, 'Item 185 com 7 nós no grafo', {
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead-3D',
    assigneeBotName: 'Validador-Entregas',
    linkedDispatches: ['ctx_185_w1', 'ctx_185_w2', 'ctx_185_w3', 'ctx_185_w4'],
    updatedAtMs: NOW - 1_000,
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 3_600_000,
      tokensPartial: false,
      tokens: { input: 1_000, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
      principal: {
        chatId: 'chat-185-owner',
        tokens: { input: 1_000, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0 }
      },
      delegatedSessions: [
        {
          sessionId: 'sess-185-dev',
          chatId: 'sess-185-dev',
          messageId: 'msg-185-dev',
          depth: 1,
          createdAtMs: NOW - 3_000_000,
          targetBotId: 'bot-orca-dev',
          targetBotName: 'Orca-Dev',
          targetBotFolder: 'orca-dev'
        }
      ]
    }
  })
  const insights185: ItemInsights = {
    ...emptyInsights(185, { found: true }),
    handoffs: [
      {
        id: 'handoff-185',
        sessionId: 'sess-185-dev',
        chatId: 'sess-185-dev',
        messageId: 'msg-185-dev',
        handoffMessageId: 'msg-185-dev',
        subject: 'Delegar entrega 185',
        depth: 1,
        createdAtMs: NOW - 3_000_000,
        targetBotId: 'bot-orca-dev',
        targetBotName: 'Orca-Dev',
        targetBotFolder: 'orca-dev',
        workerDispatchIds: [],
        workers: []
      }
    ],
    workers: { total: 0, highContextCount: 0, items: [] }
  }
  const current = harness.currentSnapshot()
  await harness.updateSnapshot({
    bots: [
      ...current.bots.filter((bot) => bot.id !== 'bot-orca-dev' && bot.id !== 'bot-val-185'),
      devBot,
      valBot
    ],
    sessionBots: {},
    items: [...current.items.filter((entry) => entry.number !== 185), item185]
  })
  harness.responders.set(185, () => insights185)
  harness.openItem(findItem(harness, 185))
  await harness.flush()

  clickDrawerControl(harness, { execView: 'list' })
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="list"'))
  assert.equal(
    /class="exec-counts"[^>]*>([^<]*)</.exec(html)?.[1] ?? '',
    'Workers (4) · Bot principal (1) · Handoffs (2)'
  )

  clickDrawerControl(harness, { execView: 'graph' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-count="7"'))
  assert.equal(
    /class="exec-counts"[^>]*>([^<]*)</.exec(html)?.[1] ?? '',
    'Workers (4) · Bot principal (1) · Handoffs (2)'
  )
  harness.closeDrawer()
})

test('Item 178: Pronto quando recolhido por padrão, expande sem duplicar preview e preserva estado no patch', async () => {
  const harness = await prepareTest()
  const item = makeItem(180, 'Item 178 pronto quando', {
    status: 'in-progress',
    nextStepLabel: 'Rodar estágio 1 · depois abrir PR',
    fullNextStepLabel: 'Rodar estágio 1 · depois abrir PR',
    doneMeans: '(1) Critério Alfa (2) Critério Beta (3) Critério Gama',
    fullDoneMeans: '(1) Critério Alfa (2) Critério Beta (3) Critério Gama',
    updatedAtMs: NOW - 1_000
  })
  const current = harness.currentSnapshot()
  await harness.updateSnapshot({
    items: [...current.items.filter((entry) => entry.number !== 180), item]
  })
  harness.openItem(findItem(harness, 180))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-done-state="collapsed"'))
  assert.ok(html.includes('data-open="false"'))
  assert.ok(html.includes('Pronto quando (3 critérios)'))
  assert.ok(html.includes('drawer-done-preview'))
  assert.ok(html.includes('data-dom-key="drawer-done-body" hidden></div>'))
  assert.ok(html.includes('Próximo passo'))
  assert.ok(html.includes('drawer-next-banner'))
  const bannerPos = html.indexOf('drawer-next-banner')
  assert.ok(bannerPos >= 0 && bannerPos < html.indexOf('data-dom-key="drawer-meta-grid"'))
  assert.ok(bannerPos < html.indexOf('data-dom-key="drawer-done"'))

  clickDrawerControl(harness, { toggleDrawerDone: '1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-done-state="expanded"'))
  assert.ok(html.includes('data-open="true"'))
  assert.equal(html.includes('drawer-done-preview'), false)
  assert.equal((html.match(/Critério Alfa/g) ?? []).length, 1)
  assert.equal((html.match(/class="done-num"/g) ?? []).length, 3)
  assert.ok(html.includes('class="done-num" aria-hidden="true">1</span>'))
  assert.ok(html.includes('class="done-num" aria-hidden="true">2</span>'))
  assert.ok(html.includes('class="done-num" aria-hidden="true">3</span>'))
  assert.equal(html.includes('data-dom-key="drawer-done-body" hidden'), false)

  await harness.updateSnapshot({})
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-done-state="expanded"'))
  assert.ok(html.includes('data-open="true"'))
  assert.equal(html.includes('drawer-done-preview'), false)
  assert.equal(html.includes('data-dom-key="drawer-done-body" hidden'), false)
  assert.equal((html.match(/Critério Alfa/g) ?? []).length, 1)

  clickDrawerControl(harness, { toggleDrawerDone: '1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-done-state="collapsed"'))
  assert.ok(html.includes('data-open="false"'))
  assert.ok(html.includes('drawer-done-preview'))
  harness.closeDrawer()
})

test('Item 178: waiting com handoff ativo usa status verde Em execução e badge neutro; partial real segue âmbar', async () => {
  const harness = await prepareTest()
  const devBot: BotNode = {
    ...makeBot(),
    id: 'bot-orca-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    roleLabel: 'Dev',
    fullRoleLabel: 'Dev',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/C1.svg' },
    accentHex: '#0284c7'
  }
  const itemWaiting = makeItem(181, 'Item waiting com handoff ativo', {
    status: 'waiting',
    currentStage: 'autor',
    nextStepLabel: 'Orca-Dev rodando Estágio 1/2 · depois abrir PR',
    fullNextStepLabel: 'Orca-Dev rodando Estágio 1/2 · depois abrir PR',
    handoffTargetName: 'Orca-Dev',
    handoffTargetBotId: 'bot-orca-dev',
    assigneeBotName: 'Orca-Dev',
    activeWorkerCount: 1,
    updatedAtMs: NOW - 1_000,
    lastActivityAtMs: NOW - 4_000,
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 20 * 60_000,
      executionStartedAtMs: NOW - 12 * 60_000,
      tokensPartial: false,
      tokens: {
        input: 578_600,
        output: 54_700,
        cacheRead: 55_200_000,
        cacheWrite: 0,
        reasoning: 0,
        cost: 0.34
      },
      delegatedSessions: [
        {
          sessionId: 'sess-orca-dev-181',
          messageId: 'msg-181',
          chatId: 'sess-orca-dev-181',
          depth: 1,
          createdAtMs: NOW - 12 * 60_000,
          targetBotId: 'bot-orca-dev',
          targetBotName: 'Orca-Dev',
          targetBotFolder: 'orca-dev'
        }
      ]
    }
  })
  const itemPartial = makeItem(182, 'Item com telemetria parcial real', {
    status: 'in-progress',
    updatedAtMs: NOW - 1_000,
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 5 * 60_000,
      executionStartedAtMs: NOW - 4 * 60_000,
      tokensPartial: true,
      tokens: { input: 10_000, output: 2_000, cacheRead: 0, cacheWrite: 0, reasoning: 0 }
    }
  })
  const current = harness.currentSnapshot()
  await harness.updateSnapshot({
    bots: [...current.bots.filter((bot) => bot.id !== 'bot-orca-dev'), devBot],
    items: [...current.items.filter((entry) => entry.number !== 181 && entry.number !== 182), itemWaiting, itemPartial]
  })

  harness.openItem(findItem(harness, 181))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-status="running"'))
  assert.ok(html.includes('● Em execução · Orca-Dev'))
  assert.ok(html.includes('Board Team lead-3D: Aguardando · Orca-Dev em execução ao vivo'))
  assert.equal(html.includes('class="pill st-wait" title="Status do item: Aguardando"'), false)
  assert.equal((html.match(/data-telemetry-badge="live"/g) ?? []).length, 2)
  assert.equal(html.includes('usage-partial'), false)
  assert.equal(html.includes('data-telemetry-badge="partial"'), false)
  assert.ok(html.includes('ao vivo'))
  assert.ok(html.includes('drawer-next-banner is-handoff'))
  assert.ok(html.includes('+ 8m em fila'))
  assert.ok(html.includes('$0,34 real'))
  assert.equal(html.includes('~$0,34'), false)
  assert.ok(html.includes('cache hit ~99% · 55,2M lidos'))
  assert.ok(html.includes('drawer-participant-link'))
  assert.ok(html.includes('data-open-bot="bot-orca-dev"'))

  harness.openItem(findItem(harness, 182))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.equal((html.match(/class="pill usage-partial"/g) ?? []).length, 2)
  assert.equal((html.match(/>parcial</g) ?? []).length, 2)
  assert.equal((html.match(/data-telemetry-badge="partial"/g) ?? []).length, 2)
  assert.equal(html.includes('data-telemetry-badge="live"'), false)
  harness.closeDrawer()
})

test('Item 178: sem fila e sem custo não exibem ruído; PR fica no card 3 dentro da grade 2x2', async () => {
  const harness = await prepareTest()
  const itemClean = makeItem(183, 'Item enxuto sem espera', {
    status: 'in-progress',
    updatedAtMs: NOW - 1_000,
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 10 * 60_000,
      executionStartedAtMs: NOW - 10 * 60_000 + 30_000,
      tokensPartial: false,
      tokens: { input: 1_000, output: 500, cacheRead: 0, cacheWrite: 0, reasoning: 0 }
    }
  })
  const itemPr = makeItem(184, 'Item com PR aberto', {
    status: 'in-progress',
    linkedPrUrl: 'https://github.com/athosroque/team-flow-cockpit/pull/184',
    linkedPrNumber: 184,
    linkedPrState: 'open',
    linkedPrChecks: 'passed',
    updatedAtMs: NOW - 1_000
  })
  const current = harness.currentSnapshot()
  await harness.updateSnapshot({
    items: [...current.items.filter((entry) => entry.number !== 183 && entry.number !== 184), itemClean, itemPr]
  })

  harness.openItem(findItem(harness, 183))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.equal(html.includes('em fila'), false)
  assert.equal(html.includes('NaN'), false)
  assert.equal(html.includes('~$'), false)
  assert.equal(html.includes('~$0,00'), false)
  assert.ok(html.includes('● Em execução · Team lead-3D'))

  harness.openItem(findItem(harness, 184))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.equal((html.match(/class="drawer-meta-cell/g) ?? []).length, 4)
  const prStart = html.indexOf('class="drawer-meta-cell drawer-meta-pr"')
  const prEnd = html.indexOf('class="drawer-meta-cell', prStart + 1)
  const prCard = prStart >= 0 ? html.slice(prStart, prEnd > prStart ? prEnd : undefined) : ''
  assert.ok(prCard.includes('class="pr-pill open"'))
  assert.ok(prCard.includes('pull/184'))
  assert.ok(prCard.includes('ci-pill is-passing'))
  assert.ok(prCard.includes('CI aprovado'))
  assert.equal(html.includes('PR pendente'), false)
  harness.closeDrawer()
})
