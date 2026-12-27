import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getPanelStrings, translateUiTextToEnglish } from './data/i18n'
import type { BotNode, TaskFlowItem, TelemetrySnapshot } from './types'
import { pipeline } from './panel/board-views'
import {
  initPanelState,
  loadSavedEsteiraVisibility,
  nextEsteiraVisibilityOnToggle,
  panelState,
  resolveEsteiraOpen,
  saveEsteiraVisibility
} from './panel/state'
import { topBar } from './panel/top-bar'

const ESTEIRA_KEY = 'team-flow-cockpit:esteira-visibility:v1'

function makeBot(overrides: Partial<BotNode> & { id: string; name: string }): BotNode {
  return {
    folder: overrides.id,
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode',
    rawAgent: 'opencode',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' },
    accentHex: '#1f6feb',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local',
    ...overrides
  }
}

function makeItem(overrides: Partial<TaskFlowItem> & { number: number; ownerBotId: string }): TaskFlowItem {
  return {
    title: `Item ${overrides.number}`,
    ownerBotName: 'Bot Alvo',
    currentStage: 'human-gate',
    nextStepLabel: 'Aguardar decisão humana',
    status: 'needs-you',
    progressPct: 50,
    linkedDispatches: [],
    updatedAtMs: 1_800_000_000_000,
    createdAtMs: 1_800_000_000_000,
    ...overrides
  }
}

function makeSnapshot(overrides: Partial<TelemetrySnapshot> = {}): TelemetrySnapshot {
  return {
    generatedAtMs: 1_800_000_000_000,
    revision: 1,
    language: 'pt-BR',
    ownerName: 'Operador',
    bots: [],
    sessionBots: {},
    items: [],
    edges: [],
    summary: { needsYou: 0, inProgress: 0, waiting: 0, activeWorkersLocal: 0, activeWorkersSsh: 0 },
    warnings: [],
    ...overrides
  }
}

function setupDocumentStub(): void {
  const stub = {
    innerHTML: '',
    hidden: true,
    dataset: {},
    addEventListener: () => undefined,
    querySelector: () => null,
    querySelectorAll: () => []
  }
  ;(globalThis as Record<string, unknown>).document = {
    hidden: true,
    getElementById: () => stub,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    querySelector: () => null,
    querySelectorAll: () => []
  }
}

function installStorage(initial: Record<string, string> = {}): Map<string, string> {
  const data = new Map<string, string>(Object.entries(initial))
  ;(globalThis as Record<string, unknown>).localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    }
  }
  return data
}

function removeStorage(): void {
  delete (globalThis as Record<string, unknown>).localStorage
}

test('Item 184 Esteira: helpers puros, persistência segura e regra auto/open/collapsed', () => {
  assert.equal(resolveEsteiraOpen(0, 'auto'), false)
  assert.equal(resolveEsteiraOpen(1, 'auto'), true)
  assert.equal(resolveEsteiraOpen(0, 'open'), true)
  assert.equal(resolveEsteiraOpen(3, 'collapsed'), false)
  assert.equal(nextEsteiraVisibilityOnToggle(0, 'auto'), 'open')
  assert.equal(nextEsteiraVisibilityOnToggle(0, 'open'), 'auto')
  assert.equal(nextEsteiraVisibilityOnToggle(2, 'auto'), 'collapsed')
  assert.equal(nextEsteiraVisibilityOnToggle(2, 'open'), 'collapsed')
  assert.equal(nextEsteiraVisibilityOnToggle(2, 'collapsed'), 'auto')

  setupDocumentStub()
  removeStorage()
  initPanelState()
  assert.equal(panelState.esteiraVisibility, 'auto')
  assert.doesNotThrow(() => saveEsteiraVisibility('collapsed'))
  assert.equal(loadSavedEsteiraVisibility(), 'auto')

  const data = installStorage({ [ESTEIRA_KEY]: 'collapsed' })
  initPanelState()
  assert.equal(panelState.esteiraVisibility, 'collapsed')
  saveEsteiraVisibility('open')
  assert.equal(data.get(ESTEIRA_KEY), 'open')

  installStorage({ [ESTEIRA_KEY]: 'valor-invalido' })
  initPanelState()
  assert.equal(panelState.esteiraVisibility, 'auto')
  removeStorage()
  setupDocumentStub()
  initPanelState()
})

test('Item 184 topbar: gavetas independentes, filtros recolhidos por padrão e indicador de filtro ativo', () => {
  setupDocumentStub()
  removeStorage()
  const bot = makeBot({ id: 'bot-a', name: 'Bot Alvo' })
  const snap = makeSnapshot({
    bots: [bot],
    items: [
      makeItem({ number: 184, ownerBotId: 'bot-a', status: 'needs-you' }),
      makeItem({ number: 185, ownerBotId: 'bot-a', status: 'in-progress', currentStage: 'autor', nextStepLabel: 'Executar' })
    ]
  })
  initPanelState()
  panelState.snapshot = snap

  let html = topBar(snap)
  assert.ok(html.includes('data-toggle-filters="1"'))
  assert.ok(html.includes('aria-expanded="false" aria-controls="tac-filters"'))
  assert.ok(html.includes('data-toggle-esteira="1"'))
  assert.ok(html.includes('aria-expanded="true" aria-controls="tac-esteira"'))
  assert.ok(html.includes('⚙ Filtros'))
  assert.ok(html.includes('📋 Esteira'))
  assert.ok(html.includes('data-esteira-count="2">2</span>'))
  assert.ok(html.includes('title="Recolher esteira · 2 ativos"'))
  assert.ok(html.includes('aria-label="Recolher esteira · 2 ativos"'))
  assert.equal(html.includes('>2 ativos</span>'), false)
  assert.ok(html.includes('has-active'))
  assert.ok(html.includes('data-header-needs="1"'))
  assert.ok(html.includes('data-quick="needs"'))
  assert.ok(html.includes('data-needs-count="1"'))
  assert.equal(html.includes('id="tac-filters"'), false)
  assert.equal(html.includes('data-filters-active="1"'), false)
  assert.equal(html.includes('data-refresh="1"'), false)
  assert.equal(html.includes('↻'), false)

  panelState.engineFilter = 'opencode'
  html = topBar(snap)
  assert.ok(html.includes('has-active-filters'))
  assert.ok(html.includes('data-filters-active="1"'))
  assert.ok(html.includes('data-filters-active-dot="1"'))
  assert.ok(html.includes('title="Filtros ativos — abrir para ajustar"'))

  panelState.filtersDrawerOpen = true
  html = topBar(snap)
  assert.ok(html.includes('id="tac-filters"'))
  assert.ok(html.includes('aria-expanded="true" aria-controls="tac-filters"'))
  assert.equal(html.includes('has-active-filters'), false)
  assert.equal(html.includes('data-filters-active="1"'), false)
  assert.equal(html.includes('data-filters-active-dot="1"'), false)
  assert.equal((html.match(/data-quick="needs"/g) ?? []).length, 2)
})

test('Item 184 topbar: alerta de pendência no header só quando needsCount >= 1 e estilo zero da Esteira', () => {
  setupDocumentStub()
  removeStorage()
  const bot = makeBot({ id: 'bot-a', name: 'Bot Alvo' })
  const empty = makeSnapshot({ bots: [bot], items: [] })
  initPanelState()
  panelState.snapshot = empty

  let html = topBar(empty)
  assert.equal(html.includes('data-header-needs="1"'), false)
  assert.ok(html.includes('top-drawer-btn top-drawer-esteira is-zero'))
  assert.ok(html.includes('data-esteira-count="0">0</span>'))
  assert.ok(html.includes('title="Abrir esteira · 0 ativos"'))
  assert.ok(html.includes('aria-label="Abrir esteira · 0 ativos"'))
  assert.ok(html.includes('top-drawer-cnt is-zero'))
  assert.equal(html.includes('>0 ativos</span>'), false)
  assert.ok(html.includes('aria-expanded="false" aria-controls="tac-esteira"'))

  const withNeeds = makeSnapshot({
    bots: [bot],
    items: [makeItem({ number: 186, ownerBotId: 'bot-a', status: 'needs-you' })]
  })
  panelState.snapshot = withNeeds
  html = topBar(withNeeds)
  assert.ok(html.includes('data-header-needs="1"'))
  assert.ok(html.includes('data-needs-count="1"'))
  assert.ok(html.includes('data-esteira-count="1">1</span>'))
  assert.ok(html.includes('title="Recolher esteira · 1 ativo"'))
  assert.ok(html.includes('top-drawer-btn top-drawer-esteira is-open has-active'))
})

test('Item 184 pipeline: auto oculta com 0 ativos, abre com ativos ou open explícito e identifica #tac-esteira', () => {
  setupDocumentStub()
  removeStorage()
  const bot = makeBot({ id: 'bot-a', name: 'Bot Alvo' })
  const empty = makeSnapshot({ bots: [bot], items: [] })
  const active = makeSnapshot({
    bots: [bot],
    items: [makeItem({ number: 187, ownerBotId: 'bot-a', status: 'in-progress', currentStage: 'autor' })]
  })
  initPanelState()
  panelState.snapshot = empty
  panelState.esteiraVisibility = 'auto'
  assert.equal(pipeline(empty), '')

  panelState.snapshot = active
  const openHtml = pipeline(active)
  assert.ok(openHtml.includes('id="tac-esteira"'))
  assert.ok(openHtml.includes('data-dom-key="pipeline"'))
  assert.ok(openHtml.includes('Ativos (1)'))

  panelState.esteiraVisibility = 'collapsed'
  assert.equal(pipeline(active), '')
  panelState.esteiraVisibility = 'open'
  const manualEmpty = pipeline(empty)
  assert.ok(manualEmpty.includes('id="tac-esteira"'))
  assert.ok(manualEmpty.includes('0 aberto(s) em Ativos'))
})

test('Item 184 i18n e CSS: rótulos EN, contagem de ativos, foco visível e estados das gavetas', () => {
  assert.equal(translateUiTextToEnglish('⚙ Filtros'), '⚙ Filters')
  assert.equal(translateUiTextToEnglish('📋 Esteira'), '📋 Pipeline')
  assert.equal(translateUiTextToEnglish('0 ativos'), '0 active')
  assert.equal(translateUiTextToEnglish('1 ativo'), '1 active')
  assert.equal(translateUiTextToEnglish('4 ativos'), '4 active')
  assert.equal(translateUiTextToEnglish('Filtros ativos — abrir para ajustar'), 'Active filters — open to adjust')
  const en = getPanelStrings('en')
  const pt = getPanelStrings('pt-BR')
  assert.equal(en.filtersDrawerLabel, '⚙ Filters')
  assert.equal(en.esteiraDrawerLabel, '📋 Pipeline')
  assert.equal(pt.filtersDrawerLabel, '⚙ Filtros')
  assert.equal(pt.esteiraDrawerLabel, '📋 Esteira')
  assert.equal(en.esteiraDrawerCount(0), '0 active')
  assert.equal(en.esteiraDrawerCount(1), '1 active')
  assert.equal(pt.esteiraDrawerCount(0), '0 ativos')
  assert.equal(pt.esteiraDrawerCount(1), '1 ativo')
  assert.equal(pt.esteiraDrawerCount(3), '3 ativos')

  const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
  for (const selector of [
    '.pa-top-left',
    '.pa-top-drawers',
    '.top-drawer-btn',
    '.top-drawer-btn.is-open',
    '.top-drawer-btn.has-active-filters',
    '.top-drawer-btn.is-zero',
    '.top-drawer-btn.has-active',
    '.top-drawer-btn:focus-visible',
    '.top-drawer-cnt',
    '.top-drawer-cnt.is-zero',
    '.top-drawer-cnt.has-active',
    '.top-drawer-dot',
    '.top-header-needs-slot',
    '.top-header-needs',
    '.top-header-needs:focus-visible'
  ]) {
    assert.ok(css.includes(selector), `CSS deveria conter ${selector}`)
  }
  assert.equal(css.includes('.pa-refresh'), false)
  assert.match(css, /\.pa-top-wrap \.pa-filterbar\[hidden\]|\[hidden\][^{]*\{[^}]*display:\s*none\s*!important;/s)
})
