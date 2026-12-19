import { assert, test } from 'orca/testing'
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import {
  clearAvatarCache,
  loadBotRecords
} from './data/bot-fs-reader'
import {
  clearOpencodeConfigCache,
  opencodeConfigPaths,
  readOpencodeGlobalModel
} from './data/opencode-config'
import { buildSnapshot } from './data/graph-builder'
import { createBridge } from './data/orca-cli-bridge'
import { itemCompositeKey } from './data/view-helpers'
import activate, {
  deactivate,
  gather,
  getWorkerLifecycleState,
  type Settings
} from './worker'
import type {
  BotFsRecord,
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot
} from './types'

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0)
const PRE_2020 = Date.UTC(2019, 11, 31, 23, 59, 0)

type MockListener = (event: any) => void

interface MockTargetOptions {
  id?: string
  dataset?: Record<string, string>
  attributes?: string[]
  parent?: MockElement
}

function camelToKebab(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

class MockElement {
  id = ''
  dataset: Record<string, string> = {}
  attributes = new Set<string>()
  parentElement: MockElement | null = null
  innerHTML = ''
  textContent = ''
  title = ''
  className = ''
  hidden = false
  disabled = false
  firstElementChild: MockElement | null = null
  style: Record<string, string> = {}
  value = ''
  listeners = new Map<string, MockListener[]>()
  classList = {
    add: () => undefined,
    remove: () => undefined,
    contains: () => false
  }

  constructor(options: MockTargetOptions = {}) {
    this.id = options.id ?? ''
    this.dataset = { ...(options.dataset ?? {}) }
    this.parentElement = options.parent ?? null
    for (const name of options.attributes ?? []) this.attributes.add(name)
    for (const key of Object.keys(this.dataset)) {
      this.attributes.add(`data-${camelToKebab(key)}`)
    }
  }

  addEventListener(type: string, listener: MockListener): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, listener: MockListener): void {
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

  querySelector(): MockElement | null {
    return null
  }

  querySelectorAll(): MockElement[] {
    return []
  }

  closest(selector: string): MockElement | null {
    const parts = selector
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    for (let node: MockElement | null = this; node; node = node.parentElement) {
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
      const property = attributeMatch[1].slice(5).replace(/-([a-z])/g, (_, letter: string) =>
        letter.toUpperCase()
      )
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
}

function createPanelDom(initialSnapshot: TelemetrySnapshot): {
  root: MockElement
  drawer: MockElement
  backdrop: MockElement
  documentMock: Record<string, unknown>
  windowMock: Record<string, unknown>
  orcaMock: Record<string, unknown>
  documentListeners: Map<string, MockListener[]>
  dispose: () => void
} {
  const root = new MockElement()
  const drawer = new MockElement()
  const backdrop = new MockElement()
  const elements = new Map<string, MockElement>([
    ['root', root],
    ['drawer', drawer],
    ['drawer-backdrop', backdrop]
  ])
  const documentListeners = new Map<string, MockListener[]>()
  const windowListeners = new Map<string, MockListener[]>()
  const documentMock = {
    hidden: true,
    activeElement: null,
    body: new MockElement(),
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
    addEventListener: (type: string, listener: MockListener) => {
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
      request: async (name: string) => {
        if (name === 'snapshot:initial') return initialSnapshot
        return initialSnapshot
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
    drawer,
    backdrop,
    documentMock,
    windowMock,
    orcaMock,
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

function dispatchDocumentEvent(
  listeners: Map<string, MockListener[]>,
  type: string,
  event: any
): void {
  for (const listener of [...(listeners.get(type) ?? [])]) listener(event)
}

function panelSnapshot(): TelemetrySnapshot {
  const bot: BotNode = {
    id: 'bot-teste',
    folder: 'bot-teste',
    name: 'Bot Teste',
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode',
    modelLabel: 'OpenCode Go · modelo-ficticio',
    modelStatus: 'standard',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0f766e',
    liveState: 'needs-you',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 2,
    needsYouCount: 1,
    hostKind: 'local',
    chatTokens: {
      input: 1_303_798,
      output: 62_158,
      cacheRead: 43_962_112,
      cacheWrite: 0,
      reasoning: 111_197
    },
    chatRounds: {
      rounds: [
        {
          atMs: NOW - 60_000,
          input: 529,
          cacheRead: 375_552,
          cacheWrite: 0,
          context: 376_081,
          output: 5
        },
        {
          atMs: NOW - 30_000,
          input: 370_159,
          cacheRead: 2_048,
          cacheWrite: 0,
          context: 372_207,
          output: 798
        }
      ],
      total: 184,
      medianContext: 264_588,
      peakContext: 376_081,
      peakRound: 183,
      lastContext: 372_207
    }
  }
  const realNow = Date.now()
  bot.chatRounds.rounds[0].atMs = realNow - 60_000
  bot.chatRounds.rounds[1].atMs = realNow - 5_000
  const needsItem: TaskFlowItem = {
    number: 1,
    title: 'Item pendente fictício',
    ownerBotId: 'bot-teste',
    ownerBotName: 'Bot Teste',
    currentStage: 'human-gate',
    nextStepLabel: 'Aguardar decisão fictícia',
    status: 'needs-you',
    progressPct: 60,
    question: 'Pergunta fictícia?',
    linkedDispatches: [],
    updatedAtMs: NOW,
    createdAtMs: NOW
  }
  const pipelineItem: TaskFlowItem = {
    number: 2,
    title: 'Item da esteira fictício',
    ownerBotId: 'bot-teste',
    ownerBotName: 'Bot Teste',
    currentStage: 'autor',
    nextStepLabel: 'Avançar etapa fictícia',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: ['ctx_ficticio'],
    updatedAtMs: NOW - 60_000,
    createdAtMs: NOW - 60_000,
    timelineNodes: [
      {
        id: 'worker:ctx_ficticio',
        kind: 'worker',
        order: 0,
        title: 'Worker fictício concluído',
        subtitle: '',
        badge: 'Concluído',
        tone: 'worker',
        dispatchId: 'ctx_ficticio',
        agent: 'opencode',
        timestampMs: NOW - 60_000
      }
    ],
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 3_600_000,
      tokens: {
        input: 362_216,
        output: 78_490,
        cacheRead: 43_286_528,
        cacheWrite: 0,
        reasoning: 113_306
      },
      dispatches: {
        ctx_ficticio: {
          dispatchedAtMs: NOW - 3_600_000,
          completedAtMs: NOW - 60_000,
          timingStatus: 'completed',
          workerState: 'succeeded',
          tokens: {
            input: 362_216,
            output: 78_490,
            cacheRead: 43_286_528,
            cacheWrite: 0,
            reasoning: 113_306
          },
          rounds: {
            rounds: [
              {
                atMs: NOW - 3_500_000,
                input: 2_660,
                cacheRead: 528_896,
                cacheWrite: 0,
                context: 531_556,
                output: 1_009
              },
              {
                atMs: NOW - 3_400_000,
                input: 177,
                cacheRead: 532_736,
                cacheWrite: 0,
                context: 532_913,
                output: 69
              }
            ],
            total: 114,
            medianContext: 421_448,
            peakContext: 532_913,
            peakRound: 114,
            lastContext: 532_913
          }
        },
        // stop_unknown sem completed_at presente em usage.dispatches e fora de timelineNodes.
        ctx_sem_fim: {
          dispatchedAtMs: NOW - 2 * 3_600_000,
          timingStatus: 'no-end',
          workerState: 'stop_unknown',
          dispatchStatus: 'dispatched',
          tokensPartial: true,
          tokens: {
            input: 946_043,
            output: 19_049,
            cacheRead: 14_256_512,
            cacheWrite: 0,
            reasoning: 5_000
          },
          rounds: {
            rounds: [
              {
                atMs: NOW - 2 * 3_600_000 + 60_000,
                input: 200_000,
                cacheRead: 250_154,
                cacheWrite: 0,
                context: 450_154,
                output: 100
              },
              {
                atMs: NOW - 2 * 3_600_000 + 120_000,
                input: 195_011,
                cacheRead: 300_000,
                cacheWrite: 0,
                context: 495_011,
                output: 69
              }
            ],
            total: 34,
            medianContext: 451_154.5,
            peakContext: 495_011,
            peakRound: 34,
            lastContext: 495_011
          }
        }
      }
    }
  }
  const bot200k: BotNode = {
    id: 'bot-200k',
    folder: 'bot-200k',
    name: 'Frontend-200k',
    roleLabel: 'Protótipos em `C:/tmp` e **testes** de janela menor',
    fullRoleLabel: 'Protótipos em `C:/tmp` e **testes** de janela menor',
    agent: 'opencode',
    rawAgent: 'opencode',
    liveProvider: 'opencode',
    modelLabel: 'OpenCode · claude-haiku-4-5',
    modelStatus: 'standard',
    modelContextLimit: 200_000,
    chatScopeLabel: 'Home',
    chatLastActivityAtMs: Date.now() - 20_000,
    avatar: { kind: 'fallback', src: null },
    accentHex: '#1d4ed8',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    chatTokens: {
      input: 184_200,
      output: 19_800,
      cacheRead: 2_040_000,
      cacheWrite: 0,
      reasoning: 1_000
    },
    chatRounds: {
      rounds: [
        {
          atMs: NOW - 50_000,
          input: 3_000,
          cacheRead: 100_000,
          cacheWrite: 0,
          context: 103_000,
          output: 200
        },
        {
          atMs: NOW - 20_000,
          input: 4_000,
          cacheRead: 134_000,
          cacheWrite: 0,
          context: 138_000,
          output: 150
        }
      ],
      total: 24,
      medianContext: 92_400,
      peakContext: 138_000,
      peakRound: 24,
      lastContext: 138_000,
      missCount: 0
    }
  }
  const botAntigravity: BotNode = {
    id: 'bot-antigravity',
    folder: 'bot-antigravity',
    name: 'Team lead-3D',
    roleLabel: 'Coordenação geral',
    fullRoleLabel: 'Coordenação geral',
    agent: 'antigravity',
    rawAgent: 'antigravity',
    liveProvider: 'antigravity',
    modelLabel: 'Antigravity · gemini-4-neon',
    modelStatus: 'standard',
    chatScopeLabel: 'Home',
    chatLastActivityAtMs: Date.now() - 30 * 60_000,
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0f766e',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0
  }
  const botClean: BotNode = {
    id: 'bot-clean',
    folder: 'bot-clean',
    name: 'Auditor-3D',
    roleLabel: 'Auditoria independente',
    fullRoleLabel: 'Auditoria independente',
    agent: 'opencode',
    rawAgent: 'opencode',
    liveProvider: 'opencode',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    chatScopeLabel: 'Home',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#1d4ed8',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0
  }
  return {
    generatedAtMs: NOW,
    revision: 1,
    bots: [bot, bot200k, botAntigravity, botClean],
    sessionBots: {},
    items: [needsItem, pipelineItem],
    edges: [],
    summary: {
      needsYou: 1,
      inProgress: 1,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: [],
    systemMetrics: {
      atMs: NOW,
      worker: { rssBytes: 1024, cpuPercent: 0 },
      host: {
        totalMemBytes: 2048,
        freeMemBytes: 1024,
        usedMemBytes: 1024,
        memoryUsagePercent: 50,
        cpuPercent: 0,
        cpuCount: 2
      }
    }
  }
}

test('Lote C painel: gate-card acessível, keydown em data-open-item e fechamento do popover', async () => {
  const snapshot = panelSnapshot()
  const dom = createPanelDom(snapshot)
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 5 && !dom.root.innerHTML.includes('gate-card'); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.match(
      dom.root.innerHTML,
      /<div class="gate-card" data-open-item="[^"]+" role="button" tabindex="0">/
    )
    assert.match(
      dom.root.innerHTML,
      /<div class="pipe-row[^"]*" data-open-item="[^"]+" role="button" tabindex="0"/
    )
    // Card Opção B: pílula de tokens com separadores, ctx pela saúde prática, barra fina e mini barras.
    assert.ok(dom.root.innerHTML.includes('↑ 1,30M'))
    assert.ok(dom.root.innerHTML.includes('↻ 43,96M'))
    assert.ok(dom.root.innerHTML.includes('↓ 62,2k'))
    assert.ok(dom.root.innerHTML.includes('Tokens acumulados da sessão Home atual (#184 rodadas)'))
    assert.ok(dom.root.innerHTML.includes('372,2k / 1M · 37%'))
    assert.ok(dom.root.innerHTML.includes('ctx-tone-orange'))
    assert.ok(dom.root.innerHTML.includes('bot-hbar-fill ctx-fill-orange'))
    assert.ok(dom.root.innerHTML.includes('bot-hbar-mark'))
    assert.ok(dom.root.innerHTML.includes('data-lbl="250k"'))
    assert.ok(dom.root.innerHTML.includes('bot-chart-area'))
    assert.ok(dom.root.innerHTML.includes('escala comum 440k'))
    assert.ok(dom.root.innerHTML.includes('bot-seg-new'))
    assert.ok(dom.root.innerHTML.includes('bot-seg-cache'))
    assert.ok(dom.root.innerHTML.includes('Home · sessão #184'))
    assert.ok(dom.root.innerHTML.includes('med 264,6k'))
    assert.ok(dom.root.innerHTML.includes('pico 376,1k (38%)'))
    assert.ok(dom.root.innerHTML.includes('últimas 2 rodadas'))
    assert.ok(dom.root.innerHTML.includes('cache (reaproveitado)'))
    assert.ok(dom.root.innerHTML.includes('alerta 250k'))
    assert.ok(dom.root.innerHTML.includes('data-context-limit="512000"'))
    assert.ok(dom.root.innerHTML.includes('2 itens'))

    // Modelo com janela real menor que o CTX (200k): teto efetivo, badge e saúde prática.
    assert.ok(dom.root.innerHTML.includes('138,0k / 200k · 69%'))
    assert.ok(dom.root.innerHTML.includes('ctx-tone-yellow'))
    assert.ok(dom.root.innerHTML.includes('ctx-fill-yellow'))
    assert.ok(dom.root.innerHTML.includes('janela real 200k'))
    assert.ok(dom.root.innerHTML.includes('data-lbl="150k"'))
    assert.ok(dom.root.innerHTML.includes('style="left:75.0%"'))
    assert.ok(dom.root.innerHTML.includes('width:69.0%'))
    assert.ok(dom.root.innerHTML.includes('↑ 184,2k'))
    assert.ok(dom.root.innerHTML.includes('↻ 2,04M'))
    assert.ok(dom.root.innerHTML.includes('↓ 19,8k'))
    assert.ok(dom.root.innerHTML.includes('Home · sessão #24'))
    assert.ok(dom.root.innerHTML.includes('med 92,4k'))
    assert.ok(dom.root.innerHTML.includes('pico 138,0k (69%)'))
    assert.ok(dom.root.innerHTML.includes('últimas 2 rodadas'))
    // Markdown cru da descrição do bot é limpo na linha exibida.
    assert.ok(dom.root.innerHTML.includes('Protótipos em C:/tmp e testes de janela menor'))
    assert.equal(dom.root.innerHTML.includes('`C:/tmp`'), false)
    assert.equal(dom.root.innerHTML.includes('**testes**'), false)
    // Sem telemetria local: estado explícito em vez de card vazio.
    assert.ok(dom.root.innerHTML.includes('Antigravity · sem telemetria local'))
    assert.ok(dom.root.innerHTML.includes('Home limpo · 0 rodadas'))
    assert.ok(dom.root.innerHTML.includes('há 30 min'))
    assert.ok(dom.root.innerHTML.includes('class="pill bot-recency bot-recency-live"'))
    assert.ok(dom.root.innerHTML.includes('BRT'))
    assert.ok(dom.root.innerHTML.includes('escala comum 440k'))

    // Seletor 1M/512k/256k: re-renderiza valores e faixas de cor (200k permanece no teto real).
    const limitTarget = new MockElement({ dataset: { contextLimit: '512000' } })
    dom.root.dispatch('click', { target: limitTarget })
    assert.ok(dom.root.innerHTML.includes('372,2k / 512k · 73%'))
    assert.ok(dom.root.innerHTML.includes('ctx-tone-orange'))
    assert.ok(dom.root.innerHTML.includes('138,0k / 200k · 69%'))
    assert.ok(dom.root.innerHTML.includes('janela real 200k'))
    assert.ok(dom.root.innerHTML.includes('escala comum 440k'))

    const gateKey = itemCompositeKey(snapshot.items[0], snapshot.bots)
    const gateTarget = new MockElement({ dataset: { openItem: gateKey } })
    let enterPrevented = false
    dom.root.dispatch('keydown', {
      key: 'Enter',
      target: gateTarget,
      preventDefault: () => {
        enterPrevented = true
      }
    })
    assert.equal(enterPrevented, false)
    assert.equal(dom.drawer.hidden, false)
    assert.match(dom.drawer.innerHTML, /Item pendente fictício/)

    const pipeKey = itemCompositeKey(snapshot.items[1], snapshot.bots)
    const pipeTarget = new MockElement({ dataset: { openItem: pipeKey } })
    let spacePrevented = false
    dom.root.dispatch('keydown', {
      key: ' ',
      target: pipeTarget,
      preventDefault: () => {
        spacePrevented = true
      }
    })
    assert.equal(spacePrevented, true)
    assert.match(dom.drawer.innerHTML, /Item da esteira fictício/)
    // Linha do worker no Drawer: ♻ + contagem de rodadas, barras e mediana/pico coloridos (limite 512k).
    assert.ok(dom.drawer.innerHTML.includes('↑362,2k ♻43,29M ↓78,5k · 114 rodadas'))
    assert.ok(dom.drawer.innerHTML.includes('exec-rounds'))
    assert.ok(dom.drawer.innerHTML.includes('rounds-bars worker'))
    assert.ok(dom.drawer.innerHTML.includes('mediana'))
    assert.ok(dom.drawer.innerHTML.includes('421,4k'))
    assert.ok(dom.drawer.innerHTML.includes('532,9k · 104%'))
    assert.ok(dom.drawer.innerHTML.includes('crítico'))
    // Worker stop_unknown sem completed_at só em usage.dispatches (fora de timelineNodes):
    // aparece na lista sem duplicar o worker que está nos dois, com tempo "—" e parciais.
    assert.ok(dom.drawer.innerHTML.includes('Execuções (2)'))
    assert.ok(dom.drawer.innerHTML.includes('2 worker(s)'))
    assert.ok(dom.drawer.innerHTML.includes('1 sem fim registrado (não soma tempo)'))
    assert.ok(dom.drawer.innerHTML.includes('>ctx_sem_fim</code>'))
    assert.equal((dom.drawer.innerHTML.match(/>ctx_ficticio<\/code>/g) ?? []).length, 1)
    assert.equal((dom.drawer.innerHTML.match(/>ctx_sem_fim<\/code>/g) ?? []).length, 1)
    assert.ok(dom.drawer.innerHTML.includes('class="exec-time is-dim"'))
    assert.ok(dom.drawer.innerHTML.includes('class="exec-tokens tokens-warn"'))
    assert.ok(dom.drawer.innerHTML.includes('↑946,0k ♻14,26M ↓19,0k · 34 rodadas'))
    assert.ok(dom.drawer.innerHTML.includes('451,2k'))
    assert.ok(dom.drawer.innerHTML.includes('495,0k · 97%'))

    const sysTarget = new MockElement({ dataset: { toggleSys: '1' } })
    dom.root.dispatch('click', { target: sysTarget })
    assert.ok(dom.root.innerHTML.includes('id="tac-sys-popover"'))

    const insidePopover = new MockElement({ id: 'tac-sys-popover' })
    dispatchDocumentEvent(dom.documentListeners, 'click', { target: insidePopover })
    assert.ok(dom.root.innerHTML.includes('id="tac-sys-popover"'))

    const outsideTarget = new MockElement()
    dispatchDocumentEvent(dom.documentListeners, 'click', { target: outsideTarget })
    assert.equal(dom.root.innerHTML.includes('id="tac-sys-popover"'), false)

    dom.root.dispatch('click', { target: sysTarget })
    assert.ok(dom.root.innerHTML.includes('id="tac-sys-popover"'))
    dispatchDocumentEvent(dom.documentListeners, 'keydown', {
      key: 'Escape',
      target: outsideTarget,
      preventDefault: () => undefined
    })
    assert.equal(dom.root.innerHTML.includes('id="tac-sys-popover"'), false)
  } finally {
    dom.dispose()
  }
})

interface FakeTimer {
  id: { unref: () => void }
  callback: () => void
  delay: number | undefined
}

function installFakeTimers(): {
  scheduled: FakeTimer[]
  cleared: Set<unknown>
  restore: () => void
} {
  const globals = globalThis as unknown as {
    setTimeout: typeof setTimeout
    clearTimeout: typeof clearTimeout
  }
  const originalSetTimeout = globals.setTimeout
  const originalClearTimeout = globals.clearTimeout
  const scheduled: FakeTimer[] = []
  const cleared = new Set<unknown>()
  globals.setTimeout = ((callback: (...args: any[]) => void, delay?: number, ...args: any[]) => {
    const id = { unref: () => undefined }
    scheduled.push({
      id,
      callback: () => callback(...args),
      delay
    })
    return id
  }) as unknown as typeof setTimeout
  globals.clearTimeout = ((id: unknown) => {
    cleared.add(id)
  }) as unknown as typeof clearTimeout
  return {
    scheduled,
    cleared,
    restore: () => {
      globals.setTimeout = originalSetTimeout
      globals.clearTimeout = originalClearTimeout
    }
  }
}

function lifecycleOrca(settingsGet: () => Promise<unknown>): {
  orca: OrcaWorkerApi
  handlers: Map<string, (...args: any[]) => any>
} {
  const handlers = new Map<string, (...args: any[]) => any>()
  const orca = {
    log: () => undefined,
    settings: { get: settingsGet },
    host: { call: async () => undefined },
    panels: {
      post: () => undefined,
      handle: (name: string, handler: (...args: any[]) => any) => {
        handlers.set(`panel:${name}`, handler)
        return { dispose: () => undefined }
      }
    },
    commands: {
      register: (id: string, handler: (...args: any[]) => any) => {
        handlers.set(`cmd:${id}`, handler)
        return { dispose: () => undefined }
      }
    },
    events: {
      on: (name: string, handler: (...args: any[]) => any) => {
        handlers.set(`event:${name}`, handler)
        return { dispose: () => undefined }
      }
    }
  } as unknown as OrcaWorkerApi
  return { orca, handlers }
}

test('Lote C worker: callback do debounceTimer é ignorado após deactivate()', async () => {
  deactivate()
  const timers = installFakeTimers()
  try {
    let settingsReads = 0
    const { orca, handlers } = lifecycleOrca(async () => {
      settingsReads += 1
      return {}
    })
    activate(orca)
    handlers.get('event:agent.status.changed')?.()
    const debounce = timers.scheduled.find((entry) => entry.delay === 350)
    assert.ok(debounce)
    deactivate()
    assert.equal(timers.cleared.has(debounce?.id), true)
    debounce?.callback()
    await Promise.resolve()
    await Promise.resolve()
    assert.equal(settingsReads, 0)
    assert.equal(getWorkerLifecycleState().refreshing, false)
  } finally {
    timers.restore()
    deactivate()
  }
})

test('Lote C worker: refresh limpa forcePending e pendingEventRefresh quando o loop lança erro', async () => {
  deactivate()
  const timers = installFakeTimers()
  try {
    let deferFirstSettings = true
    let releaseSettings: (value: unknown) => void = () => undefined
    const pendingSettings = new Promise<unknown>((resolve) => {
      releaseSettings = resolve
    })
    const { orca, handlers } = lifecycleOrca(() => {
      if (deferFirstSettings) {
        deferFirstSettings = false
        return pendingSettings
      }
      return Promise.resolve({})
    })
    activate(orca)
    const refreshHandler = handlers.get('panel:snapshot:refresh')
    assert.ok(refreshHandler)
    const inFlight = refreshHandler?.({ force: false }) as Promise<unknown>
    const concurrent = refreshHandler?.({ force: true }) as Promise<unknown>
    void concurrent.catch(() => undefined)
    assert.equal(getWorkerLifecycleState().forcePending, true)
    handlers.get('event:agent.status.changed')?.()
    const debounce = timers.scheduled.find((entry) => entry.delay === 350)
    assert.ok(debounce)
    debounce?.callback()
    assert.equal(getWorkerLifecycleState().pendingEventRefresh, true)
    const hostileSettings = Object.defineProperty({}, 'refreshIntervalSeconds', {
      get() {
        throw new Error('settings boom')
      }
    })
    releaseSettings(hostileSettings)
    await assert.rejects(inFlight, /settings boom/)
    await Promise.resolve()
    const state = getWorkerLifecycleState()
    assert.equal(state.forcePending, false)
    assert.equal(state.pendingEventRefresh, false)
    assert.equal(state.refreshing, false)
  } finally {
    timers.restore()
    deactivate()
  }
})

function fakeGatherExec(): typeof execFile {
  return ((_file: string, args: string[], _options: unknown, cb: Function) => {
    if (args[0] === 'bot' && args[1] === 'list') {
      cb(null, JSON.stringify({ ok: true, result: { bots: [] } }), '')
      return
    }
    if (args[0] === 'bot' && args[1] === 'item') {
      cb(null, JSON.stringify({ ok: true, result: { items: [] } }), '')
      return
    }
    if (args[0] === 'bot' && args[1] === 'chats') {
      cb(null, JSON.stringify({ ok: true, result: { chats: [] } }), '')
      return
    }
    if (args.includes('worker-list')) {
      cb(null, JSON.stringify({ ok: true, result: { workers: [] } }), '')
      return
    }
    if (args.includes('worktree') && args.includes('ps')) {
      cb(null, JSON.stringify({ ok: true, result: { worktrees: [] } }), '')
      return
    }
    if (args[0] === 'host' && args[1] === 'list') {
      cb(null, JSON.stringify({ ok: true, result: { hosts: [] } }), '')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: {} }), '')
  }) as unknown as typeof execFile
}

function gatherSettings(): Settings {
  return {
    refreshIntervalSeconds: 15,
    notifyOnNeedsYou: true,
    showDoneHours: 24,
    targetEnvironment: '',
    includeLocalBots: true,
    remoteLabel: '',
    ownerName: '',
    localConfigPath: ''
  }
}

test('Lote C worker: deactivate reseta systemMetrics e limpa cache do OpenCode', async () => {
  deactivate()
  try {
    const bridge = createBridge({
      platform: 'linux',
      command: 'orca',
      execFile: fakeGatherExec(),
      targetEnvironment: '',
      includeLocalBots: true
    })
    const deps = {
      bridge,
      loadBotRecords: async () => [] as BotFsRecord[],
      loadRemoteBotRecords: async () => [] as BotFsRecord[],
      loadLocalOverlay: async () => ({}),
      readOpencodeGlobalModel: async () => null
    }
    const first = await gather({} as OrcaWorkerApi, gatherSettings(), true, deps)
    assert.equal(first.systemMetrics?.worker.cpuPercent, null)
    await new Promise((resolve) => setTimeout(resolve, 20))
    const second = await gather({} as OrcaWorkerApi, gatherSettings(), true, deps)
    assert.equal(typeof second.systemMetrics?.worker.cpuPercent, 'number')
    deactivate()
    const afterReset = await gather({} as OrcaWorkerApi, gatherSettings(), true, deps)
    assert.equal(afterReset.systemMetrics?.worker.cpuPercent, null)

    clearOpencodeConfigCache()
    const configPath = opencodeConfigPaths('/home/lote-c-clear')[0]
    let modelReads = 0
    const readFile = async (file: string) => {
      modelReads += 1
      return file === configPath ? '{ "model": "modelo-ficticio" }' : null
    }
    assert.equal(
      await readOpencodeGlobalModel({
        homeDir: '/home/lote-c-clear',
        readFile,
        now: 50_000
      }),
      'modelo-ficticio'
    )
    assert.equal(
      await readOpencodeGlobalModel({
        homeDir: '/home/lote-c-clear',
        readFile,
        now: 50_001
      }),
      'modelo-ficticio'
    )
    assert.equal(modelReads, 1)
    deactivate()
    assert.equal(
      await readOpencodeGlobalModel({
        homeDir: '/home/lote-c-clear',
        readFile,
        now: 50_002
      }),
      'modelo-ficticio'
    )
    assert.equal(modelReads, 2)
  } finally {
    deactivate()
  }
})

test('Lote C worker: deactivate limpa o cache de avatares do bot-fs-reader', async () => {
  deactivate()
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'tf-lote-c-avatar-'))
  const originalReadFile = fs.readFile
  try {
    const folder = 'bot-teste-avatar'
    const botDir = path.join(tempRoot, folder)
    await fs.mkdir(botDir, { recursive: true })
    await fs.writeFile(
      path.join(botDir, 'bot.json'),
      JSON.stringify({
        id: folder,
        name: 'Bot Teste Avatar',
        agent: 'opencode',
        avatar: 'upload:ficticio'
      }),
      'utf8'
    )
    await fs.writeFile(path.join(botDir, 'avatar.png'), Buffer.from('nao-e-png'))
    let avatarReads = 0
    const mutableFs = fs as unknown as {
      readFile: (...args: any[]) => Promise<any>
    }
    mutableFs.readFile = async (...args: any[]) => {
      const target = String(args[0])
      if (target.endsWith('avatar.png')) avatarReads += 1
      return (originalReadFile as (...input: any[]) => Promise<any>)(...args)
    }
    clearAvatarCache()
    await loadBotRecords(tempRoot)
    await loadBotRecords(tempRoot)
    assert.equal(avatarReads, 1)
    deactivate()
    await loadBotRecords(tempRoot)
    assert.equal(avatarReads, 2)
  } finally {
    ;(fs as unknown as { readFile: typeof fs.readFile }).readFile = originalReadFile
    await fs.rm(tempRoot, { recursive: true, force: true })
    deactivate()
  }
})

test('Lote C bot-fs-reader: avatarCache limita a 64 entradas e clearAvatarCache limpa', async () => {
  clearAvatarCache()
  const tempBase = await fs.mkdtemp(path.join(os.tmpdir(), 'tf-lote-c-limit-'))
  const originalReadFile = fs.readFile
  const roots: string[] = []
  try {
    for (let index = 0; index < 65; index += 1) {
      const root = path.join(tempBase, `root-${index}`)
      const folder = `bot-${String(index).padStart(2, '0')}`
      const botDir = path.join(root, folder)
      await fs.mkdir(botDir, { recursive: true })
      await fs.writeFile(
        path.join(botDir, 'bot.json'),
        JSON.stringify({
          id: folder,
          name: `Bot ${index}`,
          agent: 'opencode',
          avatar: 'upload:ficticio'
        }),
        'utf8'
      )
      await fs.writeFile(path.join(botDir, 'avatar.png'), Buffer.from('nao-e-png'))
      roots.push(root)
    }
    let avatarReads = 0
    const mutableFs = fs as unknown as {
      readFile: (...args: any[]) => Promise<any>
    }
    mutableFs.readFile = async (...args: any[]) => {
      const target = String(args[0])
      if (target.endsWith('avatar.png')) avatarReads += 1
      return (originalReadFile as (...input: any[]) => Promise<any>)(...args)
    }
    clearAvatarCache()
    for (const root of roots) await loadBotRecords(root)
    assert.equal(avatarReads, 65)
    await loadBotRecords(roots[0])
    assert.equal(avatarReads, 66)
    await loadBotRecords(roots[1])
    assert.equal(avatarReads, 67)
    await loadBotRecords(roots[0])
    await loadBotRecords(roots[64])
    assert.equal(avatarReads, 67)
    clearAvatarCache()
    await loadBotRecords(roots[64])
    assert.equal(avatarReads, 68)
  } finally {
    ;(fs as unknown as { readFile: typeof fs.readFile }).readFile = originalReadFile
    await fs.rm(tempBase, { recursive: true, force: true })
    clearAvatarCache()
  }
})

test('Lote C opencode-config: cache limpa expirados e limita a 16 entradas', async () => {
  clearOpencodeConfigCache()
  try {
    const counts = new Map<string, number>()
    const read = async (file: string) => {
      counts.set(file, (counts.get(file) ?? 0) + 1)
      return file.endsWith('opencode.jsonc') ? '{ "model": "modelo-ficticio" }' : null
    }
    for (let index = 0; index < 17; index += 1) {
      const homeDir = `/home/lote-c-limit-${index}`
      assert.equal(
        await readOpencodeGlobalModel({ homeDir, readFile: read, now: 1_000 }),
        'modelo-ficticio'
      )
    }
    const oldest = opencodeConfigPaths('/home/lote-c-limit-0')[0]
    const second = opencodeConfigPaths('/home/lote-c-limit-1')[0]
    assert.equal(counts.get(oldest), 1)
    assert.equal(counts.get(second), 1)
    await readOpencodeGlobalModel({
      homeDir: '/home/lote-c-limit-1',
      readFile: read,
      now: 1_001
    })
    assert.equal(counts.get(second), 1)
    await readOpencodeGlobalModel({
      homeDir: '/home/lote-c-limit-0',
      readFile: read,
      now: 1_002
    })
    assert.equal(counts.get(oldest), 2)

    clearOpencodeConfigCache()
    const expiredCounts = new Map<string, number>()
    const readExpired = async (file: string) => {
      expiredCounts.set(file, (expiredCounts.get(file) ?? 0) + 1)
      return file.endsWith('opencode.jsonc') ? '{ "model": "modelo-ficticio" }' : null
    }
    for (let index = 0; index < 8; index += 1) {
      await readOpencodeGlobalModel({
        homeDir: `/home/lote-c-valid-${index}`,
        readFile: readExpired,
        now: 10_000,
        ttlMs: 1_000_000
      })
    }
    for (let index = 0; index < 8; index += 1) {
      await readOpencodeGlobalModel({
        homeDir: `/home/lote-c-short-${index}`,
        readFile: readExpired,
        now: 10_001,
        ttlMs: 1
      })
    }
    for (let index = 0; index < 8; index += 1) {
      await readOpencodeGlobalModel({
        homeDir: `/home/lote-c-new-${index}`,
        readFile: readExpired,
        now: 20_000,
        ttlMs: 1_000_000
      })
    }
    const validKey = opencodeConfigPaths('/home/lote-c-valid-0')[0]
    const shortKey = opencodeConfigPaths('/home/lote-c-short-0')[0]
    assert.equal(expiredCounts.get(validKey), 1)
    await readOpencodeGlobalModel({
      homeDir: '/home/lote-c-valid-0',
      readFile: readExpired,
      now: 20_001,
      ttlMs: 1_000_000
    })
    assert.equal(expiredCounts.get(validKey), 1)
    await readOpencodeGlobalModel({
      homeDir: '/home/lote-c-short-0',
      readFile: readExpired,
      now: 20_002,
      ttlMs: 1_000_000
    })
    assert.equal(expiredCounts.get(shortKey), 2)
  } finally {
    clearOpencodeConfigCache()
  }
})

function syntheticBotRecord(): BotFsRecord {
  return {
    folder: 'bot-teste',
    id: 'bot-teste',
    name: 'Bot Teste',
    agent: 'opencode',
    avatarRaw: null,
    avatarColor: null,
    generatedOverMascot: null,
    avatarRevision: null,
    avatarPngPath: null,
    avatarMtimeMs: null,
    avatarSize: null,
    avatar: { kind: 'fallback', src: null }
  }
}

test('Lote C graph-builder: rejeita timestamps pré-2020 em latestTimestamp/executionRichness e startedAtMs', () => {
  const workerSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [syntheticBotRecord()],
    botMeta: [],
    itemsByBotName: {
      'Bot Teste': [
        {
          number: 1,
          title: 'Item fictício',
          status: 'in-progress',
          updatedAt: NOW,
          links: [
            {
              kind: 'dispatch',
              ref: 'ctx_pre_2020',
              state: 'working',
              startedAt: PRE_2020
            }
          ]
        }
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_pre_2020',
        taskId: 'task-pre-2020',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-pre-2020',
        host: 'local',
        startedAt: PRE_2020
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-pre-2020',
        bot: 'Bot Teste',
        hostId: 'local',
        status: 'working',
        displayName: 'feat/pre-2020',
        lastActivityAt: PRE_2020,
        lastOutputAt: PRE_2020,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            startedAt: PRE_2020,
            stateStartedAt: PRE_2020,
            updatedAt: PRE_2020
          }
        ]
      }
    ],
    workerShows: {}
  })
  const worker = workerSnap.bots[0]?.activeWorkers.find(
    (entry) => entry.dispatchId === 'ctx_pre_2020'
  )
  assert.ok(worker)
  assert.equal(worker?.startedAtMs, 0)
  assert.equal(worker?.stateStartedAtMs, undefined)
  assert.equal(worker?.lastOutputAtMs, undefined)

  const sessionSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [syntheticBotRecord()],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-session-pre-2020',
        bot: 'Bot Teste',
        hostId: 'local',
        status: 'working',
        displayName: 'feat/session-pre-2020',
        lastActivityAt: PRE_2020,
        lastOutputAt: PRE_2020,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            startedAt: PRE_2020,
            stateStartedAt: PRE_2020,
            updatedAt: PRE_2020
          }
        ]
      }
    ],
    workerShows: {}
  })
  const session = sessionSnap.bots[0]?.activeWorkers.find((entry) => entry.kind === 'session')
  assert.ok(session)
  assert.equal(session?.startedAtMs, 0)
  assert.equal(session?.stateStartedAtMs, undefined)
  assert.equal(session?.lastOutputAtMs, undefined)
})
