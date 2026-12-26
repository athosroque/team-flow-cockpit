import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { morphElement } from './data/dom-patch'
import type {
  BotNode,
  RecentNonHomeChat,
  SessionTaskChecklist,
  TaskChecklistStepStatus,
  TelemetrySnapshot,
  WorkerExecution
} from './types'
import { botCard } from './panel/bot-card'
import { chatParentBarHtml } from './panel/chat-parent'
import { initPanelState, panelState } from './panel/state'

const NOW = Date.now() + 3_600_000

function checklist(
  steps: ReadonlyArray<readonly [string, TaskChecklistStepStatus]>,
  overrides: Partial<SessionTaskChecklist> = {}
): SessionTaskChecklist {
  const normalized = steps.map(([title, status]) => ({ title, status }))
  return {
    done: normalized.filter((step) => step.status === 'done').length,
    total: normalized.length,
    currentTitle: normalized.find((step) => step.status === 'in_progress')?.title,
    steps: normalized,
    ...overrides
  }
}

function makeBot(overrides: Partial<BotNode> & { id: string; name: string }): BotNode {
  return {
    folder: overrides.id,
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode',
    rawAgent: 'opencode',
    liveProvider: 'opencode',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'fallback', src: null },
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

function worker(
  botId: string,
  dispatchId: string,
  overrides: Partial<WorkerExecution> = {}
): WorkerExecution {
  return {
    dispatchId,
    taskId: `task-${dispatchId}`,
    parentBotId: botId,
    parentBotName: 'Orca-Dev',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: `ws-${dispatchId}`,
    workspaceLabel: `ws-${dispatchId}`,
    state: 'working',
    startedAtMs: NOW - 60_000,
    kind: 'worker',
    title: `Worker ${dispatchId}`,
    fullTitle: `Worker ${dispatchId}`,
    ...overrides
  }
}

function recentChat(overrides: Partial<RecentNonHomeChat> = {}): RecentNonHomeChat {
  return {
    sessionId: 'chat-parent-179',
    chatId: 'chat-parent-179',
    title: 'Team lead: Revisar item 179',
    hostId: 'local',
    contextPct: 5,
    roundsCount: 2,
    activityAtMs: NOW - 60_000,
    lastActivityAtMs: NOW - 60_000,
    isActive: true,
    isRunning: true,
    status: 'active',
    ...overrides
  }
}

function snapshot(bots: BotNode[]): TelemetrySnapshot {
  return {
    generatedAtMs: NOW,
    revision: 179,
    bots,
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function withPanel<T>(snap: TelemetrySnapshot, run: () => T): T {
  const previous = new Map<string, unknown>()
  const bindings = ['document', 'window', 'localStorage'] as const
  for (const key of bindings) previous.set(key, (globalThis as Record<string, unknown>)[key])
  const storage = new Map<string, string>()
  ;(globalThis as Record<string, unknown>).document = {
    getElementById: () => null,
    createElement: () => ({})
  }
  ;(globalThis as Record<string, unknown>).window = {
    location: { search: '' },
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }
  ;(globalThis as Record<string, unknown>).localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    },
    removeItem: (key: string) => {
      storage.delete(key)
    }
  }
  try {
    initPanelState()
    panelState.snapshot = snap
    return run()
  } finally {
    for (const key of bindings) {
      const value = previous.get(key)
      if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
      else (globalThis as Record<string, unknown>)[key] = value
    }
  }
}

interface FakeAttr {
  name: string
  value: string
}

class FakeElement {
  tagName: string
  childNodes: FakeElement[] = []
  private attrs = new Map<string, string>()

  constructor(tagName: string, attrs: Record<string, string> = {}) {
    this.tagName = tagName.toUpperCase()
    for (const [name, value] of Object.entries(attrs)) this.attrs.set(name, value)
  }

  get attributes(): FakeAttr[] {
    return Array.from(this.attrs, ([name, value]) => ({ name, value }))
  }

  get firstChild(): FakeElement | null {
    return this.childNodes[0] ?? null
  }

  get nextSibling(): FakeElement | null {
    return null
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name)
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, String(value))
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name)
  }

  insertBefore(): void {
    return undefined
  }

  removeChild(): void {
    return undefined
  }
}

function openingDetailsTag(html: string, key: string): string {
  const re = new RegExp(`<details\\b[^>]*data-dom-key="chat-parent-tasks:${key}"[^>]*>`)
  const match = re.exec(html)
  assert.ok(match, `details de ${key} deveria existir`)
  return match![0]
}

function attrsFromTag(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const match of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)="([^"]*)"/g)) {
    attrs[match[1]] = match[2]
  }
  return attrs
}

test('Item 179 Onda 2B: Handoff roxo com sessionTasks e 2 workers mostra Tarefas na barra-pai sem duplicar abaixo', () => {
  const chatId = 'chat-parent-179'
  const session = worker('bot-orca-dev', `session:bot-orca-dev:${chatId}`, {
    kind: 'session',
    parentBotName: 'Orca-Dev',
    chatId,
    title: 'Team lead: Revisar item 179',
    fullTitle: 'Team lead: Revisar item 179',
    tasks: checklist([
      ['Ler spec', 'done'],
      ['Executar Onda 2B', 'in_progress'],
      ['Reportar entrega', 'pending']
    ])
  })
  const childA = worker('bot-orca-dev', 'ctx_child_179_a', { creatorSessionId: chatId })
  const childB = worker('bot-orca-dev', 'ctx_child_179_b', { creatorSessionId: chatId })
  const lead = makeBot({ id: 'bot-team-lead', name: 'Team lead', liveState: 'idle' })
  const orcaDev = makeBot({
    id: 'bot-orca-dev',
    name: 'Orca-Dev',
    liveState: 'working',
    activeWorkers: [session, childA, childB],
    recentNonHomeChat: recentChat({ sessionId: chatId, chatId })
  })
  const html = withPanel(snapshot([lead, orcaDev]), () => botCard(orcaDev, false, false))
  const cardStart = html.indexOf('data-bot-card="bot-orca-dev"')
  const card = html.slice(html.lastIndexOf('<div', cardStart))
  const barPos = card.indexOf('bot-chat-parent-handoff')
  const detailsPos = card.indexOf(`data-chat-parent-tasks="${chatId}"`)
  const childrenPos = card.indexOf(`data-chat-children="${session.dispatchId}"`)
  assert.ok(barPos >= 0)
  assert.ok(detailsPos > barPos && detailsPos < childrenPos)
  assert.ok(childrenPos > barPos)
  assert.ok(card.includes(`<details class="bot-chat-parent-tasks" data-chat-parent-tasks="${chatId}" data-chat-parent-tasks-kind="handoff"`))
  assert.ok(card.includes('<span class="bot-chat-parent-tasks-label">Tarefas</span>'))
  assert.ok(card.includes('Executar Onda 2B'))
  assert.ok(card.includes('<span class="bot-chat-parent-tasks-count">1/3</span>'))
  assert.equal((card.match(/data-chat-child="/g) ?? []).length, 2)
  assert.equal(card.includes(`data-task-checklist-slot="worker:session:bot-orca-dev:${chatId}"`), false)
  assert.equal(card.includes('bot-chat-tasks-aligned'), false)
  assert.equal((card.match(/data-chat-parent-tasks="/g) ?? []).length, 1)
  assert.equal(card.includes('thread-tasks-toggle'), false)
})

test('Item 179 Onda 2B: Chat azul com tarefas aplica tema azul; chat-pai sem tarefas não renderiza rodapé interno', () => {
  const chatBot = makeBot({
    id: 'bot-chat-179',
    name: 'Chat Bot',
    liveState: 'working',
    recentNonHomeChat: recentChat({
      sessionId: 'chat-azul-179',
      chatId: 'chat-azul-179',
      title: 'Nova tarefa direta',
      isRunning: true,
      isActive: true,
      status: 'active',
      tasks: checklist([
        ['Preparar branch', 'in_progress'],
        ['Abrir PR', 'pending']
      ])
    })
  })
  const html = withPanel(snapshot([chatBot]), () => botCard(chatBot, false, false))
  assert.ok(html.includes('bot-chat-parent-chat'))
  assert.ok(html.includes('data-chat-parent-tasks="chat-azul-179"'))
  assert.ok(html.includes('data-chat-parent-tasks-kind="chat"'))
  assert.ok(html.includes('Preparar branch'))
  assert.ok(html.includes('<span class="bot-chat-parent-tasks-count">0/2</span>'))
  const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
  assert.ok(css.includes('rgba(167,139,250,.22)'))
  assert.ok(css.includes('rgba(96,165,250,.22)'))
  assert.ok(css.includes('.bot-chat-parent-tasks[data-chat-parent-tasks-kind="chat"]'))

  delete chatBot.recentNonHomeChat!.tasks
  const withoutTasks = withPanel(snapshot([chatBot]), () => botCard(chatBot, false, false))
  assert.ok(withoutTasks.includes('bot-chat-parent-chat'))
  assert.equal(withoutTasks.includes('bot-chat-parent-tasks'), false)
  assert.equal(withoutTasks.includes('data-chat-parent-tasks'), false)
  assert.equal(/<details\b[^>]*bot-chat-parent-tasks/.test(withoutTasks), false)
})

test('Item 179 Onda 2B: details keyed sobrevive ao refresh (dom-patch) e Tarefas da Home seguem intactas', () => {
  const chatBot = makeBot({
    id: 'bot-home-179',
    name: 'Home Bot',
    liveState: 'working',
    hasLocalTelemetry: false,
    homeTasks: checklist([
      ['Revisar Home', 'done'],
      ['Rodar checks', 'pending']
    ]),
    recentNonHomeChat: recentChat({
      sessionId: 'chat-refresh-179',
      chatId: 'chat-refresh-179',
      title: 'Chat azul refresh',
      isRunning: true,
      isActive: true,
      status: 'active',
      tasks: checklist([
        ['Etapa atual', 'in_progress'],
        ['Etapa final', 'pending']
      ])
    })
  })
  const html = withPanel(snapshot([chatBot]), () => {
    const rendered = botCard(chatBot, false, false)
    assert.ok(rendered.includes('data-task-checklist-slot="bot-home:bot-home-179"'))
    assert.ok(rendered.includes('data-task-checklist-key="bot-home:bot-home-179"'))
    assert.ok(rendered.includes('<span class="task-checklist-count">1/2</span>'))
    const tag = openingDetailsTag(rendered, 'chat-refresh-179')
    assert.equal(/\sopen(?:\s|=|>)/.test(tag), false)
    assert.ok(tag.includes('data-dom-key="chat-parent-tasks:chat-refresh-179"'))
    return rendered
  })
  assert.ok(html.includes('data-task-checklist-slot="bot-home:bot-home-179"'))
  const bar = chatParentBarHtml({
    locale: 'pt-BR',
    source: 'recent',
    kind: 'chat',
    origin: { matched: false, subject: 'Chat azul refresh', sentByLabel: '' },
    subject: 'Chat azul refresh',
    subjectFull: 'Chat azul refresh',
    chatKey: 'chat-refresh-179',
    tooltip: 'Abrir chat',
    metaLabel: '',
    metaTitle: '',
    timeText: '· agora',
    timeAtMs: NOW,
    timeTitle: 'Agora',
    domKey: 'recent-chat:chat-refresh-179'
  })
  const existing = new FakeElement('details', {
    ...attrsFromTag(openingDetailsTag(bar, 'chat-refresh-179')),
    open: ''
  })
  const incoming = new FakeElement('details', attrsFromTag(openingDetailsTag(bar, 'chat-refresh-179')))
  withPanel(snapshot([chatBot]), () => {
    morphElement(existing as unknown as Element, incoming as unknown as Element)
  })
  assert.equal(existing.hasAttribute('open'), true, 'details aberto pelo usuário deve sobreviver ao refresh')
  assert.equal(existing.getAttribute('data-chat-parent-tasks'), 'chat-refresh-179')
})
