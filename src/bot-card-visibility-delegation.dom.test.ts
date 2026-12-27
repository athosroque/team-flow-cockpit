import { assert, test } from 'orca/testing'
import { copyFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadScenarios } from '../scripts/ui-audit-fixtures.mjs'
import {
  BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS,
  getClickProbes,
  getRoundDetailProbes
} from '../scripts/ui-audit-checks.mjs'
import { formatBrasiliaDateTime } from './data/view-helpers'
import type {
  BotNode,
  FlowEdge,
  RecentNonHomeChat,
  SessionTaskChecklist,
  TaskChecklistStepStatus,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
} from './types'
import { HOME_CAP, HOUR, NOW, assertNoLegacyArtifacts, brt, cardOf, clickElement, createDom, edge, home501Bot, home501Rounds, homeRef, homeSession, idleZeroBot, item160, makeBot, makeSnapshot, mountPanelFrame, pillTexts, recentChat, roundsSeries, taskChecklist, worker } from './bot-card-visibility-test-helpers'

function delegationSnapshot(language?: 'pt-BR' | 'en'): TelemetrySnapshot {
  const leadHome = homeRef('chat-home-lead', NOW - 15 * HOUR)
  const lead = makeBot({
    id: 'bot-lead',
    name: 'Team lead',
    folder: 'team-lead',
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: leadHome,
    latestChat: leadHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(2),
    modelContextLimit: HOME_CAP,
    lastActivityAtMs: NOW - 15 * HOUR,
    lastActivityAt: brt(NOW - 15 * HOUR)
  })
  const dev = makeBot({
    id: 'bot-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    hostId: 'local',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/D1.svg' },
    accentHex: '#0284c7',
    liveState: 'working',
    activeWorkers: [
      worker('ctx_160', {
        parentBotId: 'bot-dev',
        parentBotName: 'Orca-Dev',
        itemNumber: 160,
        title: 'Corrigir card do bot',
        startedAtMs: NOW - 102_000
      })
    ]
  })
  return makeSnapshot([lead, dev], {
    language,
    items: [item160()],
    edges: [
      edge({ id: 'stage:local:bot-lead:160:autor', itemNumber: 160 }),
      edge({
        id: 'worker:ctx_160',
        itemNumber: 160,
        kind: 'worker-delegation',
        label: 'ctx_160 · Local'
      })
    ]
  })
}

test('Opção B: pill inline na linha do título mostra worker, dropdown abaixo do header com Item #160 e abre o Drawer', async () => {
  const dom = createDom(delegationSnapshot())
  try {
    await mountPanelFrame(dom, 'delegation-2a')
    const leadCard = cardOf(dom, 'bot-lead')
    const slot = leadCard.querySelector('.bot-name-line [data-bot-delegation-slot="bot-lead"]')
    assert.ok(slot)
    assert.equal(leadCard.querySelectorAll('.bot-delegation-pill-slot').length, 1)
    assert.equal(leadCard.querySelectorAll('.bot-delegation-slot').length, 0)
    const toggle = slot!.querySelector('[data-bot-delegation-toggle="bot-lead"]')
    assert.ok(toggle)
    assert.equal(toggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(toggle!.getAttribute('aria-label'), 'Delegação ativa: Orca-Dev (⚡ 1 worker)')
    assert.equal(toggle!.getAttribute('title'), 'Delegação ativa: Orca-Dev (⚡ 1 worker)')
    assert.equal(slot!.querySelector('.bot-delegation-arrow')!.textContent, '↗')
    const targets = slot!.querySelectorAll('.bot-delegation-target')
    assert.equal(targets.length, 1)
    assert.equal(targets[0].getAttribute('data-delegation-target'), 'bot-dev')
    assert.equal(targets[0].querySelector('.bot-delegation-target-name')!.textContent, 'Orca-Dev')
    assert.equal(slot!.querySelector('.bot-delegation-live-short')!.textContent, '⚡ 1w')
    assert.ok(slot!.querySelector('.bot-delegation-live-short.bot-delegation-live-short-worker'))
    const avatarImg = targets[0].querySelector('.bot-delegation-avatar img')
    assert.ok(avatarImg)
    assert.ok((avatarImg!.getAttribute('src') ?? '').includes('assets/bot-mascots/D1.svg'))
    assert.equal(slot!.querySelector('.bot-delegation-chevron')!.textContent, '▾')
    assert.equal(slot!.querySelector('.bot-delegation-overflow'), null)
    assert.equal(slot!.querySelector('.bot-delegation-dropdown'), null)
    assert.equal(leadCard.querySelector('.bot-delegation-dropdown'), null)
    assert.equal(leadCard.querySelector('.bot-delegation-dropdown-slot'), null)

    clickElement(dom, toggle!)
    const expandedLead = cardOf(dom, 'bot-lead')
    const expandedSlot = expandedLead.querySelector('[data-bot-delegation-slot="bot-lead"]')
    assert.ok(expandedSlot)
    assert.equal(
      expandedSlot!.querySelector('[data-bot-delegation-toggle="bot-lead"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.equal(expandedSlot!.querySelector('.bot-delegation-chevron')!.textContent, '▴')
    assert.equal(expandedSlot!.querySelector('.bot-delegation-dropdown'), null)
    const children = expandedLead.children
    const headIndex = children.findIndex((el) => el.classList.contains('bot-head'))
    const dropdownIndex = children.findIndex((el) =>
      el.classList.contains('bot-delegation-dropdown-slot')
    )
    assert.ok(headIndex >= 0)
    assert.equal(dropdownIndex, headIndex + 1)
    const dropdown = expandedLead.querySelector('.bot-delegation-dropdown')
    assert.ok(dropdown)
    const entries = dropdown!.querySelectorAll('.bot-delegation-entry')
    assert.equal(entries.length, 1)
    const itemLink = entries[0].querySelector('button.bot-delegation-item-link')
    assert.ok(itemLink)
    assert.equal(itemLink!.textContent, 'Item #160 · Card do bot: visibilidade e recolhimento ↗')
    assert.equal(itemLink!.getAttribute('data-open-item'), 'local:bot-lead:160')
    const liveLine = entries[0].querySelector('.bot-delegation-live-line')
    assert.ok(liveLine)
    assert.equal(liveLine!.getAttribute('data-delegation-live-tone'), 'worker')
    assert.ok(liveLine!.classList.contains('bot-delegation-live-line-worker'))
    assert.equal(
      liveLine!.textContent,
      '↳ Orca-Dev · Worker #1 · Corrigir card do bot · ● rodando · 1m42s'
    )
    assert.equal(liveLine!.getAttribute('title'), liveLine!.textContent)
    const liveStatus = liveLine!.querySelector('.bot-delegation-live-status')
    assert.ok(liveStatus)
    assert.ok(liveStatus!.classList.contains('bot-delegation-live-status-worker'))
    assert.equal(liveStatus!.textContent, '● rodando · 1m42s')

    clickElement(dom, itemLink!)
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.textContent.includes('ITEM #160'))
    assert.ok(dom.drawer.textContent.includes('Card do bot: visibilidade e recolhimento'))
    assert.equal(dom.drawer.querySelectorAll('[data-bot-delegation-slot]').length, 0)
    assert.equal(dom.drawer.querySelectorAll('.bot-delegation-dropdown-slot').length, 0)
  } finally {
    dom.dispose()
  }
})

function delegationThreeTargetsSnapshot(): TelemetrySnapshot {
  const leadHome = homeRef('chat-lead-three', NOW - 15 * HOUR)
  const lead = makeBot({
    id: 'bot-lead',
    name: 'Team lead',
    folder: 'team-lead',
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: leadHome,
    latestChat: leadHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    lastActivityAtMs: NOW - 15 * HOUR
  })
  const specs = [
    { id: 'bot-dev', name: 'Alvo A', dispatchId: 'ctx_170', number: 170 },
    { id: 'bot-qa', name: 'Alvo B', dispatchId: 'ctx_171', number: 171 },
    { id: 'bot-ops', name: 'Alvo C', dispatchId: 'ctx_172', number: 172 }
  ]
  const targets = specs.map((spec) =>
    makeBot({
      id: spec.id,
      name: spec.name,
      folder: spec.id,
      hostId: 'local',
      activeWorkers: [
        worker(spec.dispatchId, {
          parentBotId: spec.id,
          parentBotName: spec.name,
          itemNumber: spec.number,
          title: `Trabalho ${spec.name}`
        })
      ]
    })
  )
  const items = specs.map(
    (spec): TaskFlowItem => ({
      number: spec.number,
      title: `Item ${spec.number}`,
      ownerBotId: 'bot-lead',
      ownerBotName: 'Team lead',
      currentStage: 'autor',
      nextStepLabel: 'Worker executando',
      status: 'in-progress',
      progressPct: 40,
      linkedDispatches: [],
      updatedAtMs: NOW - 10_000,
      createdAtMs: NOW - 10_000,
      assigneeBotName: spec.name
    })
  )
  return makeSnapshot([lead, ...targets], { items })
}

test('Opção B: 3 alvos simultâneos compactam em 3 bots + 2 avatares, e sem delegação ativa renderizam 0 nós', async () => {
  const dom = createDom(delegationThreeTargetsSnapshot())
  try {
    await mountPanelFrame(dom, 'delegation-three')
    const leadCard = cardOf(dom, 'bot-lead')
    const slot = leadCard.querySelector('[data-bot-delegation-slot="bot-lead"]')
    assert.ok(slot)
    assert.equal(slot!.querySelectorAll('.bot-delegation-avatar').length, 2)
    assert.deepEqual(
      slot!
        .querySelectorAll('.bot-delegation-avatar')
        .map((target) => target.getAttribute('data-delegation-target')),
      ['bot-dev', 'bot-qa']
    )
    assert.equal(slot!.querySelector('.bot-delegation-multi-label')!.textContent, '3 bots')
    assert.equal(slot!.querySelector('.bot-delegation-live-short')!.textContent, '⚡ 3w')
    assert.ok(slot!.querySelector('.bot-delegation-live-short.bot-delegation-live-short-worker'))
    assert.equal(slot!.querySelector('.bot-delegation-overflow'), null)
    const toggle = slot!.querySelector('[data-bot-delegation-toggle="bot-lead"]')!
    assert.equal(
      toggle.getAttribute('aria-label'),
      'Delegação ativa: Alvo A (⚡ 1 worker) · Alvo B (⚡ 1 worker) · Alvo C (⚡ 1 worker) · 3 deleg.'
    )
    assert.equal(slot!.querySelector('.bot-delegation-count')!.textContent, '3 deleg.')
    assert.equal(leadCard.querySelector('.bot-delegation-dropdown'), null)
    clickElement(dom, toggle)
    const expandedLead = cardOf(dom, 'bot-lead')
    const entries = expandedLead.querySelectorAll('.bot-delegation-entry')
    assert.equal(entries.length, 3)
    assert.deepEqual(
      entries.map((entry) => entry.querySelector('.bot-delegation-item-link')!.textContent),
      ['Item #170 · Item 170 ↗', 'Item #171 · Item 171 ↗', 'Item #172 · Item 172 ↗']
    )
    clickElement(dom, cardOf(dom, 'bot-lead').querySelector('[data-bot-delegation-toggle="bot-lead"]')!)
    assert.equal(cardOf(dom, 'bot-lead').querySelector('.bot-delegation-dropdown'), null)
    assert.equal(
      cardOf(dom, 'bot-lead').querySelector('[data-bot-delegation-toggle="bot-lead"]')!.getAttribute('aria-expanded'),
      'false'
    )
  } finally {
    dom.dispose()
  }

  const targetIdle = makeBot({ id: 'bot-dev', name: 'Orca-Dev', folder: 'orca-dev' })
  const leadIdle = home501Bot('bot-lead', 'Team lead')
  const noDelegationDom = createDom(makeSnapshot([leadIdle, targetIdle], { items: [item160()] }))
  try {
    await mountPanelFrame(noDelegationDom, 'delegation-none')
    assert.equal(noDelegationDom.root.querySelectorAll('.bot-delegation-pill-slot').length, 0)
    assert.equal(noDelegationDom.root.querySelectorAll('[data-bot-delegation-slot]').length, 0)
    assert.equal(noDelegationDom.root.querySelectorAll('[data-bot-delegation-toggle]').length, 0)
    assert.equal(noDelegationDom.root.querySelectorAll('.bot-delegation-target').length, 0)
    assert.equal(noDelegationDom.root.querySelectorAll('.bot-delegation-dropdown-slot').length, 0)
    assert.equal(noDelegationDom.root.querySelectorAll('.bot-delegation-dropdown').length, 0)
  } finally {
    noDelegationDom.dispose()
  }
})

function delegationChatOnlySnapshot(language?: 'pt-BR' | 'en'): TelemetrySnapshot {
  const lead = home501Bot('bot-lead', 'Team lead')
  const reviewBot = makeBot({
    id: 'bot-review',
    name: 'Revisora',
    folder: 'revisora',
    liveState: 'working',
    activeChatsCount: 1,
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
  return makeSnapshot([lead, reviewBot], { language })
}

test('Opção B: 1 bot apenas com chat de handoff mostra pill 💬, sub-linha de handoff limpa e i18n EN', async () => {
  const dom = createDom(delegationChatOnlySnapshot())
  try {
    await mountPanelFrame(dom, 'delegation-chat-only')
    const leadCard = cardOf(dom, 'bot-lead')
    const slot = leadCard.querySelector('.bot-name-line [data-bot-delegation-slot="bot-lead"]')
    assert.ok(slot)
    const toggle = slot!.querySelector('[data-bot-delegation-toggle="bot-lead"]')!
    assert.equal(toggle.getAttribute('aria-expanded'), 'false')
    assert.equal(toggle.getAttribute('aria-label'), 'Delegação ativa: Revisora (💬 chat ativo)')
    assert.equal(slot!.querySelector('.bot-delegation-target-name')!.textContent, 'Revisora')
    assert.equal(slot!.querySelector('.bot-delegation-live-short')!.textContent, '💬')
    assert.ok(slot!.querySelector('.bot-delegation-live-short.bot-delegation-live-short-chat'))
    assert.equal(leadCard.querySelector('.bot-delegation-dropdown'), null)
    clickElement(dom, toggle)
    const expandedCard = cardOf(dom, 'bot-lead')
    const dropdown = expandedCard.querySelector('.bot-delegation-dropdown')
    assert.ok(dropdown)
    const entry = dropdown!.querySelector('.bot-delegation-entry')!
    assert.ok(entry)
    const staticTitle = entry.querySelector('.bot-delegation-item-static')!
    assert.equal(staticTitle.textContent, 'Revisar card do bot')
    assert.equal(staticTitle.textContent.includes('Item #'), false)
    const liveLine = entry.querySelector('.bot-delegation-live-line')!
    assert.equal(liveLine.getAttribute('data-delegation-live-tone'), 'chat')
    assert.ok(liveLine.classList.contains('bot-delegation-live-line-chat'))
    assert.equal(liveLine.textContent, '↳ Revisora · Chat de handoff · ● ativo · 2m')
    assert.equal(/·\s*·/.test(liveLine.textContent), false)
    const liveStatus = liveLine.querySelector('.bot-delegation-live-status')
    assert.ok(liveStatus)
    assert.ok(liveStatus!.classList.contains('bot-delegation-live-status-chat'))
    assert.equal(liveStatus!.textContent, '● ativo · 2m')
    assert.equal(entry.querySelector('.bot-delegation-item-link'), null)
  } finally {
    dom.dispose()
  }

  const enDom = createDom(delegationChatOnlySnapshot('en'))
  try {
    await mountPanelFrame(enDom, 'delegation-chat-only-en')
    const leadCard = cardOf(enDom, 'bot-lead')
    const toggle = leadCard.querySelector('[data-bot-delegation-toggle="bot-lead"]')!
    assert.equal(toggle.getAttribute('aria-label'), 'Active delegation: Revisora (💬 active chat)')
    assert.equal(leadCard.querySelector('.bot-delegation-live-short')!.textContent, '💬')
    clickElement(enDom, toggle)
    const liveLine = cardOf(enDom, 'bot-lead').querySelector('.bot-delegation-live-line')!
    assert.equal(liveLine.textContent, '↳ Revisora · Handoff chat · ● active · 2m')
  } finally {
    enDom.dispose()
  }
})

test('Opção B: patchTelemetryDom preserva dropdown aberto e fechado durante atualizações em tempo real', async () => {
  const initial = delegationSnapshot()
  const dom = createDom(initial)
  try {
    await mountPanelFrame(dom, 'delegation-patch-state')
    const toggle = cardOf(dom, 'bot-lead').querySelector('[data-bot-delegation-toggle="bot-lead"]')!
    clickElement(dom, toggle)
    const opened = cardOf(dom, 'bot-lead')
    assert.ok(opened.querySelector('[data-bot-delegation-dropdown-slot="bot-lead"]'))
    assert.equal(
      opened.querySelector('[data-bot-delegation-toggle="bot-lead"]')!.getAttribute('aria-expanded'),
      'true'
    )
    dom.emitSnapshot({ ...initial, revision: 2, generatedAtMs: NOW + 1_000 })
    const afterOpenPatch = cardOf(dom, 'bot-lead')
    assert.equal(afterOpenPatch, opened)
    assert.ok(afterOpenPatch.querySelector('.bot-delegation-dropdown'))
    assert.equal(
      afterOpenPatch.querySelector('[data-bot-delegation-toggle="bot-lead"]')!.getAttribute('aria-expanded'),
      'true'
    )
    clickElement(dom, afterOpenPatch.querySelector('[data-bot-delegation-toggle="bot-lead"]')!)
    const closed = cardOf(dom, 'bot-lead')
    assert.equal(closed.querySelector('.bot-delegation-dropdown'), null)
    assert.equal(closed.querySelector('.bot-delegation-dropdown-slot'), null)
    dom.emitSnapshot({ ...initial, revision: 3, generatedAtMs: NOW + 2_000 })
    const afterClosedPatch = cardOf(dom, 'bot-lead')
    assert.equal(afterClosedPatch.querySelector('.bot-delegation-dropdown'), null)
    assert.equal(
      afterClosedPatch.querySelector('[data-bot-delegation-toggle="bot-lead"]')!.getAttribute('aria-expanded'),
      'false'
    )
  } finally {
    dom.dispose()
  }
})

function englishSnapshot(): TelemetrySnapshot {
  const idle = idleZeroBot('bot-en-idle', 'Idle Zero')
  const activeHomeRef = homeRef('chat-home-en-active', NOW - 60_000)
  const activeHome = home501Bot('bot-en-home-active', 'Home Active', {
    liveState: 'working',
    telemetryChat: activeHomeRef,
    latestChat: activeHomeRef,
    activeWorkers: [
      homeSession('bot-en-home-active', 'Home Active'),
      worker('ctx_en_home_worker', {
        parentBotId: 'bot-en-home-active',
        parentBotName: 'Home Active',
        title: 'Parallel worker'
      })
    ]
  })
  const twoHome = homeRef('chat-home-en-two', NOW - 15 * HOUR)
  const twoWorkers = home501Bot('bot-en-two-workers', 'Two Workers', {
    liveState: 'working',
    telemetryChat: twoHome,
    latestChat: twoHome,
    activeWorkers: [
      worker('ctx_en_two_a', {
        parentBotId: 'bot-en-two-workers',
        parentBotName: 'Two Workers',
        title: 'Worker A'
      }),
      worker('ctx_en_two_b', {
        parentBotId: 'bot-en-two-workers',
        parentBotName: 'Two Workers',
        title: 'Worker B'
      })
    ]
  })
  const chatHome = homeRef('chat-home-en-chat', NOW - 15 * HOUR)
  const chat = makeBot({
    id: 'bot-en-chat',
    name: 'Task Chat Bot',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: chatHome,
    latestChat: chatHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    recentNonHomeChat: recentChat({
      sessionId: 'chat-en',
      chatId: 'chat-en',
      title: 'Task chat',
      activityAtMs: NOW - 2 * 60_000,
      lastActivityAtMs: NOW - 2 * 60_000,
      activityAt: brt(NOW - 2 * 60_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    })
  })
  const recent = home501Bot('bot-en-recent', 'Recent Bot', {
    recentNonHomeChat: recentChat({
      sessionId: 'chat-en-recent',
      chatId: 'chat-en-recent',
      title: 'Old chat',
      tasks: taskChecklist(5, 5)
    })
  })
  const workerHome = homeRef('chat-home-en-worker', NOW - 15 * HOUR)
  const workerBot = makeBot({
    id: 'bot-en-worker',
    name: 'Worker Bot',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: workerHome,
    latestChat: workerHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    activeWorkers: [
      worker('ctx_en_worker', {
        parentBotId: 'bot-en-worker',
        parentBotName: 'Worker Bot',
        title: 'Running worker',
        rounds: roundsSeries(2, 50_000, NOW - 30_000),
        modelContextLimit: 200_000
      })
    ]
  })
  return makeSnapshot([idle, activeHome, twoWorkers, chat, recent, workerBot], { language: 'en' })
}

test('i18n EN: cabeçalho ocioso, pílulas, chat ativo, Recente, Home ociosa recolhida, worker e delegação', async () => {
  const dom = createDom(englishSnapshot())
  try {
    await mountPanelFrame(dom, 'english')

    const idle = cardOf(dom, 'bot-en-idle')
    assert.equal(
      idle.querySelector('[data-bot-activity-head="bot-en-idle"]')!.textContent,
      'Home · 15h ago (idle)'
    )
    const idleToggle = idle.querySelector('[data-bot-home-collapse-toggle="bot-en-idle"]')
    assert.ok(idleToggle)
    assert.equal(idleToggle!.textContent, '▸ Home (idle) · 0% · 0 / 1.05M')
    assert.equal(idleToggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(idle.querySelector('[data-ctx-readout="bot-en-idle"]'), null)
    assertNoLegacyArtifacts(idle, 'EN ocioso 0%')
    clickElement(dom, idleToggle!)
    const idleExpanded = cardOf(dom, 'bot-en-idle')
    assert.equal(
      idleExpanded.querySelector('[data-ctx-readout="bot-en-idle"]')!.textContent,
      'Home · ctx 0 / 1,05M'
    )
    assertNoLegacyArtifacts(idleExpanded, 'EN ocioso 0% expandido')

    const activeHome = cardOf(dom, 'bot-en-home-active')
    assert.deepEqual(pillTexts(activeHome), ['● Home active', '⚡ 1 active worker'])
    assert.equal(
      activeHome.querySelector('[data-bot-miss-slot="bot-en-home-active"]')!.textContent,
      '⚠ 3× cache miss'
    )

    const twoWorkers = cardOf(dom, 'bot-en-two-workers')
    assert.deepEqual(pillTexts(twoWorkers), ['⚡ 2 active workers'])
    assert.equal(
      twoWorkers.querySelector('[data-bot-home-collapse-toggle="bot-en-two-workers"]')!.textContent,
      '▸ Home (idle) · 5.1% · 53.2k / 1.05M · 13 rounds'
    )
    assert.equal(twoWorkers.querySelector('[data-bot-miss-slot="bot-en-two-workers"]')!.textContent, '')

    const chat = cardOf(dom, 'bot-en-chat')
    assert.deepEqual(pillTexts(chat), ['● Active chat'])
    assert.equal(chat.querySelector('.bot-secondary-chat-row')!.classList.contains('is-chat-active'), true)
    assert.equal(chat.querySelector('.bot-secondary-chat-state')!.textContent, '· 2m ago')
    assert.equal(chat.querySelector('.bot-secondary-chat-tag')!.textContent, 'Chat')
    assert.ok(
      chat
        .querySelector('[data-bot-home-collapse-toggle="bot-en-chat"]')!
        .textContent.startsWith('▸ Home (idle)')
    )

    const recent = cardOf(dom, 'bot-en-recent')
    const recentToggle = recent.querySelector('[data-bot-recent-collapse-toggle="bot-en-recent"]')
    assert.ok(recentToggle)
    assert.equal(recentToggle!.textContent, '▸ Recent: Old chat · 16h ago · 5/5')
    clickElement(dom, recentToggle!)
    const recentExpanded = cardOf(dom, 'bot-en-recent')
    const taskSlot = recentExpanded.querySelector('[data-task-checklist-slot="bot-chat:chat-en-recent"]')
    assert.ok(taskSlot)
    assert.ok(taskSlot!.textContent.includes('Tasks'))
    assert.ok(taskSlot!.textContent.includes('5/5'))

    const workerBot = cardOf(dom, 'bot-en-worker')
    const activeThread = workerBot.querySelector('.thread.is-worker-active.st-worker-active')
    assert.ok(activeThread)
    assert.equal(activeThread!.querySelector('.bot-worker-sub-tag')!.textContent, '⚡ WORKER #1')
    assert.equal(activeThread!.querySelectorAll('.bot-worker-sub-tag').length, 1)
    assert.equal(activeThread!.textContent.includes('⚙ Worker'), false)
    assert.equal(activeThread!.querySelector('.thread-state')!.textContent, '● running · 1m')
    assert.equal(activeThread!.textContent.includes('Working'), false)
    assert.equal(workerBot.querySelectorAll('.bot-worker-sub-line').length, 0)
    assert.equal(workerBot.querySelectorAll('.bot-scope-count').length, 0)
    assertNoLegacyArtifacts(dom.root, 'EN página completa')
  } finally {
    dom.dispose()
  }

  const enDelegationDom = createDom(delegationSnapshot('en'))
  try {
    await mountPanelFrame(enDelegationDom, 'english-delegation')
    const leadCard = cardOf(enDelegationDom, 'bot-lead')
    const slot = leadCard.querySelector('.bot-name-line [data-bot-delegation-slot="bot-lead"]')
    assert.ok(slot)
    assert.equal(slot!.querySelector('.bot-delegation-arrow')!.textContent, '↗')
    assert.equal(slot!.querySelector('.bot-delegation-target-name')!.textContent, 'Orca-Dev')
    assert.equal(slot!.querySelector('.bot-delegation-live-short')!.textContent, '⚡ 1w')
    const toggle = slot!.querySelector('[data-bot-delegation-toggle="bot-lead"]')!
    assert.equal(toggle.getAttribute('aria-label'), 'Active delegation: Orca-Dev (⚡ 1 worker)')
    clickElement(enDelegationDom, toggle)
    const expandedCard = cardOf(enDelegationDom, 'bot-lead')
    assert.equal(
      expandedCard.querySelector('.bot-delegation-live-line')!.textContent,
      '↳ Orca-Dev · Worker #1 · Corrigir card do bot · ● running · 1m42s'
    )
    assert.equal(
      expandedCard.querySelector('.bot-delegation-item-link')!.textContent,
      'Item #160 · Card do bot: visibilidade e recolhimento ↗'
    )
  } finally {
    enDelegationDom.dispose()
  }
})
