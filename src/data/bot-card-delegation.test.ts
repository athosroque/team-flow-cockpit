// Item 160 — Melhoria 2 (Estilo 2A): delegação ativa do bot remetente para bots destino.
import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import type {
  BotNode,
  FlowEdge,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerExecution
} from '../types'
import { deriveBotCardActivity } from './bot-card-activity'
import {
  deriveBotActiveDelegations,
  MAX_VISIBLE_DELEGATION_TARGETS
} from './bot-card-delegation'
import { toJsonSnapshot } from './json-snapshot'
import { formatBrasiliaHourMinute, itemCompositeKey } from './view-helpers'

const NOW = 1_800_000_000_000
const HOUR = 3_600_000

function bot(overrides: Partial<BotNode> & { id: string; name: string }): BotNode {
  return {
    folder: overrides.id,
    roleLabel: 'Bot do time',
    agent: 'opencode',
    modelLabel: 'OpenCode Go · deepseek',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#475569',
    liveState: 'working',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    ...overrides
  }
}

function runWorker(
  dispatchId: string,
  overrides: Partial<WorkerExecution> & { parentBotId: string; parentBotName: string }
): WorkerExecution {
  return {
    dispatchId,
    taskId: `task-${dispatchId}`,
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek',
    host: 'Local',
    workspaceLabel: 'feat/item160',
    state: 'working',
    rawState: 'working',
    startedAtMs: NOW - 60_000,
    ...overrides
  }
}

function item(overrides: Partial<TaskFlowItem> & { number: number }): TaskFlowItem {
  return {
    title: `Item ${overrides.number}`,
    ownerBotId: 'bot-lead',
    ownerBotName: 'Team lead',
    currentStage: 'autor',
    nextStepLabel: 'Worker executando',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: NOW - 10_000,
    ...overrides
  }
}

function edge(overrides: Partial<FlowEdge> & { id: string }): FlowEdge {
  return {
    fromBotId: 'bot-lead',
    toBotId: 'bot-dev',
    kind: 'handoff',
    active: true,
    label: 'Autor',
    ...overrides
  }
}

function snapshot(
  bots: BotNode[],
  items: TaskFlowItem[] = [],
  edges: FlowEdge[] = []
): TelemetrySnapshot {
  return {
    generatedAtMs: NOW,
    revision: 1,
    bots,
    sessionBots: {},
    items,
    edges,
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

function recentChat(overrides: Partial<NonNullable<BotNode['recentNonHomeChat']>> = {}): NonNullable<BotNode['recentNonHomeChat']> {
  return {
    sessionId: 'chat-handoff',
    chatId: 'chat-handoff',
    title: 'Team lead: Revisar card do bot',
    roundsCount: 1,
    isActive: true,
    isRunning: true,
    status: 'active',
    activityAtMs: NOW - 120_000,
    lastActivityAtMs: NOW - 120_000,
    ...overrides
  }
}

test('Melhoria 2: Team lead delegou Item #160 para Orca-Dev com 1 worker rodando → alvo verde saudável e dropdown com Item #160 e sub-linha viva', () => {
  const lead = bot({
    id: 'bot-lead',
    name: 'Team lead',
    folder: 'team-lead',
    hostId: 'local',
    accentHex: '#0f766e'
  })
  const dev = bot({
    id: 'bot-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    hostId: 'local',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/D1.svg' },
    accentHex: '#0284c7',
    activeWorkers: [
      runWorker('ctx_160', {
        parentBotId: 'bot-dev',
        parentBotName: 'Orca-Dev',
        itemNumber: 160,
        title: 'Corrigir card do bot',
        startedAtMs: NOW - 102_000
      })
    ]
  })
  const item160 = item({
    number: 160,
    title: 'Card do bot: visibilidade e recolhimento',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Team lead',
    assigneeBotName: 'Orca-Dev',
    status: 'in-progress',
    currentStage: 'autor'
  })
  const snap = snapshot(
    [lead, dev],
    [item160],
    [
      edge({ id: 'stage:local:bot-lead:160:autor', fromBotId: 'bot-lead', toBotId: 'bot-dev', itemNumber: 160, label: 'Autor' }),
      edge({
        id: 'worker:ctx_160',
        fromBotId: 'bot-lead',
        toBotId: 'bot-dev',
        itemNumber: 160,
        kind: 'worker-delegation',
        active: true,
        label: 'ctx_160 · Local'
      })
    ]
  )
  const result = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snap,
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(result.hasActiveDelegation, true)
  assert.equal(result.bannerPrefixText, 'Em execução via')
  assert.equal(result.pillAriaLabel, 'Delegação ativa: Orca-Dev (⚡ 1 worker)')
  assert.equal(result.pillMultipleText, '1 bot')
  assert.equal(result.pillLiveShortText, '⚡ 1w')
  assert.equal(result.pillLiveTone, 'worker')
  assert.equal(result.targets.length, 1)
  assert.equal(result.visibleTargets.length, 1)
  assert.equal(result.overflowTargetCount, 0)

  const target = result.targets[0]
  assert.ok(target)
  assert.equal(target.botId, 'bot-dev')
  assert.equal(target.botName, 'Orca-Dev')
  assert.equal(target.avatarSrc, 'assets/bot-mascots/D1.svg')
  assert.match(target.mascot, /^assets\/bot-mascots\/[A-Z0-9]+\.svg$/)
  assert.equal(target.accent, '#0284c7')
  assert.equal(target.liveTone, 'worker')
  assert.equal(target.livePillText, '⚡ 1 worker')
  assert.equal(target.activeWorkerCount, 1)
  assert.equal(target.nonHomeChatActive, false)

  assert.equal(result.entries.length, 1)
  const entry = result.entries[0]
  assert.ok(entry)
  assert.equal(entry.itemId, itemCompositeKey(item160, [lead, dev]))
  assert.equal(entry.itemNumberLabel, 'Item #160')
  assert.equal(entry.title, 'Card do bot: visibilidade e recolhimento')
  assert.equal(entry.canOpenDrawer, true)
  assert.equal(entry.targetLines.length, 1)
  const line = entry.targetLines[0]
  assert.ok(line)
  assert.equal(line.targetBotId, 'bot-dev')
  assert.equal(line.targetBotName, 'Orca-Dev')
  assert.equal(line.workerLabel, 'Worker #1')
  assert.equal(line.description, 'Corrigir card do bot')
  assert.equal(line.statusLabel, '● rodando · 1m42s')
  assert.equal(line.elapsedLabel, '1m42s')
  assert.equal(line.liveTone, 'worker')
  assert.equal(line.text, '↳ Orca-Dev · Worker #1 · Corrigir card do bot · ● rodando · 1m42s')
  assert.equal(/xeon/i.test(JSON.stringify(result)), false)
  assert.deepEqual(toJsonSnapshot(result), result)

  const en = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snap,
    nowMs: NOW,
    locale: 'en'
  })
  assert.equal(en.bannerPrefixText, 'Running via')
  assert.equal(en.pillAriaLabel, 'Active delegation: Orca-Dev (⚡ 1 worker)')
  assert.equal(en.pillMultipleText, '1 bot')
  assert.equal(en.pillLiveShortText, '⚡ 1w')
  assert.equal(en.pillLiveTone, 'worker')
  assert.equal(en.targets[0]?.livePillText, '⚡ 1 worker')
  assert.equal(en.entries[0]?.targetLines[0]?.statusLabel, '● running · 1m42s')
  assert.equal(en.entries[0]?.targetLines[0]?.liveTone, 'worker')
  assert.equal(
    en.entries[0]?.targetLines[0]?.text,
    '↳ Orca-Dev · Worker #1 · Corrigir card do bot · ● running · 1m42s'
  )

  const devActivity = deriveBotCardActivity({
    bot: dev,
    workers: dev.activeWorkers,
    nowMs: NOW,
    locale: 'pt-BR'
  })
  const viaMap = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snap,
    nowMs: NOW,
    locale: 'pt-BR',
    activitiesByBotId: new Map([['bot-dev', devActivity]])
  })
  assert.deepEqual(viaMap, result)
})

test('Melhoria 2: delegação para bot com chat ativo sem worker → pílula azul 💬 chat ativo/active chat, status do dropdown azul e entrada sem itemId', () => {
  const lead = bot({ id: 'bot-lead', name: 'Team lead', folder: 'team-lead', hostId: 'local' })
  const reviewBot = bot({
    id: 'bot-review',
    name: 'Revisora',
    folder: 'revisora',
    hostId: 'local',
    activeWorkers: [],
    recentNonHomeChat: recentChat({
      sessionId: 'chat-review',
      chatId: 'chat-review',
      title: 'Team lead: Revisar card do bot',
      isRunning: true,
      isActive: true,
      status: 'active',
      activityAtMs: NOW - 120_000,
      lastActivityAtMs: NOW - 120_000
    })
  })
  const snap = snapshot([lead, reviewBot])
  const pt = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snap,
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(pt.hasActiveDelegation, true)
  assert.equal(pt.pillMultipleText, '1 bot')
  assert.equal(pt.pillLiveShortText, '💬')
  assert.equal(pt.pillLiveTone, 'chat')
  assert.equal(pt.pillAriaLabel, 'Delegação ativa: Revisora (💬 chat ativo)')
  assert.equal(pt.targets.length, 1)
  const target = pt.targets[0]
  assert.ok(target)
  assert.equal(target.liveTone, 'chat')
  assert.equal(target.livePillText, '💬 chat ativo')
  assert.equal(target.activeWorkerCount, 0)
  assert.equal(target.nonHomeChatActive, true)
  assert.equal(pt.entries.length, 1)
  const entry = pt.entries[0]
  assert.ok(entry)
  assert.equal(entry.itemId, null)
  assert.equal(entry.itemNumberLabel, null)
  assert.equal(entry.canOpenDrawer, false)
  assert.equal(entry.title, 'Revisar card do bot')
  assert.equal(entry.title.includes('Item #'), false)
  assert.equal(entry.targetLines.length, 1)
  const line = entry.targetLines[0]
  assert.ok(line)
  assert.equal(line.workerLabel, 'Chat de handoff')
  assert.equal(line.description, null)
  assert.equal(line.statusLabel, '● ativo · 2m')
  assert.equal(line.liveTone, 'chat')
  assert.equal(line.text, '↳ Revisora · Chat de handoff · ● ativo · 2m')
  assert.equal(/·\s*·/.test(line.text), false)

  const en = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snap,
    nowMs: NOW,
    locale: 'en'
  })
  assert.equal(en.bannerPrefixText, 'Running via')
  assert.equal(en.pillAriaLabel, 'Active delegation: Revisora (💬 active chat)')
  assert.equal(en.pillMultipleText, '1 bot')
  assert.equal(en.pillLiveShortText, '💬')
  assert.equal(en.pillLiveTone, 'chat')
  assert.equal(en.targets[0]?.livePillText, '💬 active chat')
  assert.equal(en.entries[0]?.targetLines[0]?.workerLabel, 'Handoff chat')
  assert.equal(en.entries[0]?.targetLines[0]?.statusLabel, '● active · 2m')
  assert.equal(en.entries[0]?.targetLines[0]?.liveTone, 'chat')
  assert.equal(en.entries[0]?.targetLines[0]?.text, '↳ Revisora · Handoff chat · ● active · 2m')

  const linkedChatBot = bot({
    id: 'bot-linked-chat',
    name: 'Alvo Vinculado',
    folder: 'alvo-vinculado',
    hostId: 'local',
    recentNonHomeChat: recentChat({
      sessionId: 'chat-linked',
      chatId: 'chat-linked',
      title: 'Team lead: Handoff vinculado',
      isRunning: false,
      isActive: false,
      status: 'recent',
      activityAtMs: NOW - 3 * HOUR,
      lastActivityAtMs: NOW - 3 * HOUR
    }),
    activeWorkers: [
      runWorker('ctx_linked_chat', {
        parentBotId: 'bot-linked-chat',
        parentBotName: 'Alvo Vinculado',
        creatorSessionId: 'chat-linked',
        title: 'Executar handoff',
        startedAtMs: NOW - 102_000
      })
    ]
  })
  const linked = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snapshot([lead, linkedChatBot]),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(linked.hasActiveDelegation, true)
  assert.equal(linked.targets[0]?.liveTone, 'worker')
  assert.equal(linked.targets[0]?.livePillText, '⚡ 1 worker')
  assert.equal(linked.entries.length, 1)
  assert.equal(linked.entries[0]?.title, 'Handoff vinculado')
  assert.equal(linked.entries[0]?.canOpenDrawer, false)
  assert.match(linked.entries[0]?.targetLines[0]?.text ?? '', /^↳ Alvo Vinculado · Worker #1 · Executar handoff · ● rodando · 1m42s$/)
})

test('Melhoria 2: delegação simultânea para 3 bots → visibleTargets limitado a 2 + overflowTargetCount 1', () => {
  const lead = bot({ id: 'bot-lead', name: 'Team lead', folder: 'team-lead', hostId: 'local' })
  const targets = [
    bot({
      id: 'bot-dev',
      name: 'Orca-Dev',
      folder: 'orca-dev',
      hostId: 'local',
      activeWorkers: [
        runWorker('ctx_170', { parentBotId: 'bot-dev', parentBotName: 'Orca-Dev', itemNumber: 170, title: 'Trabalho dev' })
      ]
    }),
    bot({
      id: 'bot-qa',
      name: 'QA-Bot',
      folder: 'qa-bot',
      hostId: 'local',
      activeWorkers: [
        runWorker('ctx_171', { parentBotId: 'bot-qa', parentBotName: 'QA-Bot', itemNumber: 171, title: 'Trabalho qa' })
      ]
    }),
    bot({
      id: 'bot-ops',
      name: 'Ops-Bot',
      folder: 'ops-bot',
      hostId: 'local',
      activeWorkers: [
        runWorker('ctx_172', { parentBotId: 'bot-ops', parentBotName: 'Ops-Bot', itemNumber: 172, title: 'Trabalho ops' })
      ]
    })
  ]
  const items = [
    item({ number: 170, title: 'Item dev', ownerBotId: 'bot-lead', assigneeBotName: 'Orca-Dev' }),
    item({ number: 171, title: 'Item qa', ownerBotId: 'bot-lead', assigneeBotName: 'QA-Bot' }),
    item({ number: 172, title: 'Item ops', ownerBotId: 'bot-lead', assigneeBotName: 'Ops-Bot' })
  ]
  const result = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snapshot([lead, ...targets], items),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(MAX_VISIBLE_DELEGATION_TARGETS, 2)
  assert.equal(result.hasActiveDelegation, true)
  assert.equal(result.pillMultipleText, '3 bots')
  assert.equal(result.pillLiveShortText, '⚡ 3w')
  assert.equal(result.pillLiveTone, 'worker')
  assert.ok(result.pillAriaLabel.includes('Orca-Dev'))
  assert.ok(result.pillAriaLabel.includes('QA-Bot'))
  assert.ok(result.pillAriaLabel.includes('Ops-Bot'))
  assert.equal(result.targets.length, 3)
  assert.equal(result.visibleTargets.length, 2)
  assert.equal(result.overflowTargetCount, 1)
  assert.equal(result.entries.length, 3)
  for (const entry of result.entries) {
    assert.equal(entry.canOpenDrawer, true)
    assert.ok(entry.itemId)
    assert.match(entry.itemNumberLabel ?? '', /^Item #\d+$/)
    assert.equal(entry.targetLines.length, 1)
  }
})

test('Melhoria 2 — edge cases negativos: destino ocioso/concluído, auto-referência, remetente errado e sem itemId real', () => {
  const lead = bot({ id: 'bot-lead', name: 'Team lead', folder: 'team-lead', hostId: 'local' })

  const idleTarget = bot({ id: 'bot-idle', name: 'Ocioso', folder: 'ocioso', hostId: 'local', activeWorkers: [] })
  const idleResult = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snapshot(
      [lead, idleTarget],
      [item({ number: 161, title: 'Item ativo sem worker', assigneeBotName: 'Ocioso', status: 'in-progress' })],
      [edge({ id: 'stage:idle', fromBotId: 'bot-lead', toBotId: 'bot-idle', itemNumber: 161 })]
    ),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(idleResult.hasActiveDelegation, false)
  assert.equal(idleResult.pillAriaLabel, '')
  assert.equal(idleResult.pillLiveTone, 'chat')
  assert.deepEqual(idleResult.targets, [])
  assert.deepEqual(idleResult.visibleTargets, [])
  assert.deepEqual(idleResult.entries, [])
  assert.equal(idleResult.overflowTargetCount, 0)

  const doneTarget = bot({
    id: 'bot-done',
    name: 'Finalizador',
    folder: 'finalizador',
    hostId: 'local',
    activeWorkers: [
      runWorker('ctx_done', {
        parentBotId: 'bot-done',
        parentBotName: 'Finalizador',
        itemNumber: 162,
        title: 'Trabalho já concluído'
      })
    ]
  })
  const doneResult = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snapshot(
      [lead, doneTarget],
      [item({ number: 162, title: 'Já concluído', assigneeBotName: 'Finalizador', status: 'done' })],
      [edge({ id: 'stage:done', fromBotId: 'bot-lead', toBotId: 'bot-done', itemNumber: 162, active: false })]
    ),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(doneResult.hasActiveDelegation, false)
  assert.deepEqual(doneResult.entries, [])

  const selfLead = bot({
    id: 'bot-lead',
    name: 'Team lead',
    folder: 'team-lead',
    hostId: 'local',
    activeWorkers: [
      runWorker('ctx_self', { parentBotId: 'bot-lead', parentBotName: 'Team lead', itemNumber: 163, title: 'Auto' })
    ],
    recentNonHomeChat: recentChat({ title: 'Team lead: Auto delegação' })
  })
  const selfResult = deriveBotActiveDelegations({
    senderBot: selfLead,
    snapshot: snapshot(
      [selfLead],
      [item({ number: 163, title: 'Auto', ownerBotId: 'bot-lead', assigneeBotName: 'Team lead' })],
      [edge({ id: 'stage:self', fromBotId: 'bot-lead', toBotId: 'bot-lead', itemNumber: 163 })]
    ),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(selfResult.hasActiveDelegation, false)
  assert.deepEqual(selfResult.targets, [])
  assert.deepEqual(selfResult.entries, [])

  const wrongSenderChat = bot({
    id: 'bot-wrong-chat',
    name: 'Outro Alvo',
    folder: 'outro-alvo',
    hostId: 'local',
    activeWorkers: [],
    recentNonHomeChat: recentChat({ title: 'Outro Remetente: Item qualquer' })
  })
  const noMatchResult = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snapshot([lead, wrongSenderChat]),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(noMatchResult.hasActiveDelegation, false)

  const inactiveChatTarget = bot({
    id: 'bot-inactive-chat',
    name: 'Chat Antigo',
    folder: 'chat-antigo',
    hostId: 'local',
    activeWorkers: [
      runWorker('ctx_unrelated', {
        parentBotId: 'bot-inactive-chat',
        parentBotName: 'Chat Antigo',
        creatorSessionId: 'outra-sessao',
        title: 'Trabalho não relacionado'
      })
    ],
    recentNonHomeChat: recentChat({
      sessionId: 'chat-old',
      chatId: 'chat-old',
      title: 'Team lead: Handoff antigo',
      isRunning: false,
      isActive: false,
      status: 'recent',
      activityAtMs: NOW - 4 * HOUR,
      lastActivityAtMs: NOW - 4 * HOUR
    })
  })
  const oldChatResult = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snapshot([lead, inactiveChatTarget]),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(oldChatResult.hasActiveDelegation, false)

  const noItemTarget = bot({
    id: 'bot-noid',
    name: 'Sem Item',
    folder: 'sem-item',
    hostId: 'local',
    activeWorkers: [
      runWorker('ctx_165', {
        parentBotId: 'bot-noid',
        parentBotName: 'Sem Item',
        itemNumber: 165,
        title: 'Trabalho sem item no snapshot'
      })
    ]
  })
  const noItemResult = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snapshot(
      [lead, noItemTarget],
      [],
      [edge({ id: 'stage:noid', fromBotId: 'bot-lead', toBotId: 'bot-noid', itemNumber: 165, label: 'Autor' })]
    ),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(noItemResult.hasActiveDelegation, true)
  assert.equal(noItemResult.entries.length, 1)
  const noItemEntry = noItemResult.entries[0]
  assert.ok(noItemEntry)
  assert.equal(noItemEntry.itemId, null)
  assert.equal(noItemEntry.itemNumberLabel, null)
  assert.equal(noItemEntry.canOpenDrawer, false)
  assert.equal(noItemEntry.title, 'Autor')
  assert.equal(JSON.stringify(noItemEntry).includes('Item #'), false)
  assert.equal(noItemEntry.targetLines[0]?.text.startsWith('↳ Sem Item · Worker #1 · '), true)
})

test('Melhoria 2 — edge: chat de handoff sem item + Item #160 no mesmo worker deduplicam para 1 entrada enriquecida', () => {
  const lead = bot({ id: 'bot-lead', name: 'Team lead', folder: 'team-lead', hostId: 'local' })
  const dev = bot({
    id: 'bot-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    hostId: 'local',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/D1.svg' },
    accentHex: '#0284c7',
    recentNonHomeChat: recentChat({
      sessionId: 'chat-handoff-160',
      chatId: 'chat-handoff-160',
      title: 'Team lead: Revisar card do bot',
      isRunning: true,
      isActive: true,
      status: 'active',
      activityAtMs: NOW - 120_000,
      lastActivityAtMs: NOW - 120_000
    }),
    activeWorkers: [
      runWorker('ctx_160', {
        parentBotId: 'bot-dev',
        parentBotName: 'Orca-Dev',
        itemNumber: 160,
        title: 'Corrigir card do bot',
        creatorSessionId: 'chat-handoff-160',
        startedAtMs: NOW - 102_000
      })
    ]
  })
  const item160 = item({
    number: 160,
    title: 'Card do bot: visibilidade e recolhimento',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Team lead',
    assigneeBotName: 'Orca-Dev',
    linkedDispatches: ['ctx_160']
  })
  const snap = snapshot(
    [lead, dev],
    [item160],
    [
      edge({
        id: 'stage:local:bot-lead:160:autor',
        fromBotId: 'bot-lead',
        toBotId: 'bot-dev',
        itemNumber: 160
      }),
      edge({
        id: 'worker:ctx_160',
        fromBotId: 'bot-lead',
        toBotId: 'bot-dev',
        itemNumber: 160,
        kind: 'worker-delegation',
        label: 'ctx_160 · Local'
      })
    ]
  )
  const result = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snap,
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(result.hasActiveDelegation, true)
  assert.equal(result.entries.length, 1)
  const entry = result.entries[0]
  assert.ok(entry)
  assert.equal(entry.itemId, itemCompositeKey(item160, [lead, dev]))
  assert.equal(entry.itemNumberLabel, 'Item #160')
  assert.equal(entry.title, 'Card do bot: visibilidade e recolhimento')
  assert.equal(entry.canOpenDrawer, true)
  assert.equal(entry.targetLines.length, 1)
  assert.equal(
    entry.targetLines[0]?.text,
    '↳ Orca-Dev · Worker #1 · Corrigir card do bot · ● rodando · 1m42s'
  )

  const en = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snap,
    nowMs: NOW,
    locale: 'en'
  })
  assert.equal(en.entries.length, 1)
  assert.equal(en.entries[0]?.itemNumberLabel, 'Item #160')
  assert.equal(
    en.entries[0]?.targetLines[0]?.text,
    '↳ Orca-Dev · Worker #1 · Corrigir card do bot · ● running · 1m42s'
  )
})

test('Melhoria 2 — edge: Items #101 e #102 no mesmo destino com workers distintos preservam as 2 entradas', () => {
  const lead = bot({ id: 'bot-lead', name: 'Team lead', folder: 'team-lead', hostId: 'local' })
  const dev = bot({
    id: 'bot-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    hostId: 'local',
    activeWorkers: [
      runWorker('ctx_101', {
        parentBotId: 'bot-dev',
        parentBotName: 'Orca-Dev',
        itemNumber: 101,
        title: 'Trabalho 101',
        creatorSessionId: 'chat-101',
        startedAtMs: NOW - 80_000
      }),
      runWorker('ctx_102', {
        parentBotId: 'bot-dev',
        parentBotName: 'Orca-Dev',
        itemNumber: 102,
        title: 'Trabalho 102',
        creatorSessionId: 'chat-102',
        startedAtMs: NOW - 70_000
      })
    ]
  })
  const items = [
    item({
      number: 101,
      title: 'Item cento e um',
      ownerBotId: 'bot-lead',
      ownerBotName: 'Team lead',
      assigneeBotName: 'Orca-Dev',
      linkedDispatches: ['ctx_101'],
      updatedAtMs: NOW - 90_000
    }),
    item({
      number: 102,
      title: 'Item cento e dois',
      ownerBotId: 'bot-lead',
      ownerBotName: 'Team lead',
      assigneeBotName: 'Orca-Dev',
      linkedDispatches: ['ctx_102'],
      updatedAtMs: NOW - 60_000
    })
  ]
  const result = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snapshot([lead, dev], items),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(result.hasActiveDelegation, true)
  assert.equal(result.entries.length, 2)
  const byLabel = new Map(result.entries.map((entry) => [entry.itemNumberLabel, entry]))
  assert.equal(byLabel.get('Item #101')?.title, 'Item cento e um')
  assert.equal(byLabel.get('Item #102')?.title, 'Item cento e dois')
  assert.match(byLabel.get('Item #101')?.targetLines[0]?.text ?? '', /Trabalho 101 · ● rodando/)
  assert.match(byLabel.get('Item #102')?.targetLines[0]?.text ?? '', /Trabalho 102 · ● rodando/)
})

test('Melhoria 2 — módulo puro é browser-safe e não hardcoda nomes locais/Xeon', () => {
  const source = readFileSync(new URL('./bot-card-delegation.ts', import.meta.url), 'utf8')
  assert.equal(/xeon/i.test(source), false)
  assert.equal(/\bfrom\s+['"]node:/.test(source), false)
  assert.equal(/\bimport\s+['"]node:/.test(source), false)
  assert.equal(/home\s*limpa|clean\s*home|bot-clean-home/i.test(source), false)
})

test('Item #190: tempo efetivo total da delegação usa usage do item em BRT, conta workers e mantém coerência do Drawer', () => {
  const startAt = Date.UTC(2026, 11, 27, 12, 7, 0)
  const now = startAt + 51 * 60_000
  const since = formatBrasiliaHourMinute(startAt)
  assert.equal(since, '09:07 BRT')
  const lead = bot({ id: 'bot-lead', name: 'Team lead', liveState: 'working' })
  const dev = bot({
    id: 'bot-dev',
    name: 'Orca-Dev',
    liveState: 'working',
    activeWorkers: [
      runWorker('ctx_190_a', {
        parentBotId: 'bot-dev',
        parentBotName: 'Orca-Dev',
        itemNumber: 190,
        title: 'Worker A',
        startedAtMs: now - 162_000
      }),
      runWorker('ctx_190_b', {
        parentBotId: 'bot-dev',
        parentBotName: 'Orca-Dev',
        itemNumber: 190,
        title: 'Worker B',
        startedAtMs: now - 167_000
      })
    ]
  })
  const item190 = item({
    number: 190,
    title: 'Tempo total da delegação',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Team lead',
    assigneeBotName: 'Orca-Dev',
    linkedDispatches: ['ctx_190_a', 'ctx_190_b'],
    createdAtMs: startAt,
    usage: {
      createdAtMs: startAt,
      executionStartedAtMs: startAt,
      queueDurationMs: 0,
      timeStatus: 'running'
    }
  })
  const snap = snapshot([lead, dev], [item190])
  const result = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snap,
    nowMs: now,
    locale: 'pt-BR'
  })
  assert.equal(result.totalElapsedLabel, '51m')
  assert.equal(result.totalElapsedTitle, `Tempo total em execução desde ${since} (2 workers)`)
  assert.equal(result.totalStartedAtMs, startAt)
  assert.equal(result.totalElapsedMs, 51 * 60_000)
  assert.equal(result.totalElapsedLive, true)
  assert.equal(result.totalWorkerCount, 2)
  const entry = result.entries[0]
  assert.ok(entry)
  assert.equal(entry.elapsedLabel, '51m')
  assert.equal(entry.elapsedTitle, `Tempo efetivo da delegação desde ${since} (2 workers)`)
  assert.equal(entry.elapsedStartAtMs, startAt)
  assert.equal(entry.elapsedMs, 51 * 60_000)
  assert.equal(entry.elapsedLive, true)
  assert.equal(entry.workerCount, 2)
  assert.deepEqual(toJsonSnapshot(result), result)

  const en = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: snap,
    nowMs: now,
    locale: 'en'
  })
  assert.equal(en.totalElapsedTitle, `Total running time since ${since} (2 workers)`)
  assert.equal(en.entries[0]?.elapsedTitle, `Effective delegation time since ${since} (2 workers)`)
})
