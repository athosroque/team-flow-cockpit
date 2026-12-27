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

export class MockElement {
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

export function createPanelDom(initialSnapshot: TelemetrySnapshot): {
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

export function dispatchDocumentEvent(
  listeners: Map<string, MockListener[]>,
  type: string,
  event: any
): void {
  for (const listener of [...(listeners.get(type) ?? [])]) listener(event)
}

export function panelSnapshot(): TelemetrySnapshot {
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
