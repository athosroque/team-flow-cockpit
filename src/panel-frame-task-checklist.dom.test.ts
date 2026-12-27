import { assert, test } from 'orca/testing'
import type { TelemetrySnapshot } from './types'
import { NOW, brt, MockElement, tokens, rounds, makeBot, sliceCard, createDom, clickDom, mountPanelFrameFresh, item145HomeRef, item145Worker, parsedSlot, sliceThread, item151Checklist, taskChecklistSlotOf } from './panel-frame-dom-test-helpers'

function item151Snapshot(): TelemetrySnapshot {
  const homeRef = item145HomeRef('chat-home-tasks', NOW - 30_000)
  return {
    generatedAtMs: NOW,
    revision: 151,
    bots: [
      makeBot({
        id: 'bot-tasks',
        name: 'Bot Tarefas',
        liveState: 'working',
        chatScopeLabel: 'Home',
        telemetryChat: homeRef,
        latestChat: homeRef,
        hasLocalTelemetry: true,
        chatTelemetryAvailable: true,
        chatTokens: tokens({ input: 3_000, output: 600, cacheRead: 8_000 }),
        chatRounds: rounds([20_000, 30_000], NOW - 30_000),
        modelContextLimit: 200_000,
        activeWorkers: [
          {
            ...item145Worker('bot-tasks', 'Bot Tarefas', 'ctx_tasks_worker', 'opencode', 'Worker Tarefas'),
            tasks: item151Checklist([
              ['Preparar fixtures', 'done'],
              ['Atualizar card', 'in_progress'],
              ['Rodar suíte', 'pending'],
              ['Abrir PR', 'pending']
            ])
          }
        ],
        homeTasks: item151Checklist([
          ['Revisar Home', 'done'],
          ['Rodar checks', 'pending'],
          ['Mergear', 'pending']
        ]),
        recentNonHomeChat: {
          sessionId: 'chat-tasks',
          chatId: 'chat-tasks',
          title: 'Chat paralelo ativo',
          hostId: 'local',
          contextTokens: 20_000,
          contextLimit: 200_000,
          contextPct: 10,
          roundsCount: 2,
          tokens: tokens({ input: 1_000, output: 200, cacheRead: 3_000 }),
          activityAtMs: NOW - 10_000,
          activityAt: brt(NOW - 10_000),
          isActive: true,
          status: 'active',
          tasks: item151Checklist([
            ['Revisar chat', 'in_progress'],
            ['Publicar', 'pending']
          ])
        },
        lastActivityAtMs: NOW - 10_000,
        lastActivityAt: brt(NOW - 10_000)
      })
    ],
    sessionBots: {},
    items: [
      {
        number: 151,
        title: 'Item 151 checklist vivo',
        ownerBotId: 'bot-tasks',
        ownerBotName: 'Bot Tarefas',
        currentStage: 'autor',
        nextStepLabel: 'Validar checklist',
        status: 'in-progress',
        progressPct: 50,
        linkedDispatches: ['ctx_tasks_worker'],
        updatedAtMs: NOW,
        createdAtMs: NOW,
        tasks: item151Checklist([
          ['Abrir drawer', 'done'],
          ['Ler snapshot', 'done'],
          ['Atualizar drawer', 'in_progress'],
          ['Fechar item', 'pending']
        ])
      }
    ],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 1,
      waiting: 0,
      activeWorkersLocal: 1,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

async function mountItem151(tag: string): Promise<ReturnType<typeof createDom>> {
  const dom = createDom(item151Snapshot())
  await mountPanelFrameFresh(tag)
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  return dom
}

test('Item 151: patchTelemetryDom atualiza worker 1/4 → 3/4 → 4/4 in-place mantendo o card expandido', async () => {
  const dom = await mountItem151('item151-live')
  try {
    const key = 'worker:ctx_tasks_worker'
    const htmlInitial = dom.root.innerHTML
    assert.ok(htmlInitial.includes(`data-task-checklist-slot="${key}"`))
    assert.equal(taskChecklistSlotOf(dom.root, key).innerHTML, '')
    assert.ok(htmlInitial.includes(`data-toggle-thread-tasks="${key}" aria-expanded="false"`))
    assert.ok(htmlInitial.includes('▸ ☑ 1/4'))
    assert.equal(sliceThread(htmlInitial, 'ctx_tasks_worker').includes('task-checklist-card'), false)

    dom.requests.length = 0
    clickDom(dom, { toggleThreadTasks: key })
    const htmlOpen = dom.root.innerHTML
    assert.ok(htmlOpen.includes(`data-toggle-thread-tasks="${key}" aria-expanded="true"`))
    assert.ok(htmlOpen.includes('▾ ☑ 1/4'))
    const initial = taskChecklistSlotOf(dom.root, key).innerHTML
    assert.equal(initial.includes('is-collapsed'), false)
    assert.equal(initial.includes('task-checklist-head'), false)
    assert.equal(initial.includes('data-task-checklist-toggle'), false)
    assert.ok(initial.includes('data-task-checklist-progress="1/4"'))
    assert.ok(initial.includes('Atualizar card'))
    assert.ok(initial.includes('task-checklist-item is-done'))
    assert.ok(initial.includes('task-checklist-item is-in_progress'))
    assert.ok(initial.includes('task-checklist-item is-pending'))
    assert.equal(dom.requests.length, 0)

    const next1 = JSON.parse(JSON.stringify(item151Snapshot())) as TelemetrySnapshot
    next1.generatedAtMs = NOW + 5_000
    next1.bots[0].activeWorkers[0].tasks = item151Checklist([
      ['Preparar fixtures', 'done'],
      ['Concluir card', 'done'],
      ['Rodar suíte', 'done'],
      ['Abrir PR', 'in_progress']
    ])
    next1.bots[0].homeTasks = item151Checklist([
      ['Revisar Home', 'done'],
      ['Rodar checks', 'done'],
      ['Mergear', 'pending']
    ])
    next1.bots[0].recentNonHomeChat!.tasks = item151Checklist([
      ['Revisar chat', 'done'],
      ['Publicar', 'done']
    ])
    dom.emitSnapshot(next1)
    assert.equal(dom.root.innerHTML, htmlOpen)
    const slot1 = taskChecklistSlotOf(dom.root, key).innerHTML
    assert.equal(slot1.includes('is-collapsed'), false)
    assert.equal(slot1.includes('task-checklist-head'), false)
    assert.ok(slot1.includes('data-task-checklist-progress="3/4"'))
    assert.ok(slot1.includes('Abrir PR'))
    assert.equal(slot1.includes('Atualizar card'), false)
    assert.ok(slot1.includes('task-checklist-item is-in_progress'))
    assert.equal((slot1.match(/task-checklist-item is-done/g) ?? []).length, 3)
    assert.equal((slot1.match(/task-checklist-item is-pending/g) ?? []).length, 0)
    assert.ok(taskChecklistSlotOf(dom.root, 'bot-home:bot-tasks').innerHTML.includes('2/3'))
    // Item 160/179: checklist do chat concluída (2/2) fica no corpo de `▸ Recente:` e não duplica no card.
    assert.equal(dom.root.innerHTML.includes('data-task-checklist-slot="bot-chat:chat-tasks"'), false)
    assert.equal(dom.root.innerHTML.includes('data-chat-parent-tasks="chat-tasks"'), false)
    clickDom(dom, { botRecentCollapseToggle: 'bot-tasks' })
    const recentExpanded = sliceCard(dom.root.innerHTML, 'bot-tasks')
    assert.ok(recentExpanded.includes('▾ Recente: Chat paralelo ativo · Agora · 2/2'))
    assert.ok(recentExpanded.includes('data-task-checklist-surface="recent"'))
    assert.ok(taskChecklistSlotOf(dom.root, 'bot-chat:chat-tasks').innerHTML.includes('2/2'))
    assert.equal(dom.requests.length, 0)

    const next2 = JSON.parse(JSON.stringify(next1)) as TelemetrySnapshot
    next2.revision = 152
    next2.generatedAtMs = NOW + 10_000
    next2.bots[0].activeWorkers[0].tasks = item151Checklist([
      ['Preparar fixtures', 'done'],
      ['Concluir card', 'done'],
      ['Rodar suíte', 'done'],
      ['Abrir PR', 'done']
    ])
    next2.bots[0].homeTasks = item151Checklist([
      ['Revisar Home', 'done'],
      ['Rodar checks', 'done'],
      ['Mergear', 'done']
    ])
    dom.emitSnapshot(next2)
    const htmlFinal = dom.root.innerHTML
    assert.ok(htmlFinal.includes(`data-toggle-thread-tasks="${key}" aria-expanded="true"`))
    assert.ok(htmlFinal.includes('▾ ☑ 4/4'))
    const slot2 = taskChecklistSlotOf(dom.root, key).innerHTML
    assert.equal(slot2.includes('is-collapsed'), false)
    assert.equal(slot2.includes('task-checklist-head'), false)
    assert.ok(slot2.includes('data-task-checklist-progress="4/4"'))
    assert.equal((slot2.match(/task-checklist-item is-done/g) ?? []).length, 4)
    assert.equal(slot2.includes('task-checklist-item is-in_progress'), false)
    assert.equal(slot2.includes('task-checklist-item is-pending'), false)
    assert.ok(slot2.includes('Abrir PR'))
    assert.ok(taskChecklistSlotOf(dom.root, 'bot-home:bot-tasks').innerHTML.includes('3/3'))
    assert.equal(dom.root.innerHTML.includes(`data-task-checklist-slot="${key}"`), true)
  } finally {
    dom.dispose()
  }
})

test('Item 151: checklist surge no slot, some pós-/clear e preserva ordem vertical e gráfico', async () => {
  const without = JSON.parse(JSON.stringify(item151Snapshot())) as TelemetrySnapshot
  delete without.bots[0].activeWorkers[0].tasks
  delete without.bots[0].homeTasks
  delete without.bots[0].recentNonHomeChat!.tasks
  delete without.items[0].tasks
  const dom = createDom(without)
  await mountPanelFrameFresh('item151-appear')
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  try {
    const key = 'worker:ctx_tasks_worker'
    assert.equal(taskChecklistSlotOf(dom.root, key).innerHTML, '')
    // Item 160: Home ociosa com worker ativo nasce recolhida; expandir restaura gráfico/ordem.
    assert.ok(sliceCard(dom.root.innerHTML, 'bot-tasks').includes('▸ Home (ociosa)'))
    clickDom(dom, { botHomeCollapseToggle: 'bot-tasks' })
    clickDom(dom, { botChartToggle: 'bot-tasks' })
    const chartBefore = parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-tasks').innerHTML
    assert.ok(chartBefore.includes('bot-chart-area'))

    assert.equal(dom.root.innerHTML.includes('data-toggle-thread-tasks'), false)

    const appeared = JSON.parse(JSON.stringify(without)) as TelemetrySnapshot
    appeared.revision = 152
    appeared.generatedAtMs = NOW + 5_000
    appeared.bots[0].activeWorkers[0].tasks = item151Checklist([
      ['Checklist vivo', 'done'],
      ['Segunda etapa', 'in_progress'],
      ['Terceira etapa', 'pending']
    ])
    dom.emitSnapshot(appeared)
    const appearedHtml = dom.root.innerHTML
    assert.ok(appearedHtml.includes('data-toggle-thread-tasks="worker:ctx_tasks_worker"'))
    assert.ok(appearedHtml.includes('▸ ☑ 1/3'))
    assert.equal(taskChecklistSlotOf(dom.root, key).innerHTML, '')
    assert.equal(appearedHtml.includes('task-checklist-card'), false)
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-tasks').innerHTML,
      chartBefore
    )

    clickDom(dom, { toggleThreadTasks: key })
    assert.ok(dom.root.innerHTML.includes('▾ ☑ 1/3'))
    const expandedSlot = taskChecklistSlotOf(dom.root, key).innerHTML
    assert.ok(expandedSlot.includes('task-checklist-card'))
    assert.ok(expandedSlot.includes('Checklist vivo'))
    assert.equal(expandedSlot.includes('task-checklist-head'), false)
    assert.equal(expandedSlot.includes('is-collapsed'), false)
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-tasks').innerHTML,
      chartBefore
    )

    clickDom(dom, { toggleThreadTasks: key })
    assert.ok(dom.root.innerHTML.includes('▸ ☑ 1/3'))
    assert.equal(taskChecklistSlotOf(dom.root, key).innerHTML, '')

    const cleared = JSON.parse(JSON.stringify(appeared)) as TelemetrySnapshot
    cleared.revision = 153
    cleared.generatedAtMs = NOW + 8_000
    delete cleared.bots[0].activeWorkers[0].tasks
    dom.emitSnapshot(cleared)
    assert.equal(dom.root.innerHTML.includes('data-toggle-thread-tasks'), false)
    assert.equal(taskChecklistSlotOf(dom.root, key).innerHTML, '')
    assert.equal(dom.root.innerHTML.includes('task-checklist-card'), false)
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-tasks').innerHTML,
      chartBefore
    )

    const rendered = JSON.parse(JSON.stringify(cleared)) as TelemetrySnapshot
    rendered.revision = 154
    rendered.generatedAtMs = NOW + 10_000
    rendered.bots[0].activeWorkers[0].tasks = item151Checklist([
      ['Checklist vivo', 'done'],
      ['Segunda etapa', 'done'],
      ['Terceira etapa', 'in_progress']
    ])
    dom.emitSnapshot(rendered)
    const renderedHtml = dom.root.innerHTML
    const card = sliceCard(renderedHtml, 'bot-tasks')
    const workerPos = card.indexOf(`data-task-checklist-slot="${key}"`)
    const recentPos = card.indexOf('data-recent-chat-slot="bot-tasks"')
    const chartPos = card.indexOf('data-bot-chart-slot="bot-tasks"')
    assert.ok(chartPos >= 0 && chartPos < workerPos)
    assert.ok(workerPos >= 0 && workerPos < recentPos)
    assert.ok(card.includes('bot-chart-area'))
    assert.ok(card.includes('▸ ☑ 2/3'))
    assert.equal(card.includes('task-checklist-card'), false)
    assert.equal(taskChecklistSlotOf(dom.root, key).innerHTML, '')

    const clearedRendered = JSON.parse(JSON.stringify(rendered)) as TelemetrySnapshot
    clearedRendered.revision = 155
    clearedRendered.generatedAtMs = NOW + 12_000
    delete clearedRendered.bots[0].activeWorkers[0].tasks
    dom.emitSnapshot(clearedRendered)
    const clearedCard = sliceCard(dom.root.innerHTML, 'bot-tasks')
    const clearedWorkerPos = clearedCard.indexOf(`data-task-checklist-slot="${key}"`)
    const clearedRecentPos = clearedCard.indexOf('data-recent-chat-slot="bot-tasks"')
    assert.ok(clearedCard.indexOf('data-bot-chart-slot="bot-tasks"') < clearedWorkerPos)
    assert.ok(clearedWorkerPos >= 0 && clearedWorkerPos < clearedRecentPos)
    assert.ok(clearedCard.includes('bot-chart-area'))
    assert.equal(taskChecklistSlotOf(dom.root, key).innerHTML, '')
    assert.equal(clearedCard.includes('task-checklist-card'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 151: clique no toggle do checklist não dispara ações nem alterna thread/dropdown', async () => {
  const dom = await mountItem151('item151-click')
  try {
    const workerKey = 'ctx_tasks_worker'
    const checklistKey = `worker:${workerKey}`
    assert.equal(dom.root.innerHTML.includes(`thread-body:${workerKey}`), false)
    dom.requests.length = 0
    assert.equal(dom.root.innerHTML.includes('data-toggle-thread-tasks'), true)
    clickDom(dom, { toggleThreadTasks: checklistKey })
    let html = dom.root.innerHTML
    assert.ok(html.includes('data-toggle-thread-tasks="worker:ctx_tasks_worker" aria-expanded="true"'))
    assert.ok(html.includes('▾ ☑ 1/4'))
    assert.ok(taskChecklistSlotOf(dom.root, checklistKey).innerHTML.includes('task-checklist-list'))
    assert.equal(html.includes(`thread-body:${workerKey}`), false)
    assert.equal(dom.drawer.hidden, true)
    clickDom(dom, { toggleThreadTasks: checklistKey })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-toggle-thread-tasks="worker:ctx_tasks_worker" aria-expanded="false"'))
    assert.ok(html.includes('▸ ☑ 1/4'))
    assert.equal(taskChecklistSlotOf(dom.root, checklistKey).innerHTML, '')
    assert.equal(dom.drawer.hidden, true)
    assert.equal(
      dom.requests.some(
        (request) => request.name === 'action:open-bot' || request.name === 'action:open-workspace'
      ),
      false
    )
  } finally {
    dom.dispose()
  }
})

test('Item 151: Drawer aberto recebe checklist 2/4 → 4/4 ao vivo mantendo a preferência do usuário', async () => {
  const dom = await mountItem151('item151-drawer')
  try {
    const itemKey = /data-open-item="([^"]+)"/.exec(dom.root.innerHTML)?.[1] ?? ''
    assert.ok(itemKey)
    clickDom(dom, { openItem: itemKey })
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.innerHTML.includes('ITEM #151'))
    const drawerKey = `drawer:${itemKey}`
    const slotBefore = taskChecklistSlotOf(dom.drawer, drawerKey).innerHTML
    assert.equal(slotBefore.includes('is-collapsed'), false)
    assert.ok(slotBefore.includes('aria-expanded="true"'))
    assert.ok(slotBefore.includes('2/4'))
    assert.ok(slotBefore.includes('Atualizar drawer'))
    assert.ok(slotBefore.includes('task-checklist-list'))

    const next = JSON.parse(JSON.stringify(item151Snapshot())) as TelemetrySnapshot
    next.generatedAtMs = NOW + 5_000
    next.items[0].tasks = item151Checklist([
      ['Abrir drawer', 'done'],
      ['Ler snapshot', 'done'],
      ['Atualizar drawer', 'done'],
      ['Fechar item', 'done']
    ])
    dom.emitSnapshot(next)
    const slotAfter = taskChecklistSlotOf(dom.drawer, drawerKey).innerHTML
    assert.equal(slotAfter.includes('is-collapsed'), false)
    assert.ok(slotAfter.includes('aria-expanded="true"'))
    assert.ok(slotAfter.includes('4/4'))
    assert.equal(slotAfter.includes('task-checklist-item is-in_progress'), false)
    assert.equal((slotAfter.match(/task-checklist-item is-done/g) ?? []).length, 4)
    assert.ok(slotAfter.includes('Atualizar drawer'))

    dom.requests.length = 0
    const toggle = new MockElement({ dataset: { taskChecklistToggle: drawerKey } })
    toggle.setAttribute('aria-expanded', 'true')
    dom.drawer.dispatch('click', {
      target: toggle,
      preventDefault: () => undefined,
      stopPropagation: () => undefined
    })
    assert.equal(
      dom.requests.some(
        (request) => request.name === 'action:open-bot' || request.name === 'action:open-workspace'
      ),
      false
    )
    const collapsedSnap = JSON.parse(JSON.stringify(next)) as TelemetrySnapshot
    collapsedSnap.generatedAtMs = NOW + 8_000
    dom.emitSnapshot(collapsedSnap)
    const slotCollapsed = taskChecklistSlotOf(dom.drawer, drawerKey).innerHTML
    assert.ok(slotCollapsed.includes('is-collapsed'))
    assert.ok(slotCollapsed.includes('aria-expanded="false"'))
    assert.ok(slotCollapsed.includes('4/4'))
    assert.ok(slotCollapsed.includes('Expandir tarefas'))
    assert.equal(dom.drawer.hidden, false)
  } finally {
    dom.dispose()
  }
})
