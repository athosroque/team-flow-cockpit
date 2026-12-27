import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  combineSeverityClass,
  cpuSeverityClass,
  formatBrasiliaClock,
  formatBrasiliaFooterStamps,
  formatBrasiliaHourMinute,
  formatBrasiliaShortDateTime,
  formatCpuNumber,
  formatCpuPercent,
  formatLoadAverage,
  formatRelativeAgoMinute,
  formatSystemBytes,
  formatSystemPercent,
  hostDisplayOfBot,
  isRedundantWorkspaceBranch,
  memorySeverityClass,
  shortProviderModelLabel,
  titlesEquivalentForUi
} from './data/view-helpers'
import {
  doneHistoryItemToDrawerItem,
  filterDoneHistoryItems
} from './data/done-history'
import {
  buildPrCiContext,
  classifyItemPrCi,
  countPrCiFilters,
  matchesPrCiFilter,
  prChecksUrlFor
} from './data/pr-ci-filters'
import {
  getPanelStrings,
  translatePanelDomToEnglish,
  translateUiTextToEnglish
} from './data/i18n'
import { resolveBotVisualState } from './data/bot-view'
import { BOT_CARD_DRAG_SELECTOR, BOT_DRAG_GRIP_SELECTOR } from './data/bot-drag'
import { agentIconFor } from './data/agent-icons'
import type {
  BotNode,
  DoneHistoryItem,
  PrCiFilter,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerExecution
} from './types'
import { readPanelSource } from './panel-source-helper'
import { readPanelCss } from './panel-css-helper'

const frame = readPanelSource()
const css = readPanelCss()

type FrameMockListener = (event: any) => void

function frameCamelToKebab(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

class FrameMockElement {
  id = ''
  dataset: Record<string, string> = {}
  attributes = new Set<string>()
  parentElement: FrameMockElement | null = null
  textContent = ''
  title = ''
  className = ''
  hidden = false
  disabled = false
  firstElementChild: FrameMockElement | null = null
  style: Record<string, string> = {}
  value = ''
  listeners = new Map<string, FrameMockListener[]>()
  renderCount = 0
  classList = {
    add: () => undefined,
    remove: () => undefined,
    contains: () => false
  }
  private html = ''

  constructor(options: { id?: string; dataset?: Record<string, string>; className?: string } = {}) {
    this.id = options.id ?? ''
    this.dataset = { ...(options.dataset ?? {}) }
    this.className = options.className ?? ''
    for (const key of Object.keys(this.dataset)) {
      this.attributes.add(`data-${frameCamelToKebab(key)}`)
    }
  }

  get innerHTML(): string {
    return this.html
  }

  set innerHTML(value: string) {
    this.html = value
    this.renderCount += 1
  }

  addEventListener(type: string, listener: FrameMockListener): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, listener: FrameMockListener): void {
    const list = this.listeners.get(type)
    if (!list) return
    this.listeners.set(
      type,
      list.filter((candidate) => candidate !== listener)
    )
  }

  dispatch(type: string, event: any): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event)
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name)
  }

  setAttribute(name: string, value: string): void {
    this.attributes.add(name)
    ;(this as unknown as Record<string, unknown>)[name] = value
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name)
  }

  querySelector(): FrameMockElement | null {
    return null
  }

  querySelectorAll(): FrameMockElement[] {
    return []
  }

  closest(selector: string): FrameMockElement | null {
    const parts = selector
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    for (let node: FrameMockElement | null = this; node; node = node.parentElement) {
      if (parts.some((part) => node?.matchesSelector(part))) return node
    }
    return null
  }

  matchesSelector(selector: string): boolean {
    if (selector === '*') return true
    const attributeMatch = /^\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i.exec(selector)
    if (attributeMatch) {
      if (!this.attributes.has(attributeMatch[1])) return false
      if (attributeMatch[2] === undefined) return true
      const property = attributeMatch[1]
        .slice(5)
        .replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
      return String((this as unknown as Record<string, unknown>)[property] ?? '') === attributeMatch[2]
    }
    if (selector.startsWith('#')) return this.id === selector.slice(1)
    if (selector.startsWith('.')) {
      return this.className.split(/\s+/).includes(selector.slice(1))
    }
    return false
  }

  appendChild(): void {
    return undefined
  }

  remove(): void {
    return undefined
  }

  contains(): boolean {
    return false
  }

  focus(): void {
    return undefined
  }

  replaceWith(): void {
    return undefined
  }
}

function createFrameDom(
  initialSnapshot: TelemetrySnapshot,
  request: (name: string, payload?: any) => Promise<unknown>
): {
  root: FrameMockElement
  documentListeners: Map<string, FrameMockListener[]>
  dispose: () => void
} {
  const root = new FrameMockElement()
  const drawer = new FrameMockElement()
  const backdrop = new FrameMockElement()
  const elements = new Map<string, FrameMockElement>([
    ['root', root],
    ['drawer', drawer],
    ['drawer-backdrop', backdrop]
  ])
  const documentListeners = new Map<string, FrameMockListener[]>()
  const windowListeners = new Map<string, FrameMockListener[]>()
  const documentMock = {
    hidden: true,
    activeElement: null,
    body: new FrameMockElement(),
    documentElement: { style: { setProperty: () => undefined } },
    getElementById: (id: string) => elements.get(id) ?? null,
    addEventListener: (type: string, listener: FrameMockListener) => {
      const list = documentListeners.get(type) ?? []
      list.push(listener)
      documentListeners.set(type, list)
    },
    removeEventListener: (type: string, listener: FrameMockListener) => {
      const list = documentListeners.get(type)
      if (!list) return
      documentListeners.set(
        type,
        list.filter((candidate) => candidate !== listener)
      )
    },
    createElement: () => new FrameMockElement(),
    getSelection: () => null,
    execCommand: () => false
  }
  const windowMock = {
    addEventListener: (type: string, listener: FrameMockListener) => {
      const list = windowListeners.get(type) ?? []
      list.push(listener)
      windowListeners.set(type, list)
    },
    removeEventListener: () => undefined
  }
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: (name: string, payload?: any) => {
        if (name === 'snapshot:initial') return Promise.resolve(initialSnapshot)
        return request(name, payload)
      },
      on: () => ({ dispose: () => undefined })
    }
  }
  const bindings = ['document', 'window', 'orca'] as const
  const previous = new Map<string, unknown>()
  for (const key of bindings) previous.set(key, (globalThis as Record<string, unknown>)[key])
  ;(globalThis as Record<string, unknown>).document = documentMock
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  return {
    root,
    documentListeners,
    dispose: () => {
      for (const key of bindings) {
        const value = previous.get(key)
        if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
        else (globalThis as Record<string, unknown>)[key] = value
      }
    }
  }
}

function dispatchFrameDocumentEvent(
  listeners: Map<string, FrameMockListener[]>,
  type: string,
  event: any
): void {
  for (const listener of [...(listeners.get(type) ?? [])]) listener(event)
}

function peekPanelSnapshot(): TelemetrySnapshot {
  const worker: WorkerExecution = {
    dispatchId: 'ctx_demo_a',
    taskId: 'task-demo-a',
    parentBotId: 'bot-demo',
    parentBotName: 'Bot Demo',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · modelo-demo',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: 'ws-demo-a',
    workspaceLabel: 'feat-demo-a',
    state: 'working',
    startedAtMs: Date.UTC(2026, 0, 15, 12, 0, 0)
  }
  const bot: BotNode = {
    id: 'bot-demo',
    folder: 'bot-demo',
    name: 'Bot Demo',
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode',
    modelLabel: 'OpenCode Go · modelo-demo',
    modelStatus: 'standard',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 0,
    activeWorkers: [worker],
    openItemsCount: 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local'
  }
  return {
    generatedAtMs: Date.UTC(2026, 0, 15, 12, 30, 0),
    revision: 1,
    bots: [bot],
    sessionBots: {},
    items: [],
    edges: [],
    summary: { needsYou: 0, inProgress: 0, waiting: 0, activeWorkersLocal: 1, activeWorkersSsh: 0 },
    warnings: []
  }
}

test('Estado vazio (0 bots): renderiza onboarding em 2 passos com Team Lead, servidores pareados opt-in e recarregar', () => {
  const onboardingBlock = frame.slice(
    frame.indexOf('function emptyOnboardingCard'),
    frame.indexOf('async function activatePairedServer')
  )
  assert.ok(frame.includes('snap.bots.length === 0'))
  assert.ok(frame.includes('emptyOnboardingCard(snap)'))
  assert.ok(onboardingBlock.includes('data-empty-onboarding="1"'))
  assert.ok(onboardingBlock.includes('STARTER_TEAM_LEAD_COMMAND'))
  assert.equal((onboardingBlock.match(/class="onboarding-step"/g) ?? []).length, 2)
  assert.ok(onboardingBlock.includes('data-activate-paired='))
  assert.ok(onboardingBlock.includes('data-refresh="1"'))
  assert.ok(frame.includes("orca.plugin.request('settings:activate-paired-server'"))
})

test('Bloco D1: hover do grid é reconciliado com o DOM após render() para não prender botsGridHovered', () => {
  const helpers = frame.slice(frame.indexOf('function orderedBotsForDisplay'), frame.indexOf('function botsSection')) + '\n' + frame.slice(frame.indexOf('function handleBotsGridEnter'), frame.indexOf('function render(): void'))
  assert.ok(helpers.includes("typeof grid.matches === 'function'"))
  assert.ok(helpers.includes("grid.matches(':hover')"))
  const bindBlock = helpers.slice(helpers.indexOf('function bindBotsGridHover'))
  assert.ok(bindBlock.includes('botsGridHovered = false'))
  assert.ok(bindBlock.includes('frozenBotOrderIds = null'))
  assert.ok(bindBlock.includes('render()'))
  const renderBlock = frame.slice(frame.indexOf('function render()'), frame.indexOf('type InspectorIconName'))
  assert.ok(renderBlock.includes('patchContainerHtml('))
  assert.equal(renderBlock.includes('root.innerHTML ='), false)
  assert.ok(renderBlock.indexOf('patchContainerHtml(') < renderBlock.indexOf('bindBotsGridHover()'))
})

test('Bloco D2: Escape fecha popover e Drawer, e renderDrawer limpa selectedItem órfão via closeDrawer', () => {
  const escapeStart = frame.indexOf("document.addEventListener('keydown'")
  const escapeEnd = frame.indexOf("document.addEventListener('click'")
  const escapeBlock = frame.slice(escapeStart, escapeEnd)
  assert.ok(escapeBlock.includes("key !== 'Escape'"))
  assert.ok(escapeBlock.includes('closeSysPopover()'))
  assert.ok(escapeBlock.includes('selectedItem !== null'))
  assert.ok(escapeBlock.includes('closeDrawer()'))
  const renderDrawerBlock = frame.slice(frame.indexOf('function renderDrawer'), frame.indexOf('function closeDrawer'))
  assert.ok(renderDrawerBlock.includes('if (!item)'))
  assert.ok(renderDrawerBlock.includes('closeDrawer()'))
  assert.equal(/if\s*\(!item\)\s*\{\s*drawer\.hidden = true/.test(renderDrawerBlock), false)
  const closeBlock = frame.slice(frame.indexOf('function closeDrawer'), frame.indexOf('let toastEl'))
  assert.ok(closeBlock.includes('selectedItem = null'))
  assert.ok(closeBlock.includes('descriptionExpanded = false'))
  assert.ok(closeBlock.includes('drawer.hidden = true'))
})

test('Bloco D3: Enter em botão nativo data-open-item não duplica a abertura no keydown', () => {
  const keydownBlock = frame.slice(
    frame.indexOf("root.addEventListener('keydown'"),
    frame.indexOf('const SYS_POPOVER_CLOSED')
  )
  assert.ok(keydownBlock.includes("target.closest('button, a')"))
  assert.ok(keydownBlock.includes('const nativeInteractive'))
  assert.ok(keydownBlock.includes("if (key === 'Enter' && nativeInteractive) return"))
  assert.ok(keydownBlock.includes('if (isSpace) event.preventDefault()'))
  assert.ok(keydownBlock.includes('renderDrawer()'))
})

test('Bloco D4: botCountSummary prioriza needsYouCount antes de waiting', () => {
  const summaryBlock = frame.slice(frame.indexOf('function botCountSummary'), frame.indexOf('function botSubtitle'))
  const needsIdx = summaryBlock.indexOf('bot.needsYouCount > 0')
  const waitingIdx = summaryBlock.indexOf('waiting > 0')
  assert.ok(needsIdx > 0 && waitingIdx > needsIdx)
  assert.ok(summaryBlock.includes('return `${bot.needsYouCount} needs you`'))
  assert.ok(summaryBlock.includes('return `${waiting} espera`'))
})

test('Bloco D5: shell.openExternal só dispara para http(s) e exibe toast de aviso para esquema inválido', () => {
  const helperStart = frame.indexOf('function openExternalUrl')
  assert.ok(helperStart >= 0)
  const helperBlock = frame.slice(helperStart, frame.indexOf('function handleImageError', helperStart))
  assert.ok(helperBlock.includes('^https?:'))
  assert.ok(helperBlock.includes('.test(target)'))
  assert.ok(helperBlock.includes('showToast('))
  assert.ok(helperBlock.includes("orca.host.call('shell.openExternal', { url: target })"))
  assert.equal((frame.match(/shell\.openExternal/g) ?? []).length, 1)
  assert.equal((frame.match(/openExternalUrl\(target\.dataset\.openExternal\)/g) ?? []).length, 2)
  const rootClickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"), frame.indexOf('function emptyMemorySide'))
  assert.ok(rootClickBlock.includes('openExternalUrl(target.dataset.openExternal)'))
  const drawerClickBlock = frame.slice(frame.indexOf("drawer.addEventListener('click'"))
  assert.ok(drawerClickBlock.includes('openExternalUrl(target.dataset.openExternal)'))
})

test('Bloco D6: sem alertas visuais de modelo (⚠, is-warn, model-nonstandard e borda âmbar por modelo)', () => {
  assert.equal(frame.includes('model-nonstandard'), false)
  assert.equal(frame.includes('model-unspecified'), false)
  assert.equal(frame.includes('botHasModelAttention'), false)
  assert.equal(frame.includes('engineModelStatusClass'), false)
  assert.equal(frame.includes('function modelPill('), false)
  const displayBlock = frame.slice(frame.indexOf('function workerModelDisplay'), frame.indexOf('function workerModelHtml'))
  assert.equal(displayBlock.includes('⚠'), false)
  assert.equal(displayBlock.includes('is-warn'), false)
  assert.ok(displayBlock.includes("className: 'is-default'"))
  const ownerBlock = frame.slice(frame.indexOf('function ownerDisplayHtml'), frame.indexOf('function sessionValueHtml'))
  assert.ok(ownerBlock.includes('class="owner-model is-default"'))
  assert.equal(ownerBlock.includes('model-nonstandard'), false)
  const botModelBlock = frame.slice(frame.indexOf('function botModelPill'), frame.indexOf('function statusPill'))
  assert.ok(botModelBlock.includes('class="pill bot-model model is-default"'))
  assert.equal(css.includes('model-nonstandard'), false)
  assert.equal(css.includes('model-unspecified'), false)
  assert.equal(css.includes('.thread-model.is-warn'), false)
  assert.ok(css.includes('.thread-model {'))
  assert.ok(css.includes('.owner-model {'))
})

test('Fase 2 B5B: peek de terminal no worker usa estado em memória, render browser-safe e ações terminal-peek/focus/close', () => {
  assert.ok(frame.includes("from './data/terminal-peek-view'"))
  assert.ok(frame.includes('Map<string, TerminalPeekViewState>'))
  assert.ok(frame.includes('openTerminalPeeks'))
  assert.ok(frame.includes('shouldOfferTerminalPeek'))
  const threadBlock = frame.slice(
    frame.indexOf('function workerThread'),
    frame.indexOf('function botCountSummary')
  )
  assert.ok(threadBlock.includes('shouldOfferTerminalPeek(worker, now, staleThresholdMs)'))
  assert.ok(threadBlock.includes('data-peek-terminal="${esc(worker.workspaceId)}"'))
  assert.ok(threadBlock.includes('data-peek-host="${esc(worker.hostId ?? \'\')}"'))
  assert.ok(threadBlock.includes('>Terminal</button>'))
  assert.ok(threadBlock.includes('renderTerminalPeekHtml(peekState, activeLocale)'))
  assert.ok(threadBlock.indexOf('renderTerminalPeekHtml(peekState, activeLocale)') > threadBlock.indexOf('</div>'))

  const peekStart = frame.indexOf('async function loadTerminalPeek')
  const peekEnd = frame.indexOf('async function saveExportFile')
  const peekBlock = frame.slice(peekStart, peekEnd)
  assert.ok(peekBlock.includes("orca.plugin.request('action:terminal-peek'"))
  assert.ok(peekBlock.includes('workspaceId,'))
  assert.ok(peekBlock.includes('hostId: hostId || null'))
  assert.ok(peekBlock.includes('loading: true'))
  assert.ok(peekBlock.includes('loading: false'))
  assert.ok(peekBlock.includes('result'))
  assert.ok(peekBlock.includes('render()'))
  assert.ok(peekBlock.includes("orca.plugin.request('action:terminal-focus'"))
  assert.ok(peekBlock.includes('terminalId,'))
  assert.ok(peekBlock.includes('showToast(str.terminalFocusFailed('))
  assert.ok(peekBlock.includes('openTerminalPeeks.delete(id)'))
  assert.ok(peekBlock.includes('function closeTerminalPeek'))

  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"), frame.indexOf('function emptyMemorySide'))
  assert.ok(clickBlock.includes('[data-peek-terminal]'))
  assert.ok(clickBlock.includes('[data-focus-terminal]'))
  assert.ok(clickBlock.includes('[data-close-peek]'))
  assert.ok(clickBlock.includes('loadTerminalPeek('))
  assert.ok(clickBlock.includes('focusTerminal('))
  assert.ok(clickBlock.includes('closeTerminalPeek('))
})

test('Fase 2 B5B: barra de busca, filtro de repositório e atalhos / e Ctrl+K foram removidos da UI', () => {
  assert.equal(frame.includes("from './data/cockpit-search'"), false)
  assert.equal(frame.includes('let searchQuery'), false)
  assert.equal(frame.includes('let repoFilter'), false)
  assert.equal(frame.includes('renderSearchBarHtml'), false)
  assert.equal(frame.includes('searchBarHtml'), false)
  assert.equal(frame.includes('extractRepoOptions'), false)
  assert.equal(frame.includes('matchesItemSearch'), false)
  assert.equal(frame.includes('matchesBotSearch'), false)
  assert.equal(frame.includes('data-search-input'), false)
  assert.equal(frame.includes('data-clear-search'), false)
  assert.equal(frame.includes("addEventListener('input'"), false)
  assert.equal(frame.includes("addEventListener('change'"), false)
  assert.equal(frame.includes('target.dataset?.searchInput'), false)
  assert.equal(frame.includes("target.dataset?.repoFilter === undefined"), false)
  assert.equal(frame.includes('activeSearchInputElement'), false)
  assert.equal(frame.includes('isTextEntryTarget'), false)
  assert.equal(frame.includes('isSlashShortcut'), false)
  assert.equal(frame.includes('isCtrlK'), false)
  assert.equal(frame.includes('Buscar #item, PR, repo, branch, bot'), false)
  assert.equal(frame.includes('Todos os repos'), false)
  assert.equal(frame.includes('data-pr-ci-filter'), false)
  assert.equal(frame.includes('prci-btn'), false)
  assert.equal(frame.includes('tac-group-prci'), false)

  const renderBlock = frame.slice(frame.indexOf('function render()'), frame.indexOf('type InspectorIconName'))
  assert.equal(renderBlock.includes('activeSearchInputElement'), false)
  assert.equal(renderBlock.includes('searchBarHtml'), false)
  assert.equal(renderBlock.includes('data-search-input'), false)
  assert.ok(renderBlock.includes('${bodyHtml}'))

  const shortcutsStart = frame.indexOf("document.addEventListener('keydown'")
  const shortcutsEnd = frame.indexOf("document.addEventListener('click'")
  const shortcutsBlock = frame.slice(shortcutsStart, shortcutsEnd)
  assert.equal(shortcutsBlock.includes('searchQuery'), false)
  assert.equal(shortcutsBlock.includes('data-search-input'), false)
  assert.equal(shortcutsBlock.includes('activeSearchInputElement'), false)
  assert.ok(shortcutsBlock.includes("key !== 'Escape'"))
  assert.ok(shortcutsBlock.includes('closeSysPopover()'))
  assert.ok(shortcutsBlock.includes('selectedItem !== null'))
  assert.ok(shortcutsBlock.includes('closeDrawer()'))

  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"), frame.indexOf('function emptyMemorySide'))
  assert.equal(clickBlock.includes('data-clear-search'), false)
  assert.equal(clickBlock.includes('data-pr-ci-filter'), false)
})

test('Item 187: rodapé ? Legenda/Diagnóstico, popovers, reset de cache e exportação JSON removidos', () => {
  assert.equal(frame.includes("from './data/diagnostics-export'"), false)
  assert.equal(frame.includes('diagPopoverOpen'), false)
  assert.equal(frame.includes('legendPopoverOpen'), false)
  assert.equal(frame.includes('diagFooterHtml'), false)
  assert.equal(frame.includes('diag-footer'), false)
  assert.equal(frame.includes('footer-bar'), false)
  assert.equal(frame.includes('data-toggle-diag'), false)
  assert.equal(frame.includes('data-toggle-legend'), false)
  assert.equal(frame.includes('? Legenda'), false)
  assert.equal(frame.includes('renderDiagnosticsPopoverHtml'), false)
  assert.equal(frame.includes('buildSanitizedDiagnosticsJson'), false)
  assert.equal(frame.includes('exportDiagnosticsJson'), false)
  assert.equal(frame.includes('resetBridgeCache'), false)
  assert.equal(frame.includes('bridge:reset-cache'), false)
  assert.equal(frame.includes("'team-flow-diagnostics.json'"), false)
  assert.equal(frame.includes('orca.files?.saveAs'), false)
  assert.equal(frame.includes('data-close-diag'), false)
  assert.equal(frame.includes('data-reset-bridge-cache'), false)
  assert.equal(frame.includes('data-export-diag'), false)

  const drawerBlock = frame.slice(frame.indexOf('function renderDrawer'), frame.indexOf('function closeDrawer'))
  assert.ok(drawerBlock.includes('const topActions = `${workspaceTopButton}${chatButton}${homeButton}${backlogMenu}`'))
  assert.ok(drawerBlock.includes('data-toggle-drawer-menu="1"'))
  assert.ok(drawerBlock.includes('class="inspector-menu-wrap"'))
  assert.ok(drawerBlock.includes('class="inspector-menu" role="menu"'))
  assert.ok(drawerBlock.includes("'mini-btn drawer-backlog-btn inspector-menu-item'"))
  assert.ok(drawerBlock.includes('<button class="close" data-close-drawer="1" title="Fechar" aria-label="Fechar">✕</button>'))
  assert.equal(drawerBlock.includes('data-export-item'), false)
  assert.equal(drawerBlock.includes('Exportar MD'), false)
  assert.equal(drawerBlock.includes('exportMdLabel'), false)
  assert.equal(drawerBlock.includes('exportMarkdownButton'), false)
  assert.equal(drawerBlock.includes('exportItemDossier'), false)
  assert.equal(frame.includes('data-export-item'), false)
  assert.equal(frame.includes('Exportar MD'), false)
  assert.equal(frame.includes('exportItemDossier'), false)
  assert.equal(frame.includes('buildItemDossierMarkdown'), false)

  const drawerClick = frame.slice(frame.indexOf("drawer.addEventListener('click'"))
  assert.equal(drawerClick.includes('[data-export-item]'), false)
  assert.equal(drawerClick.includes('exportItemDossier'), false)
  assert.equal(drawerClick.includes('target.dataset.exportItem'), false)

  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"), frame.indexOf('function emptyMemorySide'))
  assert.equal(clickBlock.includes('data-toggle-diag'), false)
  assert.equal(clickBlock.includes('data-toggle-legend'), false)
  assert.equal(clickBlock.includes('data-export-diag'), false)
  assert.equal(clickBlock.includes('data-reset-bridge-cache'), false)
  assert.equal(clickBlock.includes('resetBridgeCache'), false)
  assert.equal(clickBlock.includes('exportDiagnosticsJson'), false)
})

test('Fase 2 B5B: BOTS DO TIME sem faixa redundante Em handoff e limiares configuráveis', () => {
  assert.equal(frame.includes('renderHandoffsBarHtml'), false)
  assert.equal(frame.includes('handoffs-bar'), false)
  assert.equal(frame.includes('Em handoff ('), false)
  const renderBlock = frame.slice(frame.indexOf('function render()'), frame.indexOf('type InspectorIconName'))
  assert.equal(renderBlock.includes('handoffsStrip'), false)
  assert.equal(renderBlock.includes('HANDOFFS ATIVOS'), false)
  const botsSectionBlock = frame.slice(frame.indexOf('function botsSection'), frame.indexOf('function currentViewKey'))
  assert.equal(botsSectionBlock.includes('handoffsBar'), false)
  assert.equal(botsSectionBlock.includes('data-dom-key="handoffs-bar"'), false)
  assert.equal(frame.includes('renderHandoffsStripHtml'), false)

  assert.ok(frame.includes('const thresholds = resolveThresholds(snap.thresholds)'))
  assert.ok(frame.includes('const staleThresholdMs = thresholds.staleOutputSeconds * 1000'))
  assert.ok(frame.includes('memorySeverityClass(metrics?.host.memoryUsagePercent, thresholds)'))
  assert.ok(frame.includes('memorySeverityClass(remoteHost?.memoryUsagePercent, thresholds)'))
  assert.ok(frame.includes('isStaleOutput(worker, now, staleThresholdMs)'))
  assert.ok(frame.includes('data-stale-ms="${staleThresholdMs}"'))
  const tickBlock = frame.slice(frame.indexOf('function refreshRelativeTimes'), frame.indexOf('function stopRelativeTicker'))
  assert.ok(tickBlock.includes('el.dataset.staleMs'))
  assert.ok(tickBlock.includes('thresholdMs'))
  assert.ok(frame.includes('thresholds.staleOutputSeconds * 1000'))
})

test('Fase 2 B5B: CSS cobre handoffs e peek de terminal sem busca/PR-CI, alertas de modelo ou blueprint', () => {
  for (const removed of [
    '.search-bar',
    '.search-input',
    '.search-clear',
    '.repo-select',
    '.search-count',
    '.prci-btn',
    '.prci-count',
    '.tac-group-prci'
  ]) {
    assert.equal(css.includes(removed), false, `CSS não deveria conter ${removed}`)
  }
  for (const selector of [
    '.handoff-link-pill',
    '.bot-home-live',
    '.bot-home-prompt',
    '.bot-card.handoff-highlight',
    '.terminal-peek',
    '.terminal-peek-head',
    '.terminal-peek-title',
    '.terminal-peek-stamp',
    '.terminal-peek-actions',
    '.terminal-peek-out',
    '.terminal-peek-loading',
    '.terminal-peek-error',
    '.terminal-peek-note'
  ]) {
    assert.ok(css.includes(selector), `CSS deveria conter ${selector}`)
  }
  for (const removed of [
    '.handoffs-bar',
    '.handoffs-bar-label',
    '.handoffs-bar-pills',
    '.handoff-pill',
    '.handoff-item-badge',
    '.handoff-bot',
    '.handoff-avatar',
    '.thread-head-badges',
    '.diag-footer',
    '.footer-bar',
    '.footer-btn',
    '.diag-popover',
    '.diag-header',
    '.diag-sources',
    '.diag-badge',
    '.diag-popover-actions',
    '.diag-action',
    '.legend',
    '.legend-popover',
    '.leg-item',
    '.leg-chip',
    '.empty-hint.diag'
  ]) {
    assert.equal(css.includes(removed), false, `CSS não deveria conter ${removed}`)
  }
  assert.equal(css.includes('.bp-btn'), false)
  assert.equal(css.includes('model-nonstandard'), false)
  assert.equal(css.includes('model-unspecified'), false)
  assert.equal(css.includes('.thread-model.is-warn'), false)
})

test('P2: Peek de terminal guarda sequência por workspace e descarta resposta tardia ou antiga', () => {
  assert.ok(frame.includes('terminalPeekReqSeq: new Map<string, number>()'))
  const peekBlock = frame.slice(
    frame.indexOf('async function loadTerminalPeek'),
    frame.indexOf('async function focusTerminal')
  )
  assert.ok(peekBlock.includes("const workspaceId = (workspaceIdRaw ?? '').trim()"))
  assert.ok(peekBlock.includes('if (!workspaceId) return'))
  const seqIdx = peekBlock.indexOf('const reqSeq = (terminalPeekReqSeq.get(workspaceId) ?? 0) + 1')
  const requestIdx = peekBlock.indexOf("orca.plugin.request('action:terminal-peek'")
  assert.ok(seqIdx > 0 && requestIdx > seqIdx)
  assert.ok(peekBlock.includes('terminalPeekReqSeq.set(workspaceId, reqSeq)'))
  const staleGuard =
    'if (terminalPeekReqSeq.get(workspaceId) !== reqSeq || !openTerminalPeeks.has(workspaceId)) return'
  assert.equal(peekBlock.split(staleGuard).length - 1, 2)
  const tryIdx = peekBlock.indexOf('try {')
  const catchIdx = peekBlock.indexOf('} catch (error) {')
  const tryBlock = peekBlock.slice(tryIdx, catchIdx)
  const catchBlock = peekBlock.slice(catchIdx)
  assert.ok(tryBlock.includes(staleGuard))
  assert.ok(tryBlock.indexOf('loading: false') > tryBlock.indexOf(staleGuard))
  assert.ok(catchBlock.includes(staleGuard))
  assert.ok(catchBlock.indexOf('loading: false') > catchBlock.indexOf(staleGuard))

  const closeStart = frame.indexOf('function closeTerminalPeek')
  const closeBlock = frame.slice(closeStart, frame.indexOf('async function saveExportFile', closeStart))
  assert.ok(closeBlock.includes("const id = (workspaceId ?? '').trim()"))
  assert.ok(closeBlock.includes('if (!id) return'))
  assert.ok(closeBlock.includes('terminalPeekReqSeq.set(id, (terminalPeekReqSeq.get(id) ?? 0) + 1)'))
  assert.ok(closeBlock.includes('openTerminalPeeks.delete(id)'))
  assert.ok(closeBlock.includes('render()'))
})

test('P2: clique fora fecha .sys-popover com render único', () => {
  const clickStart = frame.indexOf("document.addEventListener('click'")
  const clickBlock = frame.slice(clickStart, frame.indexOf("root.addEventListener('click'", clickStart))
  assert.ok(clickStart > frame.indexOf("key !== 'Escape'"))
  assert.equal(clickBlock.includes('diag-popover'), false)
  assert.equal(clickBlock.includes('legend-popover'), false)
  assert.ok(clickBlock.includes('#tac-sys-popover'))
  assert.ok(clickBlock.includes('[data-toggle-sys]'))
  assert.ok(clickBlock.includes('sysPopoverOpen = SYS_POPOVER_CLOSED'))
  assert.equal((clickBlock.match(/render\(\)/g) ?? []).length, 1)
})

test('P2: Peek fecha em voo sem reabrir e requisição concorrente antiga não sobrescreve a mais recente', async () => {
  const snapshot = peekPanelSnapshot()
  const pendingPeeks: Array<{
    workspaceId: string
    resolve: (value: unknown) => void
    reject: (error: unknown) => void
  }> = []
  const dom = createFrameDom(snapshot, async (name, payload) => {
    if (name === 'action:terminal-peek') {
      return new Promise((resolve, reject) => {
        pendingPeeks.push({ workspaceId: String(payload?.workspaceId ?? ''), resolve, reject })
      })
    }
    return { ok: true }
  })
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 4; turn += 1) await Promise.resolve()
  }
  const clickRoot = (target: FrameMockElement): void => dom.root.dispatch('click', { target })
  const clickDocument = (target: FrameMockElement): void =>
    dispatchFrameDocumentEvent(dom.documentListeners, 'click', { target })
  const peekTarget = (workspaceId: string): FrameMockElement =>
    new FrameMockElement({ dataset: { peekTerminal: workspaceId, peekHost: 'local' } })
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.ok(dom.root.innerHTML.includes('cockpit'))

    clickRoot(peekTarget('ws-demo-a'))
    assert.equal(pendingPeeks.length, 1)
    assert.ok(dom.root.innerHTML.includes('data-peek-workspace="ws-demo-a"'))
    const closeTarget = new FrameMockElement({ dataset: { closePeek: 'ws-demo-a' } })
    clickRoot(closeTarget)
    assert.equal(dom.root.innerHTML.includes('data-peek-workspace="ws-demo-a"'), false)
    const renderAfterResolveClose = dom.root.renderCount
    pendingPeeks[0].resolve({ ok: true, lines: ['RESPOSTA-TARDIA'], capturedAtMs: Date.now() })
    await settle()
    assert.equal(dom.root.renderCount, renderAfterResolveClose)
    assert.equal(dom.root.innerHTML.includes('RESPOSTA-TARDIA'), false)
    assert.equal(dom.root.innerHTML.includes('data-peek-workspace="ws-demo-a"'), false)

    clickRoot(peekTarget('ws-demo-a'))
    assert.equal(pendingPeeks.length, 2)
    clickRoot(closeTarget)
    const renderAfterRejectClose = dom.root.renderCount
    pendingPeeks[1].reject(new Error('falha tardia'))
    await settle()
    assert.equal(dom.root.renderCount, renderAfterRejectClose)
    assert.equal(dom.root.innerHTML.includes('falha tardia'), false)
    assert.equal(dom.root.innerHTML.includes('data-peek-workspace="ws-demo-a"'), false)

    clickRoot(peekTarget('ws-demo-a'))
    assert.equal(pendingPeeks.length, 3)
    clickRoot(peekTarget('ws-demo-a'))
    assert.equal(pendingPeeks.length, 4)
    pendingPeeks[3].resolve({ ok: true, lines: ['MAIS-RECENTE'], capturedAtMs: Date.now() })
    await settle()
    assert.ok(dom.root.innerHTML.includes('MAIS-RECENTE'))
    pendingPeeks[2].resolve({ ok: true, lines: ['ANTIGA'], capturedAtMs: Date.now() })
    await settle()
    assert.ok(dom.root.innerHTML.includes('MAIS-RECENTE'))
    assert.equal(dom.root.innerHTML.includes('ANTIGA'), false)

    assert.equal(dom.root.innerHTML.includes('diag-footer'), false)
    assert.equal(dom.root.innerHTML.includes('data-toggle-diag'), false)
    assert.equal(dom.root.innerHTML.includes('data-toggle-legend'), false)
    assert.equal(dom.root.innerHTML.includes('? Legenda'), false)
    assert.equal(dom.root.innerHTML.includes('Diagnóstico'), false)

    const sysToggle = new FrameMockElement({ dataset: { toggleSys: '1' } })
    clickRoot(sysToggle)
    assert.ok(dom.root.innerHTML.includes('id="tac-sys-popover"'))
    clickDocument(new FrameMockElement({ className: 'sys-popover' }))
    assert.ok(dom.root.innerHTML.includes('id="tac-sys-popover"'))
    const renderBeforeSysOutside = dom.root.renderCount
    clickDocument(new FrameMockElement())
    assert.equal(dom.root.innerHTML.includes('id="tac-sys-popover"'), false)
    assert.equal(dom.root.renderCount, renderBeforeSysOutside + 1)
  } finally {
    dom.dispose()
  }
})
