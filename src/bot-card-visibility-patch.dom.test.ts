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
import { HOUR, NOW, assertActivityTone, cardOf, clickElement, createDom, edge, home501Bot, homeRef, item160, makeBot, makeSnapshot, mountPanelFrame, pillTexts, recentChat, roundsSeries, taskChecklist, worker } from './bot-card-visibility-test-helpers'

function patchSnapshot(options: {
  worker: boolean
  delegation: boolean
  tasksDone: number
}): TelemetrySnapshot {
  const patchHome = homeRef('chat-home-patch', NOW - 15 * HOUR)
  const patchBot = home501Bot('bot-patch', 'Bot Patch', {
    telemetryChat: patchHome,
    latestChat: patchHome,
    liveState: options.worker ? 'working' : 'idle',
    activeWorkers: options.worker
      ? [
          worker('ctx_patch', {
            parentBotId: 'bot-patch',
            parentBotName: 'Bot Patch',
            title: 'Worker de patch',
            rounds: roundsSeries(2, 50_000, NOW - 30_000),
            modelContextLimit: 200_000
          })
        ]
      : [],
    recentNonHomeChat: recentChat({
      sessionId: 'chat-patch',
      chatId: 'chat-patch',
      title: 'Chat antigo',
      tasks: options.tasksDone >= 5 ? taskChecklist(5, 5) : taskChecklist(options.tasksDone, 7)
    })
  })
  const targetBot = makeBot({
    id: 'bot-target',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    hostId: 'local',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/D1.svg' },
    accentHex: '#0284c7',
    liveState: options.delegation ? 'working' : 'idle',
    activeWorkers: options.delegation
      ? [
          worker('ctx_160', {
            parentBotId: 'bot-target',
            parentBotName: 'Orca-Dev',
            itemNumber: 160,
            title: 'Corrigir card do bot',
            startedAtMs: NOW - 102_000
          })
        ]
      : []
  })
  const item = item160({
    ownerBotId: 'bot-patch',
    ownerBotName: 'Bot Patch',
    assigneeBotName: 'Orca-Dev'
  })
  const edges = options.delegation
    ? [
        edge({
          id: 'stage:local:bot-patch:160:autor',
          fromBotId: 'bot-patch',
          toBotId: 'bot-target',
          itemNumber: 160
        }),
        edge({
          id: 'worker:ctx_160',
          fromBotId: 'bot-patch',
          toBotId: 'bot-target',
          itemNumber: 160,
          kind: 'worker-delegation',
          label: 'ctx_160 · Local'
        })
      ]
    : []
  return makeSnapshot([patchBot, targetBot], { revision: 5, items: [item], edges })
}

test('patchTelemetryDom in-place: ocioso ↔ worker ↔ ocioso, delegação e Tarefas 2/7 → 5/5 preservam estados, Tarefas e Drawer', async () => {
  const dom = createDom(patchSnapshot({ worker: false, delegation: false, tasksDone: 2 }))
  try {
    await mountPanelFrame(dom, 'patch-inplace')
    const cardBefore = cardOf(dom, 'bot-patch')
    assertActivityTone(cardBefore, 'idle')
    assert.equal(cardBefore.querySelector('[data-bot-miss-slot="bot-patch"]')!.textContent, '')
    const idleHomeToggle = cardBefore.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')
    assert.ok(idleHomeToggle)
    assert.equal(idleHomeToggle!.textContent, '▸ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas')
    assert.equal(idleHomeToggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(cardBefore.querySelector('[data-ctx-readout="bot-patch"]'), null)
    assert.equal(cardBefore.querySelector('[data-bot-home-miss]'), null)
    const recentToggle = cardBefore.querySelector('[data-bot-recent-collapse-toggle="bot-patch"]')
    assert.ok(recentToggle)
    assert.equal(recentToggle!.textContent, '▸ Recente: Chat antigo · Há 16h')
    assert.equal(cardBefore.querySelector('[data-task-checklist-slot="bot-chat:chat-patch"]'), null)
    assert.equal(cardBefore.querySelector('[data-chat-parent-tasks="chat-patch"]'), null)
    assert.equal(cardBefore.querySelectorAll('.bot-worker-lines').length, 0)
    assert.equal(cardBefore.querySelectorAll('.bot-delegation-pill-slot').length, 0)
    assert.equal(cardBefore.querySelectorAll('.bot-delegation-dropdown-slot').length, 0)

    const pipeRow = dom.root.querySelector('.pipe-row[data-open-item]')
    assert.ok(pipeRow, 'item da esteira deveria ser clicável para abrir o Drawer')
    clickElement(dom, pipeRow!)
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.textContent.includes('ITEM #160'))

    clickElement(dom, recentToggle!)
    const expandedRecent = cardOf(dom, 'bot-patch')
    assert.ok(expandedRecent.querySelector('.bot-recent-collapse-body'))
    const parentTasks = expandedRecent.querySelector('[data-chat-parent-tasks="chat-patch"]')
    assert.ok(parentTasks)
    assert.equal(parentTasks!.getAttribute('data-chat-parent-tasks-kind'), 'chat')
    assert.ok(parentTasks!.textContent.includes('Tarefas'))
    assert.ok(parentTasks!.textContent.includes('Etapa 3'))
    assert.ok(parentTasks!.textContent.includes('2/7'))
    assert.equal(
      expandedRecent.querySelectorAll('[data-task-checklist-slot="bot-chat:chat-patch"]').length,
      0
    )
    clickElement(dom, cardOf(dom, 'bot-patch').querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!)
    const idleHomeExpanded = cardOf(dom, 'bot-patch')
    assert.equal(
      idleHomeExpanded.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    const idleHomeBody = idleHomeExpanded.querySelector('.bot-home-collapse-body')
    assert.ok(idleHomeBody)
    assert.equal(
      idleHomeBody!.querySelector('[data-ctx-readout="bot-patch"]')!.textContent,
      'Home · ctx 53,2k / 1,05M'
    )
    assert.equal(
      idleHomeBody!.querySelector('[data-bot-home-miss="bot-patch"]')!.textContent,
      '⚠ 3× cache miss'
    )
    const chartToggle = cardOf(dom, 'bot-patch').querySelector('[data-bot-chart-toggle="bot-patch"]')
    assert.ok(chartToggle)
    clickElement(dom, chartToggle!)
    const idleExpandedCard = cardOf(dom, 'bot-patch')
    assert.equal(
      idleExpandedCard.querySelector('[data-bot-chart-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.ok(idleExpandedCard.querySelector('.bot-chart-area'))
    assert.equal(dom.drawer.hidden, false)

    dom.emitSnapshot(patchSnapshot({ worker: true, delegation: true, tasksDone: 5 }))
    const busyCard = cardOf(dom, 'bot-patch')
    assert.equal(busyCard, idleExpandedCard, 'patchTelemetryDom deve atualizar o mesmo card in-place')
    assertActivityTone(busyCard, 'worker')
    assert.deepEqual(pillTexts(busyCard), ['⚡ 1 worker ativo'])
    assert.equal(
      busyCard.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.textContent,
      '▾ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas'
    )
    assert.equal(
      busyCard.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.equal(busyCard.querySelector('.bot-head').querySelector('.bot-ctx-col'), null)
    assert.equal(busyCard.querySelector('[data-bot-miss-slot="bot-patch"]')!.textContent, '')
    assert.ok(busyCard.querySelector('.bot-home-collapse-body'))
    assert.equal(busyCard.querySelector('[data-bot-home-miss="bot-patch"]')!.textContent, '⚠ 3× cache miss')
    assert.equal(busyCard.querySelectorAll('.bot-worker-sub-line').length, 1)
    assert.equal(busyCard.querySelector('.bot-worker-sub-pct')!.textContent, '25%')
    assert.equal(busyCard.querySelector('.bot-worker-sub-status')!.textContent, '● rodando · 1m05s')
    const delegationSlot = busyCard.querySelector('.bot-name-line [data-bot-delegation-slot="bot-patch"]')
    assert.ok(delegationSlot)
    assert.equal(delegationSlot!.querySelector('.bot-delegation-arrow')!.textContent, '↗')
    assert.equal(delegationSlot!.querySelector('.bot-delegation-live-short')!.textContent, '⚡ 1w')
    assert.equal(busyCard.querySelectorAll('.bot-delegation-slot').length, 0)
    assert.equal(busyCard.querySelector('.bot-delegation-dropdown-slot'), null)
    const busyRecent = busyCard.querySelector('[data-bot-recent-collapse-toggle="bot-patch"]')
    assert.ok(busyRecent)
    assert.equal(busyRecent!.textContent, '▾ Recente: Chat antigo · Há 16h · 5/5')
    assert.equal(busyCard.querySelector('[data-recent-chat-slot="bot-patch"]')!.childNodes.length, 0)
    assert.equal(busyCard.querySelectorAll('[data-task-checklist-slot="bot-chat:chat-patch"]').length, 1)
    assert.equal(
      busyCard.querySelector('[data-task-checklist-slot="bot-chat:chat-patch"]')!.getAttribute('data-task-checklist-surface'),
      'recent'
    )
    assert.equal(busyCard.querySelectorAll('[data-task-checklist-surface="recent"]').length, 1)
    const embeddedTask = busyCard.querySelector(
      '[data-task-checklist-slot="bot-chat:chat-patch"][data-task-checklist-surface="recent"]'
    )
    assert.ok(embeddedTask)
    assert.ok(embeddedTask!.textContent.includes('5/5'))
    assert.equal(embeddedTask!.querySelector('.task-checklist-card')!.classList.contains('is-collapsed'), true)
    const embeddedTaskHead = embeddedTask!.querySelector('[data-task-checklist-toggle="bot-chat:chat-patch"]')
    assert.ok(embeddedTaskHead)
    clickElement(dom, embeddedTaskHead!)
    assert.equal(embeddedTask!.querySelector('.task-checklist-card')!.classList.contains('is-collapsed'), false)
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.textContent.includes('ITEM #160'))

    clickElement(dom, busyCard.querySelector('[data-bot-delegation-toggle="bot-patch"]')!)
    const delegationOpen = cardOf(dom, 'bot-patch')
    const dropdown = delegationOpen.querySelector('.bot-delegation-dropdown')
    assert.ok(dropdown)
    assert.equal(
      delegationOpen.querySelector('[data-bot-delegation-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.equal(dropdown!.querySelectorAll('.bot-delegation-entry').length, 1)
    assert.equal(
      dropdown!.querySelector('.bot-delegation-item-link')!.textContent,
      'Item #160 · Card do bot: visibilidade e recolhimento ↗'
    )
    assert.ok(dropdown!.querySelector('.bot-delegation-live-line')!.textContent.includes('Worker #1'))

    clickElement(dom, cardOf(dom, 'bot-patch').querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!)
    const homeCollapsedBusy = cardOf(dom, 'bot-patch')
    assert.equal(
      homeCollapsedBusy.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'false'
    )
    assert.equal(homeCollapsedBusy.querySelector('.bot-home-collapse-body'), null)
    assert.equal(homeCollapsedBusy.querySelector('[data-bot-home-miss]'), null)
    clickElement(dom, homeCollapsedBusy.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!)
    const homeExpanded = cardOf(dom, 'bot-patch')
    assert.equal(
      homeExpanded.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.textContent,
      '▾ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas'
    )
    assert.equal(
      homeExpanded.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    const homeBody = homeExpanded.querySelector('.bot-home-collapse-body')
    assert.ok(homeBody)
    assert.equal(homeBody!.querySelector('[data-ctx-readout="bot-patch"]')!.textContent, 'Home · ctx 53,2k / 1,05M')
    assert.equal(
      homeBody!.querySelector('[data-bot-home-miss="bot-patch"]')!.textContent,
      '⚠ 3× cache miss'
    )
    assert.equal(homeExpanded.querySelector('[data-bot-miss-slot="bot-patch"]')!.textContent, '')
    assert.equal(
      homeBody!.querySelector('[data-bot-chart-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.ok(homeBody!.querySelector('.bot-chart-area'))
    assert.ok(homeExpanded.querySelector('.bot-recent-collapse-body'))
    assert.ok(homeExpanded.querySelector('.bot-delegation-dropdown'))
    assert.equal(dom.drawer.hidden, false)

    dom.emitSnapshot(patchSnapshot({ worker: false, delegation: false, tasksDone: 5 }))
    const idleAgain = cardOf(dom, 'bot-patch')
    assert.equal(idleAgain, homeExpanded, 'patchTelemetryDom preserva o mesmo nó do card')
    assertActivityTone(idleAgain, 'idle')
    assert.equal(idleAgain.querySelectorAll('[data-bot-home-collapse-slot]').length, 1)
    assert.equal(idleAgain.querySelectorAll('[data-bot-home-collapse-toggle]').length, 1)
    assert.equal(
      idleAgain.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.textContent,
      '▾ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas'
    )
    assert.equal(
      idleAgain.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.equal(idleAgain.querySelector('.bot-head').querySelector('.bot-ctx-col'), null)
    assert.ok(idleAgain.querySelector('.bot-home-collapse-body'))
    assert.equal(idleAgain.querySelector('[data-ctx-readout="bot-patch"]')!.textContent, 'Home · ctx 53,2k / 1,05M')
    assert.equal(idleAgain.querySelector('[data-bot-miss-slot="bot-patch"]')!.textContent, '')
    assert.equal(idleAgain.querySelector('[data-bot-home-miss="bot-patch"]')!.textContent, '⚠ 3× cache miss')
    assert.equal(
      idleAgain.querySelector('[data-bot-activity-head="bot-patch"]')!.textContent,
      'Home · há 15h (inativa)'
    )
    assert.equal(idleAgain.querySelectorAll('.bot-worker-lines').length, 0)
    assert.equal(idleAgain.querySelectorAll('.bot-delegation-pill-slot').length, 0)
    assert.equal(idleAgain.querySelectorAll('.bot-delegation-dropdown-slot').length, 0)
    assert.equal(
      idleAgain.querySelector('[data-bot-chart-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.ok(idleAgain.querySelector('.bot-chart-area'))
    const idleRecent = idleAgain.querySelector('[data-bot-recent-collapse-toggle="bot-patch"]')
    assert.ok(idleRecent)
    assert.equal(idleRecent!.textContent, '▾ Recente: Chat antigo · Há 16h · 5/5')
    assert.ok(idleAgain.querySelector('.bot-recent-collapse-body'))
    const idleEmbedded = idleAgain.querySelector(
      '[data-task-checklist-slot="bot-chat:chat-patch"][data-task-checklist-surface="recent"]'
    )
    assert.ok(idleEmbedded)
    assert.ok(idleEmbedded!.textContent.includes('5/5'))
    assert.equal(idleEmbedded!.querySelector('.task-checklist-card')!.classList.contains('is-collapsed'), false)
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.textContent.includes('ITEM #160'))

    dom.emitSnapshot(patchSnapshot({ worker: true, delegation: true, tasksDone: 5 }))
    const reBusy = cardOf(dom, 'bot-patch')
    assert.equal(reBusy, idleAgain, 'transições seguem in-place no mesmo nó')
    assert.equal(
      reBusy.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.equal(
      reBusy.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.textContent,
      '▾ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas'
    )
    assert.ok(reBusy.querySelector('.bot-home-collapse-body'))
    assert.equal(reBusy.querySelector('[data-bot-home-miss="bot-patch"]')!.textContent, '⚠ 3× cache miss')
    assert.equal(reBusy.querySelector('[data-bot-miss-slot="bot-patch"]')!.textContent, '')
    assert.equal(
      reBusy.querySelector('[data-bot-chart-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.ok(reBusy.querySelector('.bot-chart-area'))
    const reDelegation = reBusy.querySelector('.bot-name-line [data-bot-delegation-slot="bot-patch"]')
    assert.ok(reDelegation)
    assert.equal(
      reDelegation!.querySelector('[data-bot-delegation-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.equal(reDelegation!.querySelector('.bot-delegation-dropdown'), null)
    assert.ok(reBusy.querySelector('.bot-delegation-dropdown'))
    assert.equal(
      reBusy.querySelector('[data-bot-recent-collapse-toggle="bot-patch"]')!.textContent,
      '▾ Recente: Chat antigo · Há 16h · 5/5'
    )
    assert.ok(reBusy.querySelector('.bot-recent-collapse-body'))
    const activeThreadsReBusy = reBusy.querySelectorAll('.thread.is-worker-active.st-worker-active').length
    const subLinesReBusy = reBusy.querySelectorAll('.bot-worker-sub-line').length
    assert.equal(activeThreadsReBusy + subLinesReBusy, 1)
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.textContent.includes('ITEM #160'))
  } finally {
    dom.dispose()
  }
})
