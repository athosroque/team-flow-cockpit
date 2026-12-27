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
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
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
  pluginListeners: Map<string, MockListener[]>
  emitPluginEvent: (type: string, payload: unknown) => void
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
  const pluginListeners = new Map<string, MockListener[]>()
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name: string) => {
        if (name === 'snapshot:initial') return initialSnapshot
        return initialSnapshot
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
    pluginListeners,
    emitPluginEvent: (type: string, payload: unknown) => {
      for (const listener of [...(pluginListeners.get(type) ?? [])]) listener(payload)
    },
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
  const realNow = Date.now()
  const isoSeries = (
    total: number,
    lastContext: number,
    missCount = 0,
    roundOverrides: Array<{ input: number; cacheRead: number; context: number; output: number; cacheMiss?: boolean }> = []
  ): TokenRoundSeries => ({
    rounds:
      roundOverrides.length > 0
        ? roundOverrides.map((round, index) => ({
            atMs: realNow - (roundOverrides.length - index) * 10_000,
            cacheWrite: 0,
            ...round
          }))
        : [
            {
              atMs: realNow - 60_000,
              input: 1000,
              cacheRead: lastContext - 1000,
              cacheWrite: 0,
              context: lastContext,
              output: 100
            }
          ],
    total,
    medianContext: Math.round(lastContext / 2),
    peakContext: lastContext,
    peakRound: total,
    lastContext,
    missCount
  })
  const isoTokens = (
    input: number,
    output: number,
    cacheRead: number
  ): TokenUsageSummary => ({
    input,
    output,
    cacheRead,
    cacheWrite: 0,
    reasoning: 0
  })
  const isoWorker = (
    dispatchId: string,
    context: number,
    total: number,
    missCount: number
  ): WorkerExecution => {
    const tokens = isoTokens(context, 1000, context * 20)
    const rounds = isoSeries(total, context, missCount)
    return {
      dispatchId,
      taskId: `task-${dispatchId}`,
      parentBotId: 'bot-teste',
      parentBotName: 'Bot Teste',
      agent: 'opencode',
      agentIconSrc: null,
      modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
      modelStatus: 'standard',
      effort: 'MAX',
      host: 'Local',
      hostId: 'local',
      hostKind: 'local',
      workspaceId: `ws-${dispatchId}`,
      workspaceLabel: `workspace-${dispatchId}`,
      state: 'working',
      startedAtMs: realNow - 60_000,
      kind: 'worker',
      title: `Worker isolado ${dispatchId}`,
      fullTitle: `Worker isolado ${dispatchId}`,
      modelContextLimit: 1_000_000,
      cacheMisses: missCount,
      tokens,
      rounds,
      usage: { timingStatus: 'running', dispatchedAtMs: realNow - 60_000, tokens, rounds }
    }
  }
  const ctxIsoWorker = isoWorker('ctx_iso_worker', 275_000, 64, 2)
  ctxIsoWorker.tokens = isoTokens(275_000, 16_100, 6_340_000)
  ctxIsoWorker.usage!.tokens = ctxIsoWorker.tokens
  ctxIsoWorker.rounds = isoSeries(64, 275_000, 2, [
    { input: 18_000, cacheRead: 158_000, context: 176_000, output: 300 },
    { input: 24_000, cacheRead: 224_000, context: 248_000, output: 400, cacheMiss: true },
    { input: 25_000, cacheRead: 250_000, context: 275_000, output: 500, cacheMiss: true }
  ])
  ctxIsoWorker.usage!.rounds = ctxIsoWorker.rounds
  const handoffTokens = isoTokens(49_200, 456, 76_800)
  const handoffRounds = isoSeries(3, 50_900, 0, [
    { input: 340, cacheRead: 0, context: 340, output: 30 },
    { input: 9_000, cacheRead: 38_000, context: 47_000, output: 70 },
    { input: 700, cacheRead: 44_000, context: 50_900, output: 56 }
  ])
  const handoffSession: WorkerExecution = {
    dispatchId: 'session:bot-teste:chat-handoff',
    taskId: '',
    parentBotId: 'bot-teste',
    parentBotName: 'Bot Teste',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    effort: 'HIGH',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: 'ws-handoff',
    workspaceLabel: 'handoff-112',
    state: 'working',
    startedAtMs: realNow - 52_000,
    kind: 'session',
    chatId: 'chat-handoff',
    title: 'Chat de handoff do item 112',
    fullTitle: 'Chat de handoff do item 112',
    prompt: 'Team lead: zerar card do bot após /clear',
    fullPrompt: 'Team lead: zerar card do bot após /clear',
    modelContextLimit: 1_000_000,
    cacheMisses: 0,
    tokens: handoffTokens,
    rounds: handoffRounds,
    usage: { tokens: handoffTokens, rounds: handoffRounds }
  }
  const remoteWorker: WorkerExecution = {
    dispatchId: 'ctx_iso_remote',
    taskId: 'task-remote',
    parentBotId: 'bot-teste',
    parentBotName: 'Bot Teste',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    host: 'SSH',
    hostId: 'runtime:paired',
    hostKind: 'ssh',
    hostDetail: 'paired-workstation',
    workspaceId: 'ws-remote',
    workspaceLabel: 'remote-ws',
    state: 'working',
    startedAtMs: realNow - 30_000,
    kind: 'worker',
    title: 'Worker remoto SSH sem telemetria local',
    fullTitle: 'Worker remoto SSH sem telemetria local'
  }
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
    activeWorkers: [
      ctxIsoWorker,
      isoWorker('ctx_iso_green_edge', 450_000, 12, 0),
      isoWorker('ctx_iso_yellow', 600_000, 12, 0),
      isoWorker('ctx_iso_orange', 900_000, 12, 0),
      isoWorker('ctx_iso_red', 950_000, 12, 0),
      handoffSession,
      remoteWorker
    ],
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
      tokensPartial: true,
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
    activeWorkers: [isoWorker('ctx_clean_worker', 100_000, 5, 0)],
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
  const agBase = snapshot.bots.find((entry) => entry.id === 'bot-antigravity')
  if (agBase) {
    snapshot.bots.push(
      {
        ...agBase,
        id: 'bot-ag-metrics',
        folder: 'bot-ag-metrics',
        name: 'Team lead-Anti',
        modelLabel: 'Antigravity · gemini-4-neon',
        modelStatus: 'standard',
        modelContextLimit: 1_048_576,
        chatTelemetryAvailable: true,
        chatTokens: {
          input: 33_000,
          output: 300,
          cacheRead: 30_000,
          cacheWrite: 0,
          reasoning: 0
        },
        chatRounds: {
          rounds: [
            {
              atMs: NOW - 60_000,
              input: 30_000,
              cacheRead: 0,
              cacheWrite: 0,
              context: 30_000,
              output: 100
            },
            {
              atMs: NOW - 30_000,
              input: 3_000,
              cacheRead: 30_000,
              cacheWrite: 0,
              context: 33_000,
              output: 200
            }
          ],
          total: 2,
          medianContext: 31_500,
          peakContext: 33_000,
          peakRound: 2,
          lastContext: 33_000,
          missCount: 0
        }
      },
      {
        ...agBase,
        id: 'bot-ag-clean',
        folder: 'bot-ag-clean',
        name: 'Team lead-Limpo',
        chatTelemetryAvailable: true,
        chatTokens: undefined,
        chatRounds: undefined
      },
      {
        ...agBase,
        id: 'bot-ag-missing',
        folder: 'bot-ag-missing',
        name: 'Team lead-Sem',
        chatTelemetryAvailable: false,
        chatTokens: undefined,
        chatRounds: undefined
      }
    )
  }
  const dom = createPanelDom(snapshot)
  try {
    await import('./panel-frame.ts')
    dom.drawer.dispatch('click', {
      target: new MockElement({ dataset: { execView: 'list' } }),
      stopPropagation: () => undefined
    })
    for (let turn = 0; turn < 5 && !dom.root.innerHTML.includes('gate-card'); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.match(
      dom.root.innerHTML,
      /<div class="gate-card"[^>]*data-open-item="[^"]+"[^>]*role="button" tabindex="0">/
    )
    assert.match(
      dom.root.innerHTML,
      /<div class="pipe-row[^"]*" data-open-item="[^"]+" role="button" tabindex="0"/
    )
    // Item 160: Home ociosa com workers ativos nasce recolhida; expandir restaura tokens/gráfico/anel.
    assert.ok(dom.root.innerHTML.includes('▸ Home (ociosa)'))
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { botHomeCollapseToggle: 'bot-teste' } })
    })
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { botChartToggle: 'bot-teste' } })
    })
    // Card Opção B: pílula de tokens com separadores, ctx por % do teto real, barra fina e mini barras.
    assert.ok(dom.root.innerHTML.includes('↑ 1,30M'))
    assert.ok(dom.root.innerHTML.includes('↻ 43,96M'))
    assert.ok(dom.root.innerHTML.includes('↓ 62,2k'))
    assert.ok(dom.root.innerHTML.includes('Tokens acumulados da sessão Home atual · 184 rodadas'))
    assert.ok(dom.root.innerHTML.includes('372,2k / 1M · 37%'))
    assert.ok(dom.root.innerHTML.includes('ctx-pill ctx-tone-green'))
    assert.equal(dom.root.innerHTML.includes('bot-hbar'), false)
    assert.equal(dom.root.innerHTML.includes('>última rodada<'), false)
    assert.equal(dom.root.innerHTML.includes('data-lbl='), false)
    assert.ok(dom.root.innerHTML.includes('bot-chart-area'))
    assert.equal(dom.root.innerHTML.includes('escala comum'), false)
    assert.equal(dom.root.innerHTML.includes('bot-ref-line'), false)
    assert.ok(dom.root.innerHTML.includes('bot-seg-base'))
    assert.ok(dom.root.innerHTML.includes('bot-seg-delta'))
    assert.ok(dom.root.innerHTML.includes('Home · 184 rodadas'))
    assert.equal(dom.root.innerHTML.includes('sessão #184'), false)
    assert.ok(dom.root.innerHTML.includes('med 264,6k'))
    assert.ok(dom.root.innerHTML.includes('pico 376,1k (38%)'))
    assert.ok(dom.root.innerHTML.includes('últimas 2 rodadas'))
    assert.ok(dom.root.innerHTML.includes('>base<'))
    assert.ok(dom.root.innerHTML.includes('+Δ novo'))
    assert.equal(dom.root.innerHTML.includes('alerta 250k'), false)
    assert.equal(dom.root.innerHTML.includes('250k'), false)
    assert.equal(dom.root.innerHTML.includes('CTX PADRÃO'), false)
    assert.equal(dom.root.innerHTML.includes('data-context-limit'), false)
    assert.equal(dom.root.innerHTML.includes('ctx-recycle'), false)
    assert.equal(dom.root.innerHTML.includes('reciclar'), false)
    assert.ok(dom.root.innerHTML.includes('2 itens'))

    // Item 187: Home ociosa de bot inativo nasce recolhida; expandir restaura anel/ctx e o toggle do gráfico.
    assert.ok(dom.root.innerHTML.includes('▸ Home (ociosa) · 69% · 138,0k / 200k · 24 rodadas'))
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { botHomeCollapseToggle: 'bot-200k' } })
    })
    // Modelo com teto real 200k: teto exibido no ctx, sem pílula duplicada "janela real".
    assert.ok(dom.root.innerHTML.includes('138,0k / 200k · 69%'))
    assert.ok(dom.root.innerHTML.includes('ctx-pill ctx-tone-orange'))
    assert.equal(dom.root.innerHTML.includes('bot-hbar'), false)
    assert.equal(dom.root.innerHTML.includes('69% de 200k</span>'), false)
    assert.equal(dom.root.innerHTML.includes('janela real'), false)
    assert.equal(dom.root.innerHTML.includes('model-cap'), false)
    assert.equal(dom.root.innerHTML.includes('data-lbl="150k"'), false)
    assert.equal(dom.root.innerHTML.includes('style="left:75.0%"'), false)
    assert.equal(dom.root.innerHTML.includes('width:69.0%'), false)
    // Bot ocioso: gráfico recolhido por padrão; clique no toggle expande e preserva o estado.
    assert.equal(dom.root.innerHTML.includes('data-bot-chart-toggle="bot-200k"'), true)
    assert.equal(dom.root.innerHTML.includes('↑ 184,2k'), false)
    assert.equal(dom.root.innerHTML.includes('↻ 2,04M'), false)
    assert.equal(dom.root.innerHTML.includes('↓ 19,8k'), false)
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { botChartToggle: 'bot-200k' } })
    })
    assert.ok(dom.root.innerHTML.includes('Home · 24 rodadas'))
    assert.ok(dom.root.innerHTML.includes('↑ 184,2k'))
    assert.ok(dom.root.innerHTML.includes('↻ 2,04M'))
    assert.ok(dom.root.innerHTML.includes('↓ 19,8k'))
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
    // Pós-/clear (PR #11): Home limpo no topo mesmo com worker ativo abaixo, que mantém sua pílula isolada.
    assert.ok(dom.root.innerHTML.includes('ctx 100,0k · 10% · 5r'))
    assert.ok(dom.root.innerHTML.includes('Home · há 30m (inativa)'))
    assert.equal(dom.root.innerHTML.includes('há 30 min'), false)
    assert.ok(dom.root.innerHTML.includes('⚡ 6 workers ativos'))
    assert.equal(dom.root.innerHTML.includes('bot-recency-live'), false)
    assert.equal(dom.root.innerHTML.includes('ativo agora'), false)
    assert.ok(dom.root.innerHTML.includes('BRT'))

    // Antigravity com transcript local: mesmo visual/métricas do OpenCode (teto real e faixas de cor).
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { botHomeCollapseToggle: 'bot-ag-metrics' } })
    })
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { botChartToggle: 'bot-ag-metrics' } })
    })
    assert.ok(dom.root.innerHTML.includes('↑ 33,0k'))
    assert.ok(dom.root.innerHTML.includes('↻ 30,0k'))
    assert.ok(dom.root.innerHTML.includes('↓ 300'))
    assert.ok(dom.root.innerHTML.includes('33,0k / 1,05M · 3,1%'))
    assert.ok(dom.root.innerHTML.includes('Home · 2 rodadas'))
    assert.ok(dom.root.innerHTML.includes('med 31,5k'))
    assert.ok(dom.root.innerHTML.includes('pico 33,0k (3,1%)'))
    const agMetricsCard = dom.root.innerHTML.slice(
      dom.root.innerHTML.indexOf('data-bot-card="bot-ag-metrics"'),
      dom.root.innerHTML.indexOf('data-bot-card="bot-ag-clean"')
    )
    assert.ok(agMetricsCard.includes('ctx-pill ctx-tone-green'))
    assert.equal(agMetricsCard.includes('bot-hbar'), false)
    assert.ok(agMetricsCard.includes('bot-chart-area'))
    const agCleanCard = dom.root.innerHTML.slice(
      dom.root.innerHTML.indexOf('data-bot-card="bot-ag-clean"'),
      dom.root.innerHTML.indexOf('data-bot-card="bot-ag-missing"')
    )
    assert.ok(agCleanCard.includes('data-idle-compact="1"'))
    assert.ok(agCleanCard.includes('Team lead-Limpo'))
    assert.equal(agCleanCard.includes('Home ↗'), false)
    assert.ok(agCleanCard.includes('class="bot-name pa-name bot-home-name"'))
    assert.ok(agCleanCard.includes('data-open-bot="bot-ag-clean"'))
    const agMissingCard = dom.root.innerHTML.slice(
      dom.root.innerHTML.indexOf('data-bot-card="bot-ag-missing"')
    )
    assert.ok(agMissingCard.includes('Antigravity · sem telemetria local'))

    // Item 113/121: topo fixo no Home + subcards com métricas isoladas e dropdown integrado (Opção A).
    const botTesteCard = dom.root.innerHTML.slice(
      dom.root.innerHTML.indexOf('data-bot-card="bot-teste"'),
      dom.root.innerHTML.indexOf('data-bot-card="bot-200k"')
    )
    assert.equal(botTesteCard.includes('Somente Home'), false, 'com workers/chats paralelos não exibe Somente Home')
    assert.ok(botTesteCard.includes('⚡ 6 workers ativos'))
    assert.equal(botTesteCard.includes('bot-scope-count'), false)
    assert.equal(botTesteCard.includes('ativo agora'), false)
    assert.ok(botTesteCard.includes('data-thread-key="session:bot-teste:chat-handoff"'))
    const bot200kCard = dom.root.innerHTML.slice(
      dom.root.innerHTML.indexOf('data-bot-card="bot-200k"'),
      dom.root.innerHTML.indexOf('data-bot-card="bot-antigravity"')
    )
    assert.equal(bot200kCard.includes('Somente Home'), false, 'sem subcards paralelos não exibe Somente Home')
    // Opção B (item 132): pílula do bot mostra só o modelo; provedor · modelo completo fica no tooltip.
    assert.ok(botTesteCard.includes('<span class="bot-provider-label">modelo-ficticio</span>'))
    assert.ok(botTesteCard.includes('Provedor e modelo selecionados agora no chat Home: OpenCode Go · modelo-ficticio'))
    assert.equal(botTesteCard.includes('<span class="bot-provider-label">OpenCode Go · modelo-ficticio</span>'), false)
    assert.equal(botTesteCard.includes('class="pill eff-'), false, 'bot sem esforço não exibe pílula de esforço')
    assert.ok(bot200kCard.includes('<span class="bot-provider-label">claude-haiku-4-5</span>'))
    assert.ok(bot200kCard.includes('Provedor e modelo selecionados agora no chat Home: OpenCode · claude-haiku-4-5'))
    const agCardStart = dom.root.innerHTML.indexOf('data-bot-card="bot-antigravity"')
    const agCardNext = dom.root.innerHTML.indexOf('data-bot-card="', agCardStart + 10)
    const botAntigravityCard = dom.root.innerHTML.slice(
      agCardStart,
      agCardNext > agCardStart ? agCardNext : dom.root.innerHTML.length
    )
    assert.ok(botAntigravityCard.includes('<span class="bot-provider-label">gemini-4-neon</span>'))
    assert.ok(botAntigravityCard.includes('Provedor e modelo selecionados agora no chat Home: Antigravity · gemini-4-neon'))
    // Esforço permanece em pílula separada e compacta na linha do worker, ao lado do rótulo do modelo.
    assert.ok(
      dom.root.innerHTML.includes(
        '<span class="thread-model is-default" title="Modelo real: OpenCode Go · deepseek-v4.1-flash">v4.1 Flash</span><span class="mini-neutral" title="Esforço: MAX">MAX</span>'
      )
    )
    assert.equal(dom.root.innerHTML.includes('title="Esforço: HIGH">HIGH</span>'), false)
    assert.ok(dom.root.innerHTML.includes('Chat de handoff do item 112'))
    assert.ok(dom.root.innerHTML.includes('class="pill metrics-dd-btn ctx-pill ctx-tone-green" data-toggle-thread-chart="ctx_iso_worker" aria-expanded="false"'))
    assert.ok(dom.root.innerHTML.includes('ctx 275,0k · 28% · 64r'))
    assert.ok(dom.root.innerHTML.includes('⚠ 2×'))
    assert.ok(dom.root.innerHTML.includes('ctx 5% · 3r'))
    assert.ok(dom.root.innerHTML.includes('ctx-tone-green" data-toggle-thread-chart="ctx_iso_green_edge"'))
    assert.ok(dom.root.innerHTML.includes('ctx 450,0k · 45% · 12r'))
    assert.ok(dom.root.innerHTML.includes('ctx-tone-yellow" data-toggle-thread-chart="ctx_iso_yellow"'))
    assert.ok(dom.root.innerHTML.includes('ctx 600,0k · 60% · 12r'))
    assert.ok(dom.root.innerHTML.includes('ctx-tone-orange" data-toggle-thread-chart="ctx_iso_orange"'))
    assert.ok(dom.root.innerHTML.includes('ctx 900,0k · 90% · 12r'))
    assert.ok(dom.root.innerHTML.includes('ctx-tone-red" data-toggle-thread-chart="ctx_iso_red"'))
    assert.ok(dom.root.innerHTML.includes('ctx 950,0k · 95% · 12r'))
    assert.equal(dom.root.innerHTML.includes('worker-telemetry'), false)
    assert.equal(
      /metrics-dd-btn[^>]*data-toggle-thread-chart="ctx_iso_remote"/.test(dom.root.innerHTML),
      false,
      'worker remoto SSH sem telemetria local não pode exibir pílula ctx falsa'
    )
    assert.equal(dom.root.innerHTML.includes('data-thread-chart-toggle'), false)
    assert.equal(dom.root.innerHTML.includes('▸ Gráfico'), false)

    // Subcard de worker sem caret órfão na L1 e sem container vazio inferior.
    let html = dom.root.innerHTML
    assert.equal(html.includes('data-toggle-thread="ctx_iso_worker"'), false)
    assert.equal(html.includes('thread-body:ctx_iso_worker'), false)
    assert.equal(html.includes('worker-telemetry'), false)
    assert.equal(html.includes('thread-chart-panel'), false)
    assert.equal(html.includes('data-thread-chart-panel'), false)
    assert.equal(html.includes('Gráfico</button>'), false)

    // Pílula ctx é o gatilho único do Gráfico + faixa completa de telemetria no cabeçalho interno.
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { toggleThreadChart: 'ctx_iso_worker' } })
    })
    html = dom.root.innerHTML
    assert.ok(html.includes('thread-chart-panel'))
    assert.ok(html.includes('data-thread-chart-panel="ctx_iso_worker"'))
    assert.ok(html.includes('data-toggle-thread-chart="ctx_iso_worker" aria-expanded="true"'))
    assert.ok(html.includes('275,0k / 1M · 28%'))
    assert.ok(html.includes('↑ 275,0k'))
    assert.ok(html.includes('↻ 6,34M'))
    assert.ok(html.includes('↓ 16,1k'))
    assert.ok(html.includes('⚠ 2× cache miss'))
    const panelStart = html.indexOf('data-thread-chart-panel="ctx_iso_worker"')
    const panelEnd = html.indexOf('thread-body:ctx_iso_worker', panelStart)
    const panel = html.slice(panelStart, panelEnd > panelStart ? panelEnd : undefined)
    assert.ok(panel.includes('275,0k / 1M · 28%'))
    assert.ok(panel.includes('thread-chart-telemetry'))
    assert.ok(panel.indexOf('thread-chart-telemetry') < panel.indexOf('bot-chart-area'))
    assert.equal(html.includes('worker-telemetry'), false)
    assert.ok(html.includes('bot-chart-area'))
    assert.equal(html.includes('Worker #4 · 64 rodadas'), false)
    assert.ok(html.includes('64 rodadas</strong> · med '))
    assert.ok(html.includes('últimas 3 rodadas'))
    assert.equal(html.includes('bot-hbar'), false)
    assert.equal(html.includes('>última rodada<'), false)
    assert.ok(html.includes('bot-seg-miss'))
    assert.ok(html.includes('bot-seg-base'))
    assert.ok(html.includes('title="Worker #4 · R64'))
    assert.ok(html.includes('data-copy-dispatch-id="ctx_iso_worker"'))
    assert.ok(html.includes('title="Copiar ID técnico: ctx_iso_worker"'))
    assert.ok(html.includes('class="thread-worker-name bot-worker-sub-tag"'))
    assert.ok(html.includes('class="thread-legend"'))
    assert.ok(html.includes('🌿 <span class="thread-ws-name">'))
    assert.equal(html.includes('Workspace:'), false)
    assert.ok(html.includes('thread-open-arrow'))
    assert.equal(html.includes('<span class="k">Tarefa</span>'), false)
    assert.equal(html.includes('>ctx_iso_worker</code>'), false)
    assert.equal(html.includes('<span class="k">Execução</span>'), false)
    assert.equal(html.includes('worker-miss-badge'), false)

    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { toggleThreadChart: 'ctx_iso_worker' } })
    })
    html = dom.root.innerHTML
    assert.equal(html.includes('worker-telemetry'), false)
    assert.equal(html.includes('thread-chart-panel'), false)
    assert.equal(html.includes('Worker #4 · 64 rodadas'), false)
    assert.ok(html.includes('aria-expanded="false"'))
    assert.ok(html.includes('worker-miss-badge'))

    // Chat de handoff: métricas isoladas do chat (nunca do Home/worker), sem Detalhes/Retorno.
    dom.root.dispatch('click', {
      target: new MockElement({
        dataset: { toggleThreadChart: 'session:bot-teste:chat-handoff' }
      })
    })
    html = dom.root.innerHTML
    assert.ok(html.includes('thread-chart-panel'))
    assert.ok(
      html.includes(
        'data-toggle-thread-chart="session:bot-teste:chat-handoff" aria-expanded="true"'
      )
    )
    assert.ok(html.includes('bot-chart-area'))
    assert.equal(html.includes('worker-telemetry'), false)
    assert.equal(html.includes('Chat · 3 rodadas'), false)
    assert.ok(html.includes('3 rodadas</strong> · med '))
    assert.equal(html.includes('últimas 3 rodadas'), false, 'total 3 <= 16 não repete últimas N')
    assert.ok(html.includes('50,9k / 1M · 5,1%'))
    assert.ok(html.includes('↑ 49,2k'))
    assert.ok(html.includes('↻ 76,8k'))
    assert.ok(html.includes('↓ 456'))
    assert.ok(html.includes('Chat de handoff do item 112'))
    assert.equal(html.includes('thread-session-toggle'), false)
    assert.equal(html.includes('thread-session-details'), false)
    assert.equal(html.includes('thread-session-extra'), false)
    assert.equal(html.includes('thread-body:session:bot-teste:chat-handoff'), false)
    assert.equal(html.includes('<span class="k">Pedido</span>'), false)
    assert.equal(html.includes('pedido-mail'), false)
    assert.equal(html.includes('pedido-text'), false)
    assert.equal(html.includes('▸ Detalhes'), false)
    assert.equal(html.includes('▸ Retorno'), false)
    assert.equal(html.includes('Workspace:'), false)
    assert.equal(html.includes('Worker #4 · 64 rodadas'), false)
    dom.root.dispatch('click', {
      target: new MockElement({
        dataset: { toggleThreadChart: 'session:bot-teste:chat-handoff' }
      })
    })
    assert.equal(dom.root.innerHTML.includes('worker-telemetry'), false)

    // Worker remoto SSH sem telemetria local: chevron abre só os detalhes operacionais.
    const toggleRemote = new MockElement({ dataset: { toggleThread: 'ctx_iso_remote' } })
    dom.root.dispatch('click', { target: toggleRemote })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-copy-dispatch-id="ctx_iso_remote"'))
    assert.ok(html.includes('Worker remoto SSH sem telemetria local'))
    assert.equal(html.includes('worker-telemetry'), false)
    assert.equal(html.includes('ctx 950,0k'), true)
    dom.root.dispatch('click', { target: toggleRemote })
    assert.equal(dom.root.innerHTML.includes('data-copy-dispatch-id="ctx_iso_remote"'), true)
    assert.ok(dom.root.innerHTML.includes('thread-legend:ctx_iso_remote'))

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
    // Linha do worker no Drawer: ♻ + contagem de rodadas, barras e mediana/pico coloridos (teto padrão 1M).
    assert.ok(dom.drawer.innerHTML.includes('↑362,2k ♻43,29M ↓78,5k · 114 rodadas'))
    assert.ok(dom.drawer.innerHTML.includes('exec-rounds'))
    assert.ok(dom.drawer.innerHTML.includes('rounds-bars worker'))
    assert.ok(dom.drawer.innerHTML.includes('mediana'))
    assert.ok(dom.drawer.innerHTML.includes('421,4k'))
    assert.ok(dom.drawer.innerHTML.includes('532,9k · 53%'))
    assert.ok(dom.drawer.innerHTML.includes('atenção'))
    // Worker stop_unknown sem completed_at só em usage.dispatches (fora de timelineNodes):
    // aparece na lista sem duplicar o worker que está nos dois, com tempo "—" e parciais.
    assert.ok(dom.drawer.innerHTML.includes('<span class="k">Execuções</span>'))
    assert.ok(dom.drawer.innerHTML.includes('Workers (2)'))
    assert.ok(dom.drawer.innerHTML.includes('2 worker(s)'))
    assert.ok(dom.drawer.innerHTML.includes('1 sem fim registrado (não soma tempo)'))
    assert.ok(dom.drawer.innerHTML.includes('data-copy-dispatch-id="ctx_sem_fim"'))
    assert.ok(dom.drawer.innerHTML.includes('title="Copiar ID técnico: ctx_sem_fim"'))
    assert.equal((dom.drawer.innerHTML.match(/data-copy-dispatch-id="ctx_ficticio"/g) ?? []).length, 1)
    assert.equal((dom.drawer.innerHTML.match(/data-copy-dispatch-id="ctx_sem_fim"/g) ?? []).length, 1)
    assert.ok(dom.drawer.innerHTML.includes('Worker #1'))
    assert.ok(dom.drawer.innerHTML.includes('Worker #2'))
    assert.equal(dom.drawer.innerHTML.includes('>ctx_sem_fim<'), false)
    assert.equal(dom.drawer.innerHTML.includes('>ctx_ficticio<'), false)
    assert.ok(dom.drawer.innerHTML.includes('class="exec-time is-dim"'))
    assert.equal(dom.drawer.innerHTML.includes('tokens-warn'), false)
    assert.ok(dom.drawer.innerHTML.includes('class="exec-tokens"'))
    const itemTokensRowStart = dom.drawer.innerHTML.indexOf('data-dom-key="prop:tokens:Tokens do item"')
    assert.ok(itemTokensRowStart >= 0)
    const itemTokensRowEnd = dom.drawer.innerHTML.indexOf('class="drawer-meta-cell', itemTokensRowStart + 1)
    const itemTokensRow = dom.drawer.innerHTML.slice(
      itemTokensRowStart,
      itemTokensRowEnd > itemTokensRowStart ? itemTokensRowEnd : undefined
    )
    assert.ok(itemTokensRow.includes('class="exec-tokens"'))
    assert.ok(itemTokensRow.includes('class="exec-token-seg"'))
    assert.ok(itemTokensRow.includes('↑ 362,2k'))
    assert.ok(itemTokensRow.includes('↓ 78,5k'))
    assert.ok(itemTokensRow.includes('class="exec-token-sep"'))
    assert.ok(itemTokensRow.replace(/<[^>]*>/g, '').includes('↑ 362,2k · ↓ 78,5k'))
    assert.equal(/(\d|k|M)[↓↻]/.test(itemTokensRow.replace(/<[^>]*>/g, '')), false)
    assert.ok(itemTokensRow.includes('class="pill usage-partial"'))
    assert.ok(itemTokensRow.includes('>parcial<'))
    assert.equal(itemTokensRow.includes('usage-tokens'), false)
    assert.equal(itemTokensRow.includes('is-partial'), false)
    assert.equal(itemTokensRow.includes('tokens-warn'), false)
    assert.ok(dom.drawer.innerHTML.includes('↑946,0k ♻14,26M ↓19,0k · 34 rodadas'))
    assert.ok(dom.drawer.innerHTML.includes('451,2k'))
    assert.ok(dom.drawer.innerHTML.includes('495,0k · 50%'))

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

    // Sem item vinculado nos workers ativos deste fixture: nenhum título clicável/pílula inventado.
    assert.equal(dom.root.innerHTML.includes('thread-item-badge'), false)
    assert.equal(dom.root.innerHTML.includes('thread-item-link'), false)
    assert.equal(dom.root.innerHTML.includes('thread-review-status'), false)

    // Preservação de UI aberta em ciclos de snapshot:refresh (drawer + dropdown + badges).
    const openPipe = new MockElement({ dataset: { openItem: pipeKey } })
    dom.root.dispatch('click', { target: openPipe })
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { toggleThreadChart: 'ctx_iso_worker' } })
    })
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.root.innerHTML.includes('class="thread-chart-panel"'))
    assert.equal(dom.root.innerHTML.includes('class="worker-telemetry"'), false)
    assert.ok(
      dom.root.innerHTML.includes('data-toggle-thread-chart="ctx_iso_worker" aria-expanded="true"')
    )

    const refreshed = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    refreshed.revision = (refreshed.revision ?? 0) + 1
    const refreshedItem = refreshed.items.find((entry) => entry.number === 2)
    assert.ok(refreshedItem)
    refreshedItem.title = 'Item atualizado ao vivo'
    refreshedItem.status = 'reviewing'
    refreshedItem.currentStage = 'auditor'
    const refreshedWorker = refreshed.bots
      .find((entry) => entry.id === 'bot-teste')
      ?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_iso_worker')
    assert.ok(refreshedWorker)
    refreshedWorker.itemNumber = 2
    refreshedWorker.itemTitle = refreshedItem.title
    dom.emitPluginEvent('snapshot', refreshed)

    assert.equal(dom.drawer.hidden, false, 'drawer precisa continuar aberto após snapshot:refresh')
    assert.ok(dom.drawer.innerHTML.includes('Item atualizado ao vivo'))
    assert.ok(dom.drawer.innerHTML.includes('Revisando'))
    assert.ok(dom.root.innerHTML.includes('class="thread-chart-panel"'))
    assert.equal(dom.root.innerHTML.includes('class="worker-telemetry"'), false)
    assert.ok(
      dom.root.innerHTML.includes('data-toggle-thread-chart="ctx_iso_worker" aria-expanded="true"'),
      'painel do gráfico aberto precisa sobreviver ao refresh'
    )
    assert.ok(dom.root.innerHTML.includes('class="mini-btn thread-item-link" data-open-item="'))
    assert.ok(dom.root.innerHTML.includes('class="thread-title thread-title-link"'))
    assert.equal(dom.root.innerHTML.includes('thread-item-badge'), false)
    assert.ok(dom.root.innerHTML.includes('Item #2 · Revisando'))
    assert.equal(
      dom.root.innerHTML.includes('thread-review-status'),
      false,
      'worker executando ativamente não mostra pílula de status do item no título'
    )
    assert.ok(dom.root.innerHTML.includes('Worker #3'))
    assert.ok(dom.root.innerHTML.includes('data-copy-dispatch-id="ctx_iso_worker"'))
    assert.ok(dom.root.innerHTML.includes('title="Copiar ID técnico: ctx_iso_worker"'))
    assert.equal(dom.root.innerHTML.includes('>ctx_iso_worker</code>'), false)
    assert.equal(dom.root.innerHTML.includes('id="tac-sys-popover"'), false)

    const refreshed2 = JSON.parse(JSON.stringify(refreshed)) as TelemetrySnapshot
    refreshed2.revision = refreshed.revision + 1
    const refreshedItem2 = refreshed2.items.find((entry) => entry.number === 2)
    assert.ok(refreshedItem2)
    refreshedItem2.title = 'Item atualizado 2'
    refreshedItem2.status = 'done'
    refreshedItem2.linkedPrState = 'merged'
    dom.emitPluginEvent('snapshot', refreshed2)
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.innerHTML.includes('Item atualizado 2'))
    assert.equal(dom.root.innerHTML.includes('data-toggle-thread="ctx_iso_worker"'), false)
    assert.ok(dom.root.innerHTML.includes('Item #2 · Concluído'))
    assert.equal(
      dom.root.innerHTML.includes('✓ Aprovado'),
      false,
      'worker executando ativamente mantém o status do item só no tooltip do título clicável'
    )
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
