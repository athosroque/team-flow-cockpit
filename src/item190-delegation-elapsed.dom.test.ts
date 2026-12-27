import { assert, test } from 'orca/testing'
import type { TaskFlowItem, TelemetrySnapshot, WorkerExecution } from './types'
import { formatBrasiliaHourMinute } from './data/view-helpers'
import { readPanelCss } from './panel-css-helper'
import {
  HOUR,
  NOW,
  cardOf,
  clickElement,
  createDom,
  home501Rounds,
  homeRef,
  makeBot,
  makeSnapshot,
  mountPanelFrame,
  roundsSeries,
  worker
} from './bot-card-visibility-test-helpers'

const ELAPSED_MS = 51 * 60_000

function delegationItem(startAt: number, overrides: Partial<TaskFlowItem> = {}): TaskFlowItem {
  return {
    number: 190,
    title: 'Tempo total da delegação',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Team lead',
    currentStage: 'autor',
    nextStepLabel: 'Worker executando',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: ['ctx_190_a', 'ctx_190_b'],
    updatedAtMs: NOW - 10_000,
    createdAtMs: startAt,
    assigneeBotName: 'Orca-Dev',
    usage: {
      createdAtMs: startAt,
      executionStartedAtMs: startAt,
      queueDurationMs: 0,
      timeStatus: 'running'
    },
    ...overrides
  }
}

function leadBot(language?: 'pt-BR' | 'en') {
  const home = homeRef('chat-home-lead-190', NOW - 15 * HOUR)
  return makeBot({
    id: 'bot-lead',
    name: 'Team lead',
    folder: 'team-lead',
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: home,
    latestChat: home,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(2),
    lastActivityAtMs: NOW - 15 * HOUR
  })
}

function ownerDelegationSnapshot(language?: 'pt-BR' | 'en'): TelemetrySnapshot {
  const startAt = NOW - ELAPSED_MS
  const lead = leadBot(language)
  const dev = makeBot({
    id: 'bot-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    liveState: 'working',
    activeWorkers: [
      worker('ctx_190_a', {
        parentBotId: 'bot-dev',
        parentBotName: 'Orca-Dev',
        itemNumber: 190,
        title: 'Worker A',
        startedAtMs: NOW - 162_000
      }),
      worker('ctx_190_b', {
        parentBotId: 'bot-dev',
        parentBotName: 'Orca-Dev',
        itemNumber: 190,
        title: 'Worker B',
        startedAtMs: NOW - 167_000
      })
    ]
  })
  return makeSnapshot([lead, dev], { items: [delegationItem(startAt)], language })
}

function executorDelegationSnapshot(language?: 'pt-BR' | 'en'): TelemetrySnapshot {
  const startAt = NOW - ELAPSED_MS
  const lead = leadBot(language)
  const session = worker('session:bot-dev:chat-handoff-190', {
    parentBotId: 'bot-dev',
    parentBotName: 'Orca-Dev',
    kind: 'session',
    homeChat: false,
    chatId: 'chat-handoff-190',
    title: 'Team lead: Handoff do Item #190',
    fullTitle: 'Team lead: Handoff do Item #190',
    startedAtMs: NOW - 162_000,
    stateStartedAtMs: NOW - 162_000,
    lastOutputAtMs: NOW - 30_000,
    rounds: roundsSeries(2, 20_000, NOW - 20_000),
    modelContextLimit: 200_000
  })
  const dev = makeBot({
    id: 'bot-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    liveState: 'working',
    activeChatsCount: 1,
    activeWorkers: [session]
  })
  const item = delegationItem(startAt, {
    usage: {
      createdAtMs: startAt,
      executionStartedAtMs: startAt,
      queueDurationMs: 0,
      timeStatus: 'running',
      delegatedSessions: [
        {
          sessionId: 'chat-handoff-190',
          messageId: 'msg_190',
          chatId: 'chat-handoff-190',
          handoffMessageId: 'msg_190',
          workerDispatchIds: ['ctx_190_a', 'ctx_190_b']
        }
      ]
    }
  })
  return makeSnapshot([lead, dev], { items: [item], language })
}

test('Item #190: pílula roxa e topo do card mostram tempo efetivo total (BRT) e contagem de workers', async () => {
  const startAt = NOW - ELAPSED_MS
  const since = formatBrasiliaHourMinute(startAt)
  const dom = createDom(ownerDelegationSnapshot())
  try {
    await mountPanelFrame(dom, 'item190-owner-elapsed')
    const leadCard = cardOf(dom, 'bot-lead')
    const slot = leadCard.querySelector('[data-bot-delegation-slot="bot-lead"]')
    assert.ok(slot)
    const toggle = slot!.querySelector('[data-bot-delegation-toggle="bot-lead"]')
    assert.ok(toggle)
    const elapsedPill = slot!.querySelector('.bot-delegation-elapsed-t')
    assert.ok(elapsedPill)
    assert.equal(elapsedPill!.textContent, '⏱ 51m')
    assert.equal(
      elapsedPill!.getAttribute('title'),
      `Tempo total em execução desde ${since} (2 workers)`
    )
    assert.equal(elapsedPill!.querySelector('[data-usage-duration="item-running"]')!.getAttribute('data-usage-start'), String(startAt))
    assert.equal(toggle!.getAttribute('aria-label'), 'Delegação ativa: Orca-Dev (⚡ 2 workers)')
    assert.equal(
      toggle!.getAttribute('title'),
      `Delegação ativa: Orca-Dev (⚡ 2 workers) · Tempo total em execução desde ${since} (2 workers)`
    )

    clickElement(dom, toggle!)
    const expanded = cardOf(dom, 'bot-lead')
    const badge = expanded.querySelector('.bot-delegation-entry-head .bot-delegation-elapsed-badge')
    assert.ok(badge)
    assert.equal(badge!.textContent, '⏱ 51m total')
    assert.equal(
      badge!.getAttribute('title'),
      `Tempo efetivo da delegação desde ${since} (2 workers)`
    )
    assert.equal(
      badge!.querySelector('[data-usage-duration="item-running"]')!.getAttribute('data-usage-start'),
      String(startAt)
    )
    const itemLink = expanded.querySelector('.bot-delegation-entry-head .bot-delegation-item-link')
    assert.ok(itemLink)
    assert.equal(itemLink!.textContent, 'Item #190 · Tempo total da delegação ↗')
  } finally {
    dom.dispose()
  }

  const enDom = createDom(ownerDelegationSnapshot('en'))
  try {
    await mountPanelFrame(enDom, 'item190-owner-elapsed-en')
    const enCard = cardOf(enDom, 'bot-lead')
    const enToggle = enCard.querySelector('[data-bot-delegation-toggle="bot-lead"]')!
    assert.ok(enToggle)
    assert.equal(enCard.querySelector('.bot-delegation-elapsed-t')!.textContent, '⏱ 51m')
    assert.equal(
      enToggle.getAttribute('title'),
      `Active delegation: Orca-Dev (⚡ 2 workers) · Total running time since ${since} (2 workers)`
    )
    clickElement(enDom, enToggle)
    const enBadge = cardOf(enDom, 'bot-lead').querySelector('.bot-delegation-elapsed-badge')!
    assert.ok(enBadge)
    assert.equal(enBadge.textContent, '⏱ 51m total')
    assert.equal(
      enBadge.getAttribute('title'),
      `Effective delegation time since ${since} (2 workers)`
    )
  } finally {
    enDom.dispose()
  }
})

test('Item #190: barra-pai roxa do bot executor mostra o mesmo tempo efetivo do handoff ao lado de ctx · Nr', async () => {
  const startAt = NOW - ELAPSED_MS
  const since = formatBrasiliaHourMinute(startAt)
  const dom = createDom(executorDelegationSnapshot())
  try {
    await mountPanelFrame(dom, 'item190-executor-elapsed')
    const devCard = cardOf(dom, 'bot-dev')
    const bar = devCard.querySelector('.thread.session .bot-secondary-chat-row.bot-chat-parent-handoff')
    assert.ok(bar)
    const elapsed = bar!.querySelector('.bot-chat-parent-elapsed')
    assert.ok(elapsed)
    assert.equal(elapsed!.textContent, '⏱ 51m')
    assert.equal(elapsed!.getAttribute('title'), `Tempo total do handoff desde ${since}`)
    assert.equal(
      elapsed!.querySelector('[data-usage-duration="item-running"]')!.getAttribute('data-usage-start'),
      String(startAt)
    )
    assert.ok(bar!.textContent.includes('ctx 10% · 2r'))
    assert.ok(bar!.textContent.includes('· agora'))
    const barHtml = bar!.innerHTML
    assert.ok(barHtml.indexOf('bot-secondary-chat-meta') < barHtml.indexOf('bot-chat-parent-elapsed'))
    assert.ok(barHtml.indexOf('bot-chat-parent-elapsed') < barHtml.lastIndexOf('bot-secondary-chat-time'))
  } finally {
    dom.dispose()
  }

  const enDom = createDom(executorDelegationSnapshot('en'))
  try {
    await mountPanelFrame(enDom, 'item190-executor-elapsed-en')
    const enElapsed = cardOf(enDom, 'bot-dev').querySelector('.bot-chat-parent-elapsed')!
    assert.ok(enElapsed)
    assert.equal(enElapsed.getAttribute('title'), `Total handoff time since ${since}`)
  } finally {
    enDom.dispose()
  }
})

function executorRecentHandoffSnapshot(): TelemetrySnapshot {
  const startAt = NOW - ELAPSED_MS
  const lead = leadBot()
  const dev = makeBot({
    id: 'bot-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    liveState: 'working',
    activeChatsCount: 1,
    recentNonHomeChat: {
      sessionId: 'chat-handoff-190',
      chatId: 'chat-handoff-190',
      title: 'Team lead: Handoff do Item #190',
      hostId: 'local',
      contextPct: 10,
      roundsCount: 2,
      activityAtMs: NOW - 30_000,
      lastActivityAtMs: NOW - 30_000,
      isActive: true,
      isRunning: true,
      status: 'active'
    }
  })
  const item = delegationItem(startAt, {
    usage: {
      createdAtMs: startAt,
      executionStartedAtMs: startAt,
      queueDurationMs: 0,
      timeStatus: 'running',
      delegatedSessions: [
        {
          sessionId: 'chat-handoff-190',
          messageId: 'msg_190',
          chatId: 'chat-handoff-190',
          handoffMessageId: 'msg_190',
          workerDispatchIds: ['ctx_190_a', 'ctx_190_b']
        }
      ]
    }
  })
  return makeSnapshot([lead, dev], { items: [item] })
}

test('Item #190: barra-pai recente de handoff no bot executor também mostra o tempo efetivo total', async () => {
  const startAt = NOW - ELAPSED_MS
  const dom = createDom(executorRecentHandoffSnapshot())
  try {
    await mountPanelFrame(dom, 'item190-executor-recent-handoff')
    const bar = cardOf(dom, 'bot-dev').querySelector(
      '.bot-secondary-chat-row.bot-chat-parent-handoff[data-chat-source="recent"]'
    )
    assert.ok(bar)
    const elapsed = bar!.querySelector('.bot-chat-parent-elapsed')
    assert.ok(elapsed)
    assert.equal(elapsed!.textContent, '⏱ 51m')
    assert.equal(
      elapsed!.getAttribute('title'),
      `Tempo total do handoff desde ${formatBrasiliaHourMinute(startAt)}`
    )
    assert.ok(bar!.textContent.includes('ctx 10% · 2r'))
    assert.ok(bar!.textContent.includes('· agora'))
  } finally {
    dom.dispose()
  }
})

function staleSnapshot(): TelemetrySnapshot {
  const botActive = makeBot({
    id: 'bot-active',
    name: 'Worker ativo',
    liveState: 'working',
    activeWorkers: [
      worker('ctx_active', {
        parentBotId: 'bot-active',
        parentBotName: 'Worker ativo',
        itemNumber: 190,
        title: 'OpenCode avançando rodadas',
        state: 'working',
        startedAtMs: NOW - 10 * 60_000,
        stateStartedAtMs: NOW - 10 * 60_000,
        lastOutputAtMs: NOW - 4 * 60_000,
        structuredHostOwned: false,
        rounds: roundsSeries(22, 90_000, NOW - 20_000)
      }),
      worker('ctx_tool', {
        parentBotId: 'bot-active',
        parentBotName: 'Worker ativo',
        itemNumber: 190,
        title: 'OpenCode avançando tools',
        state: 'working',
        startedAtMs: NOW - 10 * 60_000,
        stateStartedAtMs: NOW - 10 * 60_000,
        lastOutputAtMs: NOW - 4 * 60_000,
        structuredHostOwned: false,
        toolLog: {
          telemetryAvailable: true,
          entries: [
            { timestampMs: NOW - 15_000, timeBrt: '00:00:00', tool: 'bash', target: 'npm test', status: 'live' }
          ]
        }
      }),
      worker('ctx_stopped', {
        parentBotId: 'bot-active',
        parentBotName: 'Worker ativo',
        itemNumber: 190,
        title: 'OpenCode realmente parado',
        state: 'working',
        startedAtMs: NOW - 10 * 60_000,
        stateStartedAtMs: NOW - 10 * 60_000,
        lastOutputAtMs: NOW - 5 * 60_000,
        structuredHostOwned: false,
        rounds: roundsSeries(8, 40_000, NOW - 4 * 60_000)
      })
    ]
  })
  return makeSnapshot([botActive], { items: [delegationItem(NOW - ELAPSED_MS)] })
}

test('Item #190: worker OpenCode avançando rodadas/tools não exibe Sem saída; parado de verdade exibe', async () => {
  const dom = createDom(staleSnapshot())
  try {
    await mountPanelFrame(dom, 'item190-stale-structured')
    const card = cardOf(dom, 'bot-active')
    const activeStale = card.querySelector('[data-thread-key="ctx_active"] .thread-stale')
    assert.ok(activeStale)
    assert.equal(activeStale!.hidden, true)
    assert.equal(activeStale!.getAttribute('data-stale-at'), String(NOW - 20_000))
    const toolStale = card.querySelector('[data-thread-key="ctx_tool"] .thread-stale')
    assert.ok(toolStale)
    assert.equal(toolStale!.hidden, true)
    assert.equal(toolStale!.getAttribute('data-stale-at'), String(NOW - 15_000))
    const stoppedStale = card.querySelector('[data-thread-key="ctx_stopped"] .thread-stale')
    assert.ok(stoppedStale)
    assert.equal(stoppedStale!.hidden, false)
    assert.equal(stoppedStale!.getAttribute('data-stale-at'), String(NOW - 4 * 60_000))
    assert.ok(stoppedStale!.textContent.includes('Sem saída'))
  } finally {
    dom.dispose()
  }
})

test('Item #190: CSS dos novos badges usa tokens roxos adaptativos, tabular-nums e truncamento seguro', () => {
  const css = readPanelCss()
  for (const selector of [
    '.bot-delegation-elapsed-t',
    '.bot-delegation-elapsed-badge',
    '.bot-chat-parent-elapsed'
  ]) {
    const escaped = selector.replace('.', '\\.')
    const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 's').exec(css)
    assert.ok(match, `regra ausente: ${selector}`)
    const body = match![1]
    assert.match(body, /var\(--tf-bot-handoff\)/, `${selector} deve usar token roxo`)
    assert.match(body, /var\(--tf-bot-handoff-ink\)/, `${selector} deve usar tinta adaptativa`)
    assert.match(body, /font-variant-numeric:\s*tabular-nums/, `${selector} deve ser tabular`)
  }
  const head = /\.bot-delegation-entry-head\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.match(head, /min-width:\s*0/)
  const link = /\.bot-delegation-item-link\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.match(link, /min-width:\s*0/)
  assert.match(link, /overflow:\s*hidden/)
  assert.match(link, /text-overflow:\s*ellipsis/)
})
