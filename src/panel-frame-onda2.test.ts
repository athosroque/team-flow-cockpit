import { assert, test } from 'orca/testing'
import { PIPELINE_VIEW_STORAGE_KEY } from './data/kanban-esteira'
import { formatBrtClockParts } from './data/brt-time'
import { ACTIVITY_FILTER_STORAGE_KEY } from './data/activity-view'
import {
  MockElement,
  MockListener,
  activityRowSlice,
  botSlice,
  createStorage,
  feedEvents,
  makeWorker,
  onda2Snapshot,
  threadSlice
} from './panel-frame-onda2-test-helpers'
import type {
  TelemetrySnapshot,
  WorkerExecution
} from './types'

test('Onda 2 UI: 3a aba Atividade (feed BRT + filtros persistidos + Drawer) e mini-log expansivel de tools no worker ativo', async () => {
  const initialSnapshot = onda2Snapshot(1)
  const storage = createStorage({ [PIPELINE_VIEW_STORAGE_KEY]: 'activity' })
  const root = new MockElement({ id: 'root' })
  const drawer = new MockElement({ id: 'drawer' })
  const backdrop = new MockElement({ id: 'drawer-backdrop' })
  drawer.hidden = true
  backdrop.hidden = true
  const elements = new Map<string, MockElement>([
    ['root', root],
    ['drawer', drawer],
    ['drawer-backdrop', backdrop]
  ])
  const documentListeners = new Map<string, MockListener[]>()
  const documentMock = {
    hidden: true,
    activeElement: null,
    body: new MockElement(),
    documentElement: { style: { setProperty: () => undefined } },
    getElementById: (id: string) => elements.get(id) ?? null,
    addEventListener: (type: string, listener: MockListener) => {
      const list = documentListeners.get(type) ?? []
      list.push(listener)
      documentListeners.set(type, list)
    },
    removeEventListener: (type: string, listener: MockListener) => {
      const list = documentListeners.get(type)
      if (!list) return
      documentListeners.set(
        type,
        list.filter((candidate) => candidate !== listener)
      )
    },
    createElement: () => new MockElement(),
    getSelection: () => null,
    execCommand: () => false
  }
  const windowMock = {
    location: { search: '' },
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }
  const pluginListeners = new Map<string, MockListener[]>()
  let currentSnapshot = initialSnapshot
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name: string) => {
        if (name === 'snapshot:initial' || name === 'snapshot:refresh') return currentSnapshot
        return currentSnapshot
      },
      on: (type: string, listener: MockListener) => {
        const list = pluginListeners.get(type) ?? []
        list.push(listener)
        pluginListeners.set(type, list)
        return {
          dispose: () => {
            const entries = pluginListeners.get(type)
            if (entries) pluginListeners.set(type, entries.filter((entry) => entry !== listener))
          }
        }
      }
    }
  }
  const bindings = ['document', 'window', 'orca', 'localStorage'] as const
  const previous = new Map<string, unknown>()
  for (const key of bindings) previous.set(key, (globalThis as Record<string, unknown>)[key])
  ;(globalThis as Record<string, unknown>).document = documentMock
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  ;(globalThis as Record<string, unknown>).localStorage = storage
  const clickRoot = (dataset: Record<string, string>): void => {
    root.dispatch('click', { target: new MockElement({ dataset }) })
  }
  const emitSnapshot = (next: TelemetrySnapshot): void => {
    currentSnapshot = next
    for (const listener of [...(pluginListeners.get('snapshot') ?? [])]) listener(next)
  }
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 10 && !root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    let html = root.innerHTML
    assert.ok(html.includes('cockpit'))

    // 1) Terceira aba Lista | Kanban | Atividade e persistência abre direto na Atividade.
    const listIdx = html.indexOf('data-pipe-view="list"')
    const kanbanIdx = html.indexOf('data-pipe-view="kanban"')
    const activityIdx = html.indexOf('data-pipe-view="activity"')
    assert.ok(listIdx >= 0 && kanbanIdx > listIdx && activityIdx > kanbanIdx)
    assert.ok(html.includes('data-pipe-view="activity" aria-pressed="true">Atividade</button>'))
    assert.ok(html.includes('data-dom-key="activity-feed"'))
    assert.ok(html.includes('data-activity-filter-active="all"'))
    assert.equal(html.includes('data-items-tab="active"'), false)
    assert.equal(html.includes('items-tab-group'), false)
    for (const [id, label] of [
      ['all', 'Todos'],
      ['handoffs', 'Handoffs'],
      ['workers', 'Workers'],
      ['items', 'Itens']
    ] as const) {
      assert.ok(
        html.includes(`data-activity-filter="${id}" aria-pressed="${id === 'all' ? 'true' : 'false'}">${label}</button>`)
      )
    }
    assert.ok(html.includes('6 evento'))
    assert.ok(html.includes('Atividade recente (BRT)'))

    // 2) Renderização factual: BRT nunca UTC, badge por tipo, atores preservados e vínculo real.
    assert.equal((html.match(/class="act-date-sep" role="separator"/g) ?? []).length, 1)
    const handoffRow = activityRowSlice(html, 'ev:handoff')
    assert.ok(handoffRow.includes('class="act-row"'))
    assert.ok(handoffRow.includes('data-toggle-activity="ev:handoff"'))
    assert.ok(handoffRow.includes('role="button"'))
    assert.ok(handoffRow.includes('tabindex="0"'))
    assert.ok(handoffRow.includes('aria-expanded="false"'))
    assert.ok(handoffRow.includes('>▸<'))
    assert.equal(handoffRow.includes('data-open-item'), false)
    assert.equal(handoffRow.includes('act-detail'), false)
    assert.ok(handoffRow.includes('10:32:10 BRT'))
    assert.ok(handoffRow.includes('title="22/12/2026 10:32:10 BRT"'))
    assert.ok(handoffRow.includes('>Handoff<'))
    assert.ok(handoffRow.includes('Bot Orca → Validador-Entregas'))
    assert.ok(handoffRow.includes('title="Handoff recebido para revisão do PR"'))
    assert.equal(handoffRow.includes(String(initialSnapshot.activityFeed?.[0]?.timestampMs)), false)

    const questionRow = activityRowSlice(html, 'ev:question')
    assert.ok(questionRow.includes('class="act-row"'))
    assert.ok(questionRow.includes('data-toggle-activity="ev:question"'))
    assert.equal(questionRow.includes('data-open-item'), false)
    assert.ok(questionRow.includes('desconhecido (abc123)'))
    assert.ok(questionRow.includes('>Pergunta<'))

    const workerRow = activityRowSlice(html, 'ev:worker')
    assert.ok(workerRow.includes('data-toggle-activity="ev:worker"'))
    assert.equal(workerRow.includes('data-open-item'), false)
    assert.ok(workerRow.includes('>Worker<'))
    assert.ok(workerRow.includes('Bot Orca → Worker #1'))

    const doneRow = activityRowSlice(html, 'ev:worker_done')
    assert.ok(doneRow.includes('class="act-row"'))
    assert.ok(doneRow.includes('data-toggle-activity="ev:worker_done"'))
    assert.equal(doneRow.includes('data-open-item'), false)
    assert.ok(doneRow.includes('>Concluído<'))
    assert.equal(doneRow.includes('Worker #1 → Bot Orca'), true)

    const itemRow = activityRowSlice(html, 'ev:item')
    assert.ok(itemRow.includes('data-toggle-activity="ev:item"'))
    assert.equal(itemRow.includes('data-open-item'), false)
    assert.ok(itemRow.includes('>Item<'))
    assert.ok(itemRow.includes('desconhecido (xyz789)'))
    assert.equal(itemRow.includes('desconhecido (xyz789) → desconhecido (xyz789)'), false)

    const unlinkedRow = activityRowSlice(html, 'ev:item_created')
    assert.ok(unlinkedRow.includes('data-toggle-activity="ev:item_created"'))
    assert.equal(unlinkedRow.includes('data-open-item'), false)
    assert.ok(unlinkedRow.includes('Item #71 criado sem vínculo no snapshot'))

    // 2b) Accordion inline: clique no cabeçalho expande detalhes completos sem abrir Drawer.
    clickRoot({ toggleActivity: 'ev:handoff' })
    html = root.innerHTML
    assert.equal(drawer.hidden, true)
    const handoffExpanded = activityRowSlice(html, 'ev:handoff')
    assert.ok(handoffExpanded.includes('class="act-row act-row-expanded"'))
    assert.ok(handoffExpanded.includes('aria-expanded="true"'))
    assert.ok(handoffExpanded.includes('>▾<'))
    assert.ok(handoffExpanded.includes('class="act-detail"'))
    assert.ok(handoffExpanded.includes('class="act-detail-text"'))
    assert.ok(
      handoffExpanded.includes(
        'Handoff recebido para revisão do PR com contexto completo.\nLinha 2: revisar diff de src/panel-frame.ts e confirmar BRT.'
      )
    )
    assert.ok(handoffExpanded.includes('22/12/2026 10:32:10 BRT'))
    assert.ok(handoffExpanded.includes('Bot Orca → Validador-Entregas'))
    assert.ok(handoffExpanded.includes('class="act-detail-actions"'))
    assert.ok(handoffExpanded.includes('data-open-item="local:bot-active:70"'))
    assert.ok(handoffExpanded.includes('>Abrir Item #70</button>'))
    assert.ok(handoffExpanded.includes('Abrir worker/chat ↗'))
    assert.ok(handoffExpanded.includes('data-open-bot="bot-active"'))
    assert.ok(handoffExpanded.includes('data-bot-name="Bot Ativo"'))
    assert.equal(handoffExpanded.includes('data-open-workspace'), false)

    // Accordion por teclado (Enter expande, Space recolhe) e sem botão morto quando não há alvo.
    const toggleQuestion = new MockElement({ dataset: { toggleActivity: 'ev:question' } })
    root.dispatch('keydown', { key: 'Enter', target: toggleQuestion, preventDefault: () => undefined })
    html = root.innerHTML
    const questionExpanded = activityRowSlice(html, 'ev:question')
    assert.ok(questionExpanded.includes('aria-expanded="true"'))
    assert.ok(questionExpanded.includes('>▾<'))
    assert.ok(questionExpanded.includes('Pergunta sem vínculo de item · texto completo para leitura inline.'))
    assert.ok(questionExpanded.includes('22/12/2026 10:32:00 BRT'))
    assert.equal(questionExpanded.includes('data-open-item'), false)
    assert.equal(questionExpanded.includes('Abrir worker/chat'), false)
    assert.equal(questionExpanded.includes('act-detail-actions'), false)
    let spacePrevented = false
    root.dispatch('keydown', {
      key: ' ',
      target: toggleQuestion,
      preventDefault: () => {
        spacePrevented = true
      }
    })
    assert.equal(spacePrevented, true)
    html = root.innerHTML
    assert.ok(activityRowSlice(html, 'ev:question').includes('aria-expanded="false"'))

    // Worker expandido mostra item + workspace (data-open-workspace com atributos do runOpenWorkspace).
    clickRoot({ toggleActivity: 'ev:worker' })
    html = root.innerHTML
    const workerExpanded = activityRowSlice(html, 'ev:worker')
    assert.ok(workerExpanded.includes('data-open-item="local:bot-active:70"'))
    assert.ok(workerExpanded.includes('>Abrir Item #70</button>'))
    assert.ok(workerExpanded.includes('data-open-workspace="ws-live"'))
    assert.ok(workerExpanded.includes('data-workspace-branch="athos/cockpit-pos-onda2-ux"'))
    assert.ok(workerExpanded.includes('data-workspace-identity="id-live"'))
    assert.ok(workerExpanded.includes('data-workspace-host="local"'))
    assert.ok(workerExpanded.includes('Abrir worker/chat ↗'))
    assert.ok(workerExpanded.includes('Branch: <code>athos/cockpit-pos-onda2-ux</code>'))
    assert.ok(workerExpanded.includes('Workspace: <code>ws-live</code>'))
    assert.equal(workerExpanded.includes('data-open-bot'), false)

    // Item com itemKey resolve o número pelo snapshot; sem vínculo/alvo omite ações.
    clickRoot({ toggleActivity: 'ev:item' })
    html = root.innerHTML
    const itemExpanded = activityRowSlice(html, 'ev:item')
    assert.ok(itemExpanded.includes('data-open-item="local:bot-active:70"'))
    assert.ok(itemExpanded.includes('>Abrir Item #70</button>'))
    assert.equal(itemExpanded.includes('Abrir worker/chat'), false)
    clickRoot({ toggleActivity: 'ev:item_created' })
    html = root.innerHTML
    const unlinkedExpanded = activityRowSlice(html, 'ev:item_created')
    assert.ok(unlinkedExpanded.includes('Item #71 criado sem vínculo no snapshot (detalhe expandido).'))
    assert.equal(unlinkedExpanded.includes('act-detail-actions'), false)
    assert.equal(unlinkedExpanded.includes('Abrir worker/chat'), false)

    // 3) Clique no evento vinculado abre o Drawer do item sem colapsar o accordion.
    clickRoot({ openItem: 'local:bot-active:70' })
    assert.equal(drawer.hidden, false)
    assert.ok(drawer.innerHTML.includes('Item com vínculo para o Drawer'))
    html = root.innerHTML
    assert.ok(activityRowSlice(html, 'ev:handoff').includes('aria-expanded="true"'))
    assert.ok(activityRowSlice(html, 'ev:handoff').includes('class="act-detail"'))

    // 4) Filtros filtram por categoria, persistem em localStorage e atualizam currentViewKey/render.
    clickRoot({ activityFilter: 'handoffs' })
    html = root.innerHTML
    assert.equal(storage.dump()[ACTIVITY_FILTER_STORAGE_KEY], 'handoffs')
    assert.ok(html.includes('data-activity-filter-active="handoffs"'))
    assert.ok(html.includes('data-activity-filter="handoffs" aria-pressed="true"'))
    assert.ok(html.includes('data-dom-key="act:ev:handoff"'))
    assert.ok(html.includes('data-dom-key="act:ev:question"'))
    assert.equal(html.includes('data-dom-key="act:ev:worker"'), false)
    assert.equal(html.includes('data-dom-key="act:ev:item"'), false)
    assert.ok(html.includes('2 evento'))

    clickRoot({ activityFilter: 'workers' })
    html = root.innerHTML
    assert.equal(storage.dump()[ACTIVITY_FILTER_STORAGE_KEY], 'workers')
    assert.ok(html.includes('data-dom-key="act:ev:worker"'))
    assert.ok(html.includes('data-dom-key="act:ev:worker_done"'))
    assert.equal(html.includes('data-dom-key="act:ev:handoff"'), false)

    clickRoot({ activityFilter: 'items' })
    html = root.innerHTML
    assert.equal(storage.dump()[ACTIVITY_FILTER_STORAGE_KEY], 'items')
    assert.ok(html.includes('data-dom-key="act:ev:item"'))
    assert.ok(html.includes('data-dom-key="act:ev:item_created"'))
    assert.equal(html.includes('data-dom-key="act:ev:worker"'), false)

    // Estado vazio discreto quando o filtro não tem eventos.
    const onlyHandoffs = onda2Snapshot(2)
    onlyHandoffs.activityFeed = (onlyHandoffs.activityFeed ?? []).filter(
      (event) => event.category === 'handoffs'
    )
    emitSnapshot(onlyHandoffs)
    html = root.innerHTML
    assert.ok(html.includes('Nenhum evento recente neste filtro.'))
    assert.ok(html.includes('data-dom-key="activity-empty"'))
    assert.equal(html.includes('data-dom-key="act:ev:item"'), false)
    assert.ok(html.includes('data-activity-filter-active="items"'))

    const restored = onda2Snapshot(3)
    emitSnapshot(restored)
    clickRoot({ activityFilter: 'all' })
    html = root.innerHTML
    assert.equal(storage.dump()[ACTIVITY_FILTER_STORAGE_KEY], 'all')
    assert.ok(html.includes('data-dom-key="act:ev:handoff"'))
    assert.ok(html.includes('data-dom-key="act:ev:item_created"'))

    // 4b) Separadores de data em BRT: Hoje · DD/MM, Ontem · DD/MM e DD/MM ao cruzar o dia.
    const sepNow = Date.now()
    const todayDate = formatBrtClockParts(sepNow).dateBrt
    const yesterdayDate = formatBrtClockParts(sepNow - 86_400_000).dateBrt
    const olderDate = formatBrtClockParts(sepNow - 2 * 86_400_000).dateBrt
    const dateSnap = onda2Snapshot(31)
    dateSnap.activityFeed = [
      {
        id: 'ev:d1',
        category: 'items',
        kind: 'item_status',
        timestampMs: sepNow - 1_000,
        timeBrt: '09:00:00',
        dateBrt: todayDate,
        actorLabel: 'Bot Ativo',
        targetLabel: 'Bot Ativo',
        summary: 'Evento de hoje A'
      },
      {
        id: 'ev:d2',
        category: 'items',
        kind: 'item_status',
        timestampMs: sepNow - 2_000,
        timeBrt: '08:59:00',
        dateBrt: todayDate,
        actorLabel: 'Bot Ativo',
        targetLabel: 'Bot Ativo',
        summary: 'Evento de hoje B'
      },
      {
        id: 'ev:d3',
        category: 'items',
        kind: 'item_status',
        timestampMs: sepNow - 3_000,
        timeBrt: '23:59:00',
        dateBrt: yesterdayDate,
        actorLabel: 'Bot Ativo',
        targetLabel: 'Bot Ativo',
        summary: 'Evento de ontem'
      },
      {
        id: 'ev:d4',
        category: 'items',
        kind: 'item_status',
        timestampMs: sepNow - 4_000,
        timeBrt: '12:00:00',
        dateBrt: olderDate,
        actorLabel: 'Bot Ativo',
        targetLabel: 'Bot Ativo',
        summary: 'Evento mais antigo'
      }
    ]
    emitSnapshot(dateSnap)
    html = root.innerHTML
    const labelToday = `Hoje · ${todayDate.slice(0, 5)}`
    const labelYesterday = `Ontem · ${yesterdayDate.slice(0, 5)}`
    const labelOlder = olderDate.slice(0, 5)
    assert.equal((html.match(/class="act-date-sep" role="separator"/g) ?? []).length, 3)
    assert.ok(
      html.includes(
        `class="act-date-sep" role="separator" aria-label="${labelToday}"><span>${labelToday}</span></div>`
      )
    )
    assert.ok(
      html.includes(
        `class="act-date-sep" role="separator" aria-label="${labelYesterday}"><span>${labelYesterday}</span></div>`
      )
    )
    assert.ok(
      html.includes(
        `class="act-date-sep" role="separator" aria-label="${labelOlder}"><span>${labelOlder}</span></div>`
      )
    )
    const todaySepIdx = html.indexOf(`aria-label="${labelToday}"`)
    const yesterdaySepIdx = html.indexOf(`aria-label="${labelYesterday}"`)
    const olderSepIdx = html.indexOf(`aria-label="${labelOlder}"`)
    assert.ok(todaySepIdx >= 0 && todaySepIdx < yesterdaySepIdx && yesterdaySepIdx < olderSepIdx)
    assert.equal(
      (html.slice(todaySepIdx, yesterdaySepIdx).match(/class="act-date-sep"/g) ?? []).length,
      1
    )
    const dateFeedSlice = html.slice(html.indexOf('data-dom-key="activity-feed"'), olderSepIdx + 2500)
    assert.equal(/timestampMs/.test(dateFeedSlice), false)
    emitSnapshot(onda2Snapshot(32))

    // 5) Lista/Kanban não renderizam o feed; aba persiste; localStorage com erro não derruba.
    clickRoot({ pipeView: 'list' })
    html = root.innerHTML
    assert.equal(storage.dump()[PIPELINE_VIEW_STORAGE_KEY], 'list')
    assert.ok(html.includes('class="table-pipe"'))
    assert.equal(html.includes('data-dom-key="activity-feed"'), false)
    assert.equal(html.includes('data-activity-filter='), false)
    assert.ok(html.includes('data-pipe-view="list" aria-pressed="true">Lista</button>'))
    assert.ok(html.includes('data-items-tab="active"'))
    assert.ok(html.includes('Ativos ('))
    assert.ok(html.includes('data-items-tab="active" aria-pressed="true"'))

    clickRoot({ pipeView: 'kanban' })
    html = root.innerHTML
    assert.equal(storage.dump()[PIPELINE_VIEW_STORAGE_KEY], 'kanban')
    assert.ok(html.includes('data-dom-key="kb-board"'))
    assert.equal(html.includes('data-dom-key="activity-feed"'), false)
    assert.equal(html.includes('data-activity-filter='), false)
    assert.ok(html.includes('data-items-tab="active"'))

    clickRoot({ pipeView: 'activity' })
    html = root.innerHTML
    assert.equal(storage.dump()[PIPELINE_VIEW_STORAGE_KEY], 'activity')
    assert.ok(html.includes('data-dom-key="activity-feed"'))
    assert.equal(html.includes('data-items-tab="active"'), false)
    assert.equal(html.includes('items-tab-group'), false)

    storage.setThrowOnWrite(true)
    const beforeThrow = storage.dump()
    clickRoot({ activityFilter: 'workers' })
    html = root.innerHTML
    assert.equal(storage.dump()[ACTIVITY_FILTER_STORAGE_KEY], beforeThrow[ACTIVITY_FILTER_STORAGE_KEY])
    assert.ok(html.includes('data-activity-filter-active="workers"'))
    clickRoot({ pipeView: 'list' })
    html = root.innerHTML
    assert.equal(storage.dump()[PIPELINE_VIEW_STORAGE_KEY], 'activity')
    assert.ok(html.includes('class="table-pipe"'))
    assert.ok(html.includes('data-items-tab="active"'))
    storage.setThrowOnWrite(false)

    clickRoot({ activityFilter: 'all' })
    html = root.innerHTML
    assert.equal(html.includes('data-dom-key="activity-feed"'), false)

    // 6) Mini-log somente em workers ativos (kind worker e estado ativo), recolhido por padrão.
    assert.ok(threadSlice(html, 'ctx_tools_live').includes('data-toggle-tool-log="ctx_tools_live" aria-expanded="false"'))
    assert.ok(threadSlice(html, 'ctx_tools_live').includes('▸ Tools'))
    assert.ok(threadSlice(html, 'ctx_tools_live').includes('thread-tool-line'))
    assert.ok(threadSlice(html, 'ctx_tools_live').includes('Terminal · npm test'))
    assert.equal(threadSlice(html, 'ctx_tools_live').includes('thread-tool-log:ctx_tools_live'), false)
    assert.equal((html.match(/data-toggle-tool-log="/g) ?? []).length, 3)
    assert.equal(html.includes('data-toggle-tool-log="ctx_closed"'), false)
    assert.equal(html.includes('data-toggle-tool-log="session:bot-active:chat-handoff"'), false)
    const idleCard = botSlice(html, 'bot-idle')
    assert.ok(idleCard.includes('Bot Ocioso'))
    assert.equal(idleCard.includes('data-toggle-tool-log'), false)
    assert.equal(idleCard.includes('thread-tool-log'), false)
    assert.equal(html.includes('0 ações'), false)

    // Expande o mini-log do worker ativo: 5 campos factuais e status vivo/ok/erro.
    clickRoot({ toggleToolLog: 'ctx_tools_live' })
    html = root.innerHTML
    let activeThread = threadSlice(html, 'ctx_tools_live')
    assert.ok(activeThread.includes('data-toggle-tool-log="ctx_tools_live" aria-expanded="true"'))
    assert.ok(activeThread.includes('▾ Tools'))
    assert.ok(activeThread.includes('data-dom-key="thread-tool-log:ctx_tools_live"'))
    assert.ok(activeThread.includes('Terminal · npm test'))
    const timeLive = activeThread.indexOf('10:32:05 BRT')
    const timeOk = activeThread.indexOf('10:32:01 BRT')
    const timeError = activeThread.indexOf('10:31:58 BRT')
    assert.ok(timeLive > 0 && timeOk > timeLive && timeError > timeOk)
    assert.ok(activeThread.includes('>bash<'))
    assert.ok(activeThread.includes('title="npm test -- --runInBand --long-argument-here --extra"'))
    assert.ok(activeThread.includes('tool-log-target'))
    assert.ok(activeThread.includes('…'))
    assert.ok(activeThread.includes('>read<'))
    assert.ok(activeThread.includes('title="src/panel-frame.ts"'))
    assert.ok(activeThread.includes('>grep<'))
    assert.ok(activeThread.includes('title="src/missing-file.ts"'))
    assert.ok(activeThread.includes('tool-log-status is-live">vivo</span>'))
    assert.ok(activeThread.includes('tool-log-status is-ok">ok</span>'))
    assert.ok(activeThread.includes('tool-log-status is-error">erro</span>'))

    const refreshSnapshot = onda2Snapshot(33)
    refreshSnapshot.items[0].title = 'Item com vínculo para o Drawer (atualizado)'
    refreshSnapshot.activityFeed = feedEvents(Date.now())
    refreshSnapshot.bots[0].activeWorkers[0].toolLog?.entries.unshift({
      timestampMs: Date.now(),
      timeBrt: '10:33:00',
      tool: 'write',
      target: 'src/panel-frame.ts',
      status: 'live'
    })
    emitSnapshot(refreshSnapshot)
    html = root.innerHTML
    activeThread = threadSlice(html, 'ctx_tools_live')
    assert.ok(activeThread.includes('data-toggle-tool-log="ctx_tools_live" aria-expanded="true"'))
    assert.ok(activeThread.includes('data-dom-key="thread-tool-log:ctx_tools_live"'))
    assert.ok(activeThread.includes('10:33:00 BRT'))
    assert.ok(activeThread.includes('>write<'))

    clickRoot({ toggleToolLog: 'ctx_tools_live' })
    html = root.innerHTML
    activeThread = threadSlice(html, 'ctx_tools_live')
    assert.ok(activeThread.includes('data-toggle-tool-log="ctx_tools_live" aria-expanded="false"'))
    assert.equal(activeThread.includes('data-dom-key="thread-tool-log:ctx_tools_live"'), false)
    assert.ok(activeThread.includes('Terminal · npm test'))

    // 7) telemetryAvailable === false: aviso explícito, nunca "0 ações"; live pode aparecer.
    clickRoot({ toggleToolLog: 'ctx_no_telemetry' })
    html = root.innerHTML
    const noTelemetryThread = threadSlice(html, 'ctx_no_telemetry')
    assert.ok(noTelemetryThread.includes('data-toggle-tool-log="ctx_no_telemetry" aria-expanded="true"'))
    assert.ok(noTelemetryThread.includes('Sem telemetria local de histórico de tools'))
    assert.ok(noTelemetryThread.includes('10:31:50 BRT'))
    assert.ok(noTelemetryThread.includes('tool-log-status is-live">vivo</span>'))
    assert.equal(noTelemetryThread.includes('0 ações'), false)
    assert.equal(html.includes('0 ações'), false)

    // 8) telemetria disponível sem entradas: mensagem factual discreta.
    clickRoot({ toggleToolLog: 'ctx_empty_log' })
    html = root.innerHTML
    const emptyLogThread = threadSlice(html, 'ctx_empty_log')
    assert.ok(emptyLogThread.includes('data-toggle-tool-log="ctx_empty_log" aria-expanded="true"'))
    assert.ok(emptyLogThread.includes('Nenhuma tool registrada neste despacho ainda'))

    // 9) Sem julgamento de stall/"travado" nem % de progresso no feed/mini-log.
    for (const threadKey of ['ctx_tools_live', 'ctx_no_telemetry', 'ctx_empty_log']) {
      const slice = threadSlice(html, threadKey)
      assert.equal(/travad|stall/i.test(slice), false)
    }
    const noTelemetryPanel = noTelemetryThread.slice(
      noTelemetryThread.indexOf('thread-tool-log:ctx_no_telemetry')
    )
    const emptyPanel = emptyLogThread.slice(emptyLogThread.indexOf('thread-tool-log:ctx_empty_log'))
    assert.equal(noTelemetryPanel.includes('%'), false)
    assert.equal(emptyPanel.includes('%'), false)
    const feedSlice = html.slice(html.indexOf('data-dom-key="activity-feed"'))
    assert.equal(/travad|stall/i.test(feedSlice), false)

    // 10) Worker stopped/failed/errored: badge âmbar/vermelho (nunca verde Implementando) e sem in_progress cru.
    const statusSnap = onda2Snapshot(41)
    statusSnap.bots[0].activeWorkers = [
      makeWorker({
        dispatchId: 'ctx_stopped',
        kind: 'worker',
        state: 'waiting',
        rawState: 'stopped',
        attentionKind: 'ok',
        itemNumber: 70
      }),
      makeWorker({
        dispatchId: 'ctx_failed',
        kind: 'worker',
        state: 'failed',
        rawState: 'failed',
        attentionKind: 'error',
        failureSummary: 'processo terminou em in_progress',
        itemNumber: 70
      }),
      makeWorker({
        dispatchId: 'ctx_errored',
        kind: 'worker',
        state: 'waiting',
        rawState: 'errored',
        attentionKind: 'error',
        itemNumber: 70
      }),
      makeWorker({
        dispatchId: 'ctx_raw_progress',
        kind: 'worker',
        state: 'in_progress' as WorkerExecution['state'],
        itemNumber: 70
      })
    ]
    emitSnapshot(statusSnap)
    html = root.innerHTML
    const stoppedThread = threadSlice(html, 'ctx_stopped')
    assert.ok(stoppedThread.includes('thread-review-status st-wait'))
    assert.ok(stoppedThread.includes('⏸ Interrompido'))
    assert.equal(stoppedThread.includes('⚙ Implementando'), false)
    const failedThread = threadSlice(html, 'ctx_failed')
    assert.ok(failedThread.includes('thread-review-status st-error'))
    assert.ok(failedThread.includes('⚠ Erro'))
    assert.equal(failedThread.includes('⚙ Implementando'), false)
    assert.equal(failedThread.includes('in_progress'), false)
    assert.ok(failedThread.includes('processo terminou em Executando'))
    const erroredThread = threadSlice(html, 'ctx_errored')
    assert.ok(erroredThread.includes('thread-review-status st-error'))
    assert.ok(erroredThread.includes('⚠ Erro'))
    assert.equal(erroredThread.includes('⚙ Implementando'), false)
    const progressThread = threadSlice(html, 'ctx_raw_progress')
    assert.ok(progressThread.includes('● rodando'))
    assert.equal(progressThread.includes('Executando'), false)
    assert.equal(progressThread.includes('>in_progress<'), false)
    assert.equal(html.includes('>in_progress<'), false)
  } finally {
    for (const key of bindings) {
      const value = previous.get(key)
      if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
      else (globalThis as Record<string, unknown>)[key] = value
    }
  }
})
