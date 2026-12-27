import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DRAWER_MID_WIDTH,
  NARROW_WIDTH,
  NOW_ISO,
  NOW_MS,
  SNAPSHOT_BYTE_LIMIT,
  WIDE_WIDTH,
  loadScenarios
} from '../scripts/ui-audit-fixtures.mjs'
import {
  MOSAIC_WIDTH,
  buildMosaicHtml,
  planMosaicRows
} from '../scripts/ui-audit-mosaic.mjs'
import {
  BATTERY_IDS,
  BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS,
  BOT_CARD_VISIBILITY_GEOMETRY_VIEWPORTS,
  CLEAN_TREE_GEOMETRY_SELECTORS,
  GANTT_NARROW_BAR_PCT,
  GANTT_INSPECTOR_GEOMETRY_VIEWPORTS,
  HOST_FILTER_GEOMETRY_VIEWPORTS,
  HOST_FILTER_TOOLBAR_SELECTORS,
  INSIGHTS_TIME_SUM_TOLERANCE_PCT,
  PARTICIPANT_ARROW_GEOMETRY_MIN_COUNT,
  PRODUCTION_PT_LEAK_TERMS,
  PRODUCTION_WARNING_CODES,
  S5_COMPACT_BYTE_LIMIT,
  SECONDARY_PT_TERMS,
  STATIC_CONTROL_SELECTORS,
  TOPBAR_GEOMETRY_SELECTORS,
  TOPBAR_GEOMETRY_VIEWPORTS,
  TOPBAR_SINGLE_LINE_MIN_VIEWPORT,
  countOccurrences,
  evaluateAntiDuplication,
  evaluateBotCardVisibilityGeometry,
  evaluateClickContract,
  evaluateCssGeometry,
  evaluateHostFilterGeometry,
  evaluateI18nPayload,
  evaluateTopBarGeometry,
  evaluateSnapshotCompact,
  findTermMatches,
  formatBrtDateTime,
  getClickProbes,
  getRoundDetailProbes,
  normalizeNoteText,
  notesEquivalent,
  utf8ByteLength
} from '../scripts/ui-audit-checks.mjs'
import { extractWireSnapshotAndColdStores } from './data/graph-builder'
import { rehydrateCompactSnapshot } from './data/snapshot-codec'
import { parseDoneMeans } from './data/drawer-text'
import { buildSampledBaseDeltaBars } from './data/usage-rounds'
import { botChartHtml } from './panel/charts'
import { isSnapshotPayload } from './panel/shared'

function dropdowns(entries) {
  const result = {}
  for (const [key, value] of Object.entries(entries)) {
    result[key] = { body: value.body, toggleAria: value.toggleAria, pillAria: value.pillAria }
  }
  return { dropdowns: result }
}

function geometryInput(overrides = {}) {
  return {
    clickableCursors: [
      { viewport: '420px', selector: '.bot-home-name', label: 'button.bot-home-name', cursor: 'pointer' }
    ],
    dashedBorders: [
      {
        viewport: '420px',
        selector: '.bot-card',
        label: 'div.bot-card',
        sides: { top: 'solid', right: 'solid', bottom: 'solid', left: 'solid' }
      }
    ],
    overflow: [{ viewport: '420px', clientWidth: 420, scrollWidth: 420 }],
    siblingGroups: [
      {
        viewport: '420px',
        group: 'bot-head:b1',
        items: [
          { label: 'a', position: 'static', rect: { left: 0, top: 0, right: 100, bottom: 40 } },
          { label: 'b', position: 'static', rect: { left: 100, top: 0, right: 200, bottom: 40 } }
        ]
      }
    ],
    ...overrides
  }
}

test('anti-duplication: Home limpa/Clean Home em card falha (rótulo deve ser ausente)', () => {
  const pt = evaluateAntiDuplication({
    cards: [{ botId: 'bot-a', text: 'Home limpa · Home limpa', activeChatIds: [], secondaryChatIds: [] }],
    dropdowns: []
  })
  assert.equal(pt.ok, false)
  assert.equal(pt.results.find((result) => result.id === 'clean-home-absent').ok, false)

  const en = evaluateAntiDuplication({
    cards: [{ botId: 'bot-b', text: 'Clean Home · Clean Home', activeChatIds: [], secondaryChatIds: [] }],
    dropdowns: []
  })
  assert.equal(en.ok, false)
  assert.equal(countOccurrences('Clean Home Clean Home', 'Clean Home'), 2)
})

test('anti-duplication: .bot-clean-home, tooltip pós-/clear e card ocioso com canais vivos falham', () => {
  const legacyClass = evaluateAntiDuplication({
    cards: [{ botId: 'bot-clean-class', text: 'ctx 0 / 1M', cleanHomeClassCount: 1 }],
    dropdowns: []
  })
  assert.equal(legacyClass.ok, false)
  assert.equal(legacyClass.results.find((result) => result.id === 'clean-home-absent').ok, false)

  const legacyTooltip = evaluateAntiDuplication({
    cards: [{ botId: 'bot-tooltip', text: 'ctx 0 / 1M', cleanHomeTooltipCount: 1, legacyClearHintCount: 1 }],
    dropdowns: []
  })
  assert.equal(legacyTooltip.ok, false)
  assert.equal(legacyTooltip.results.find((result) => result.id === 'clean-home-absent').ok, false)

  const idleWorkerLines = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-idle-worker',
        text: 'Home · há 30m (inativa)',
        activityTone: 'idle',
        workerLines: 1,
        delegationSlots: 0
      }
    ],
    dropdowns: []
  })
  assert.equal(idleWorkerLines.ok, false)
  assert.equal(idleWorkerLines.results.find((result) => result.id === 'idle-card-no-live-channels').ok, false)

  const idleEmptyDelegation = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-idle-delegation',
        text: 'Home · há 30m (inativa)',
        activityTone: 'idle',
        workerLines: 0,
        delegationSlots: 1,
        hasDelegationPill: false
      }
    ],
    dropdowns: []
  })
  assert.equal(idleEmptyDelegation.ok, false)
  assert.equal(idleEmptyDelegation.results.find((result) => result.id === 'idle-card-no-live-channels').ok, false)

  const idleDelegationSender = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-idle-sender',
        text: '↗ Alvo · ⚡ 1w ▾',
        activityTone: 'idle',
        workerLines: 0,
        delegationSlots: 1,
        hasDelegationPill: true
      }
    ],
    dropdowns: []
  })
  assert.equal(idleDelegationSender.ok, true)

  const idleClean = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-idle-clean',
        text: 'Home · há 30m (inativa) Home · ctx 0 / 1M',
        activityTone: 'idle',
        workerLines: 0,
        delegationSlots: 0
      }
    ],
    dropdowns: []
  })
  assert.equal(idleClean.ok, true)
  assert.ok(idleClean.results.every((result) => result.ok))
})

test('anti-duplication: chat paralelo duplicado em .threads e .bot-secondary-chat-row falha', () => {
  const result = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-b',
        text: 'ctx 0 / 1M',
        activeChatIds: ['chat-paralelo-1'],
        secondaryChatIds: ['chat-paralelo-1']
      }
    ],
    dropdowns: []
  })
  assert.equal(result.ok, false)
  assert.equal(result.results.find((item) => item.id === 'parallel-chat-not-duplicated').ok, false)
  assert.deepEqual(result.issues[0].chatIds, ['chat-paralelo-1'])
})

test('anti-duplication: Última mensagem e Progresso equivalentes/prefixo no mesmo dropdown falham', () => {
  const message = 'Implementando o servidor local do harness de UI Audit com fixtures determinísticas'
  const progress = 'Implementando o servidor local do harness de UI Audit'
  const result = evaluateAntiDuplication({
    cards: [],
    dropdowns: [{ dispatchId: 'ctx_w2', open: true, messageText: message, progressText: progress }]
  })
  assert.equal(result.ok, false)
  assert.equal(result.results.find((item) => item.id === 'worker-notes-deduplicated').ok, false)
  assert.ok(notesEquivalent('Texto  com   reticências...', 'texto com reticências …'))
  assert.ok(normalizeNoteText('Algo ... feito').includes('algo feito'))
  assert.equal(notesEquivalent('Mensagem distinta', 'Outro progresso'), false)

  const ignoredClosed = evaluateAntiDuplication({
    cards: [],
    dropdowns: [{ dispatchId: 'ctx_w2', open: false, messageText: message, progressText: progress }]
  })
  assert.equal(ignoredClosed.ok, true)
})

test('anti-duplication: caso positivo limpo retorna PASS', () => {
  const result = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-ok',
        text: 'ctx 0 / 1M',
        activeChatIds: ['chat-running'],
        secondaryChatIds: ['chat-ended']
      }
    ],
    dropdowns: [{ dispatchId: 'ctx_ok', open: true, messageText: 'Mensagem real', progressText: null }]
  })
  assert.equal(result.ok, true)
  assert.ok(result.results.every((item) => item.ok))
})

test('anti-duplication: worker ativo em .thread e .bot-worker-sub-line ao mesmo tempo falha', () => {
  const result = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-dup-worker',
        text: '⚡ 1 worker ativo',
        activityTone: 'worker',
        activityPillCount: 1,
        workerThreadDispatchIds: ['ctx_dup'],
        workerSubLineDispatchIds: ['ctx_dup']
      }
    ],
    dropdowns: []
  })
  assert.equal(result.ok, false)
  assert.equal(result.results.find((item) => item.id === 'worker-not-duplicated').ok, false)
  assert.ok(result.issues.some((issue) => issue.rule === 'worker-not-duplicated'))
})

test('Item 179 anti-duplication: Tarefas do chat-pai duplicadas abaixo dos workers ou fora da barra-pai falham', () => {
  const duplicated = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-parent-dup',
        text: 'Tarefas 1/3',
        parentTasksDuplicates: ['session:bot-parent-dup:chat-1']
      }
    ],
    dropdowns: []
  })
  assert.equal(duplicated.ok, false)
  assert.equal(duplicated.results.find((item) => item.id === 'parent-tasks-not-duplicated').ok, false)
  assert.ok(duplicated.issues.some((issue) => issue.rule === 'parent-tasks-not-duplicated'))

  const clean = evaluateAntiDuplication({
    cards: [{ botId: 'bot-parent-ok', text: 'Tarefas 1/3', parentTasksDuplicates: [] }],
    dropdowns: []
  })
  assert.equal(clean.ok, true)
  assert.equal(clean.results.find((item) => item.id === 'parent-tasks-not-duplicated').ok, true)
})

test('anti-duplication: tom azul do chat filho ativo e verde saudável do worker ativo são obrigatórios', () => {
  const wrongChat = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-chat-wrong',
        text: '● Novo chat ativo',
        activityTone: 'chat',
        activityPillCount: 1,
        sessionThreads: [
          {
            threadKey: 'session:bot-chat-wrong:chat-1',
            threadClass: 'thread st-work session',
            stateClass: 'pill thread-state st-work',
            stateText: '● Executando · 2m'
          }
        ]
      }
    ],
    dropdowns: []
  })
  assert.equal(wrongChat.ok, false)
  assert.equal(wrongChat.results.find((item) => item.id === 'active-thread-tone').ok, false)
  assert.ok(wrongChat.issues.some((issue) => issue.rule === 'active-chat-thread-tone'))

  const rightChat = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-chat-ok',
        text: '● Novo chat ativo',
        activityTone: 'chat',
        activityPillCount: 1,
        sessionThreads: [
          {
            threadKey: 'session:bot-chat-ok:chat-1',
            threadClass: 'thread st-chat-active session is-chat-active',
            stateClass: 'bot-secondary-chat-state bot-secondary-chat-time is-chat-active',
            stateText: '· agora'
          }
        ]
      }
    ],
    dropdowns: []
  })
  assert.equal(rightChat.ok, true)

  const wrongWorker = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-worker-wrong',
        text: '⚡ 1 worker ativo',
        activityTone: 'worker',
        activityPillCount: 1,
        workerThreads: [
          {
            dispatchId: 'ctx_wrong',
            threadClass: 'thread st-work',
            stateClass: 'pill thread-state st-work',
            stateText: '● Executando · 1m',
            tagText: ''
          }
        ]
      }
    ],
    dropdowns: []
  })
  assert.equal(wrongWorker.ok, false)
  assert.ok(wrongWorker.issues.some((issue) => issue.rule === 'active-worker-thread-tone'))

  const rightWorker = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-worker-ok',
        text: '⚡ 1 worker ativo',
        activityTone: 'worker',
        activityPillCount: 1,
        workerThreads: [
          {
            dispatchId: 'ctx_ok',
            threadClass: 'thread st-worker-active is-worker-active',
            stateClass: 'pill thread-state st-worker-active',
            stateText: '● rodando · 1m',
            tagText: '⚡ WORKER'
          }
        ]
      }
    ],
    dropdowns: []
  })
  assert.equal(rightWorker.ok, true)
})

test('anti-duplication: botScopePill/ativo agora duplicado no cabeçalho ativo ou contraditório no ocioso falha', () => {
  const duplicatedHeader = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-header-dup',
        text: '⚡ 1 worker ativo ativo agora 1 worker ativo',
        activityTone: 'worker',
        activityPillCount: 1,
        activityHeadText: '⚡ 1 worker ativo ativo agora',
        scopePillCount: 1
      }
    ],
    dropdowns: []
  })
  assert.equal(duplicatedHeader.ok, false)
  assert.equal(duplicatedHeader.results.find((item) => item.id === 'header-scope-not-duplicated').ok, false)
  assert.ok(duplicatedHeader.issues.some((issue) => issue.rule === 'header-scope-not-duplicated'))

  const idleContradiction = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-idle-wrong',
        text: 'Home · há 19h (inativa) 1 worker ativo',
        activityTone: 'idle',
        activityPillCount: 0,
        scopePillCount: 0
      }
    ],
    dropdowns: []
  })
  assert.equal(idleContradiction.ok, false)
  assert.ok(idleContradiction.issues.some((issue) => issue.rule === 'header-scope-not-duplicated'))

  const clean = evaluateAntiDuplication({
    cards: [
      {
        botId: 'bot-header-ok',
        text: 'Home · há 19h (inativa)',
        activityTone: 'idle',
        activityPillCount: 0,
        activityHeadText: 'Home · há 19h (inativa)',
        scopePillCount: 0
      }
    ],
    dropdowns: []
  })
  assert.equal(clean.ok, true)
})

test('anti-duplication: Item 178 Drawer sem preview duplicado, sem parcial falso, tokens espaçados, grafo real e Base + Δ sem lavanda', () => {
  const cleanDrawer = {
    open: true,
    doneExpanded: true,
    doneText: 'Pronto quando (3 critérios) 1 Critério A 2 Critério B 3 Critério C',
    previewCount: 0,
    nextBannerPresent: true,
    nextBannerInsideDone: false,
    runningStatus: true,
    liveTelemetryCount: 2,
    partialTelemetryCount: 0,
    metaHasPartialUsage: false,
    inspectorTokens: [{ text: '↑ 45,2k · ↻ 109,0k · ↓ 2,9k · 3 rodadas', segments: ['↑ 45,2k', '↻ 109,0k', '↓ 2,9k', '3 rodadas'] }],
    graphNodes: [{ id: 'validator:sess-v1', kind: 'validator' }],
    graphEdges: [{ id: 'worker:w1->validator:sess-v1', kind: 'validation' }]
  }
  const clean = evaluateAntiDuplication({
    cards: [],
    dropdowns: [],
    drawer: cleanDrawer,
    baseDelta: [
      { selector: '.bot-seg-base', backgroundColor: 'rgb(120, 120, 120)' },
      { selector: '.bot-seg-delta', backgroundColor: 'rgb(34, 197, 94)' }
    ]
  })
  assert.equal(clean.ok, true)
  for (const id of [
    'drawer-done-no-duplicate',
    'drawer-running-no-false-partial',
    'inspector-token-spacing',
    'base-delta-no-lavender',
    'exec-graph-real-chain'
  ]) {
    assert.ok(clean.results.some((result) => result.id === id && result.ok), `regra ausente: ${id}`)
  }

  const previewDuplicate = evaluateAntiDuplication({
    drawer: { ...cleanDrawer, previewCount: 1 },
    baseDelta: []
  })
  assert.equal(previewDuplicate.ok, false)
  assert.equal(previewDuplicate.results.find((result) => result.id === 'drawer-done-no-duplicate').ok, false)

  const nextInsideDone = evaluateAntiDuplication({
    drawer: { ...cleanDrawer, doneText: 'Pronto quando Próximo passo rodar estágio' },
    baseDelta: []
  })
  assert.equal(nextInsideDone.ok, false)

  const falsePartial = evaluateAntiDuplication({
    drawer: { ...cleanDrawer, partialTelemetryCount: 1, metaHasPartialUsage: true },
    baseDelta: []
  })
  assert.equal(falsePartial.ok, false)
  assert.ok(falsePartial.issues.some((issue) => issue.rule === 'drawer-running-no-false-partial'))

  const gluedTokens = evaluateAntiDuplication({
    drawer: {
      ...cleanDrawer,
      inspectorTokens: [{ text: '↻109,0k ↓2,9k', segments: ['↻109,0k', '↓2,9k'] }]
    },
    baseDelta: []
  })
  assert.equal(gluedTokens.ok, false)
  assert.ok(gluedTokens.issues.some((issue) => issue.rule === 'inspector-token-spacing'))

  const lavender = evaluateAntiDuplication({
    drawer: cleanDrawer,
    baseDelta: [{ selector: '.rr-bar', backgroundColor: 'rgb(179, 155, 250)' }]
  })
  assert.equal(lavender.ok, false)
  assert.ok(lavender.issues.some((issue) => issue.rule === 'base-delta-no-lavender'))

  const orphanValidator = evaluateAntiDuplication({
    drawer: { ...cleanDrawer, graphEdges: [{ id: 'worker:w1->worker:w2', kind: 'delegation' }] },
    baseDelta: []
  })
  assert.equal(orphanValidator.ok, false)
  assert.ok(orphanValidator.issues.some((issue) => issue.rule === 'exec-graph-real-chain'))
})

test('i18n-payload: vazamento PT bloqueado em cenário en falha (Home limpa, Abrir chat, rodadas etc.)', () => {
  const leaks = ['Home limpa aqui', 'Use Abrir chat ↗', 'Home · 14 rodadas', 'Último chat · 3 rodadas', '● Executando']
  for (const visibleText of leaks) {
    const result = evaluateI18nPayload({
      lang: 'en',
      visibleText: `Clean Home · ${visibleText}`,
      snapshotBytes: 10_000
    })
    assert.equal(result.ok, false, `"${visibleText}" deveria falhar`)
    assert.equal(result.results.find((item) => item.id === 'i18n-no-pt-leak').ok, false)
  }

  const caseInsensitive = evaluateI18nPayload({
    lang: 'en',
    visibleText: 'clean home but HOME LIMPA leaked',
    snapshotBytes: 10_000
  })
  assert.equal(caseInsensitive.ok, false)

  const bounded = evaluateI18nPayload({
    lang: 'en',
    visibleText: 'rodadasx Abrirachats Executandox',
    snapshotBytes: 10_000
  })
  assert.equal(bounded.ok, true)
  assert.equal(findTermMatches('rodadasx', 'rodadas'), 0)
  assert.equal(findTermMatches('x rodadas!', 'rodadas'), 1)
  assert.equal(PRODUCTION_PT_LEAK_TERMS.length, 5)
})

test('i18n-payload: strings PT secundárias gera somente warnings, sem derrubar a bateria', () => {
  const result = evaluateI18nPayload({
    lang: 'en',
    visibleText: 'Home · cache (reaproveitado) · ativo agora · 1 worker ativo · 1 chat paralelo',
    snapshotBytes: 10_000
  })
  assert.equal(result.ok, true)
  assert.equal(result.results.find((item) => item.id === 'i18n-no-pt-leak').ok, true)
  assert.equal(result.results.find((item) => item.id === 'i18n-secondary-pt-diagnostic').ok, true)
  assert.equal(result.warnings.length, 4)
  assert.ok(result.warnings.every((warning) => warning.code === 'i18n-secondary-pt'))
  assert.equal(SECONDARY_PT_TERMS.length, 6)
})

test('i18n-payload: orçamento de payload falha em >= 256 KiB e passa abaixo', () => {
  const atLimit = evaluateI18nPayload({
    lang: 'pt-BR',
    visibleText: 'Home limpa',
    snapshotBytes: SNAPSHOT_BYTE_LIMIT
  })
  assert.equal(atLimit.ok, false)
  assert.equal(atLimit.results.find((item) => item.id === 'payload-budget').ok, false)

  const aboveLimit = evaluateI18nPayload({
    lang: 'pt-BR',
    visibleText: 'Home limpa',
    snapshotBytes: SNAPSHOT_BYTE_LIMIT + 1
  })
  assert.equal(aboveLimit.ok, false)

  const belowLimit = evaluateI18nPayload({
    lang: 'pt-BR',
    visibleText: 'Home limpa',
    snapshotBytes: SNAPSHOT_BYTE_LIMIT - 1
  })
  assert.equal(belowLimit.ok, true)
  assert.equal(belowLimit.results.find((item) => item.id === 'payload-budget').ok, true)
})

test('i18n-payload e utilidades: caso positivo limpo retorna PASS e datas saem em BRT', () => {
  const result = evaluateI18nPayload({
    lang: 'en',
    visibleText: 'Home · 14 rounds · Working · Open chat ↗ · 10m ago',
    snapshotBytes: 10_895
  })
  assert.equal(result.ok, true)
  assert.equal(result.warnings.length, 0)
  assert.ok(result.results.every((item) => item.ok))
  assert.equal(formatBrtDateTime(NOW_MS), '23/12/2026 15:00:00 BRT')
  assert.equal(utf8ByteLength('ção'), 5)
})

test('css-geometry: cursor text/default em clicável falha e exige pointer', () => {
  for (const cursor of ['text', 'default', 'auto']) {
    const result = evaluateCssGeometry(
      geometryInput({
        clickableCursors: [{ viewport: '420px', selector: '.thread-title-link', label: 'button', cursor }]
      })
    )
    assert.equal(result.ok, false, `cursor ${cursor} deveria falhar`)
    assert.equal(result.results.find((item) => item.id === 'clickable-cursor').ok, false)
  }
})

test('css-geometry: qualquer lado dashed em card/chat falha', () => {
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const sides = { top: 'solid', right: 'solid', bottom: 'solid', left: 'solid', [side]: 'dashed' }
    const result = evaluateCssGeometry(
      geometryInput({
        dashedBorders: [{ viewport: '420px', selector: '.bot-card', label: 'div.bot-card', sides }]
      })
    )
    assert.equal(result.ok, false, `dashed em ${side} deveria falhar`)
    assert.equal(result.results.find((item) => item.id === 'no-dashed-borders').ok, false)
  }
})

test('css-geometry: overflow horizontal > clientWidth + 2 falha em 420px e 920px', () => {
  const fine = evaluateCssGeometry(
    geometryInput({ overflow: [{ viewport: '420px', clientWidth: 420, scrollWidth: 422 }] })
  )
  assert.equal(fine.ok, true)

  const overflow420 = evaluateCssGeometry(
    geometryInput({ overflow: [{ viewport: '420px', clientWidth: 420, scrollWidth: 423 }] })
  )
  assert.equal(overflow420.ok, false)
  assert.equal(overflow420.results.find((item) => item.id === 'no-horizontal-overflow').ok, false)

  const overflow920 = evaluateCssGeometry(
    geometryInput({
      overflow: [
        { viewport: '920px', clientWidth: 900, scrollWidth: 903 },
        { viewport: '420px', clientWidth: 420, scrollWidth: 420 }
      ]
    })
  )
  assert.equal(overflow920.ok, false)
  assert.ok(overflow920.issues.some((issue) => issue.message.includes('[920px]')))
})

test('css-geometry: colisão geométrica > 1px entre irmãos falha e absolute é ignorado', () => {
  const colliding = evaluateCssGeometry(
    geometryInput({
      siblingGroups: [
        {
          viewport: '920px',
          group: 'thread-head:b1:t1',
          items: [
            { label: 'a', position: 'static', rect: { left: 0, top: 0, right: 100, bottom: 40 } },
            { label: 'b', position: 'static', rect: { left: 90, top: 10, right: 180, bottom: 50 } }
          ]
        }
      ]
    })
  )
  assert.equal(colliding.ok, false)
  assert.equal(colliding.results.find((item) => item.id === 'no-sibling-collision').ok, false)

  const almostTouching = evaluateCssGeometry(
    geometryInput({
      siblingGroups: [
        {
          viewport: '420px',
          group: 'bot-head:b1',
          items: [
            { label: 'a', position: 'static', rect: { left: 0, top: 0, right: 100, bottom: 40 } },
            { label: 'b', position: 'static', rect: { left: 99, top: 0, right: 200, bottom: 40 } }
          ]
        }
      ]
    })
  )
  assert.equal(almostTouching.ok, true)

  const decorativeAbsolute = evaluateCssGeometry(
    geometryInput({
      siblingGroups: [
        {
          viewport: '420px',
          group: 'bot-head:b1',
          items: [
            { label: 'a', position: 'static', rect: { left: 0, top: 0, right: 100, bottom: 40 } },
            { label: 'dot', position: 'absolute', rect: { left: 50, top: 5, right: 70, bottom: 25 } }
          ]
        }
      ]
    })
  )
  assert.equal(decorativeAbsolute.ok, true)
})

test('css-geometry: status e item de .pipe-row sem sobreposição em 420/560/920 e falha quando badge invade ITEM', () => {
  const clean = evaluateCssGeometry(
    geometryInput({
      pipeRows: [
        {
          viewport: '420px',
          rowKey: 'local:bot-a:302',
          badge: { left: 7, top: 5, right: 114, bottom: 21 },
          item: { left: 135, top: 5, right: 260, bottom: 21 }
        },
        {
          viewport: '920px',
          rowKey: 'local:bot-b:402',
          badge: { left: 7, top: 5, right: 114, bottom: 21 },
          item: { left: 135, top: 5, right: 300, bottom: 21 }
        }
      ]
    })
  )
  assert.equal(clean.ok, true)
  assert.equal(clean.results.find((item) => item.id === 'pipe-row-status-item-no-overlap').ok, true)

  for (const viewport of ['420px', '560px', '920px']) {
    const colliding = evaluateCssGeometry(
      geometryInput({
        pipeRows: [
          {
            viewport,
            rowKey: 'local:bot-a:302',
            badge: { left: 7, top: 5, right: 128, bottom: 21 },
            item: { left: 89, top: 5, right: 240, bottom: 21 }
          }
        ]
      })
    )
    assert.equal(colliding.ok, false, `colisão em ${viewport} deveria falhar`)
    assert.equal(colliding.results.find((item) => item.id === 'pipe-row-status-item-no-overlap').ok, false)
    assert.ok(colliding.issues.some((issue) => issue.rule === 'pipe-row-status-item-overlap'))
  }
})

test('css-geometry: caso positivo limpo retorna PASS', () => {
  const result = evaluateCssGeometry(geometryInput())
  assert.equal(result.ok, true)
  assert.equal(result.results.length, 13)
  assert.ok(result.results.every((item) => item.ok))
})

test('css-geometry: ícone do motor e Worker #N estáticos falham se virarem clicáveis', () => {
  assert.deepEqual(STATIC_CONTROL_SELECTORS, ['.worker-icon', '.thread-worker-name'])
  const clean = evaluateCssGeometry(
    geometryInput({
      staticControls: [
        { viewport: '420px', selector: '.worker-icon', label: 'img.worker-icon', tagName: 'IMG', cursor: 'default', interactive: false },
        { viewport: '420px', selector: '.thread-worker-name', label: 'span.thread-worker-name', tagName: 'SPAN', cursor: 'auto', interactive: false }
      ]
    })
  )
  assert.equal(clean.ok, true)
  assert.equal(clean.results.find((item) => item.id === 'static-not-clickable').ok, true)

  for (const entry of [
    { viewport: '420px', selector: '.worker-icon', label: 'button.worker-icon', tagName: 'BUTTON', cursor: 'pointer', interactive: true },
    { viewport: '420px', selector: '.thread-worker-name', label: 'button.thread-worker-name', tagName: 'BUTTON', cursor: 'pointer', interactive: true },
    { viewport: '420px', selector: '.worker-icon', label: 'img.worker-icon', tagName: 'IMG', cursor: 'pointer', interactive: false }
  ]) {
    const result = evaluateCssGeometry(geometryInput({ staticControls: [entry] }))
    assert.equal(result.ok, false)
    assert.equal(result.results.find((item) => item.id === 'static-not-clickable').ok, false)
    assert.ok(result.issues.some((issue) => issue.rule === 'static-not-clickable'))
  }
})
