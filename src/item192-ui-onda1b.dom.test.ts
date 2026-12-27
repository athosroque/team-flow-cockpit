import { assert, test } from 'orca/testing'
import type { BotNode, ItemInsights, TaskFlowItem } from './types'
import { NOW, emptyInsights, findItem, makeBot, makeItem, prepareTest } from './panel-frame-insights-dom-test-helpers'

function blockOf(html: string, marker: string, untilMarker: string): string {
  const start = html.indexOf(marker)
  assert.ok(start >= 0, `marcador ausente: ${marker}`)
  const end = html.indexOf(untilMarker, start + marker.length)
  return html.slice(start, end > start ? end : undefined)
}

function item192Fixture(): { bots: BotNode[]; item: TaskFlowItem; insights: ItemInsights } {
  const teamLead: BotNode = {
    ...makeBot(),
    id: 'bot-team',
    name: 'Team lead',
    folder: 'team-lead',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' }
  }
  const orcaDev: BotNode = {
    ...makeBot(),
    id: 'bot-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    roleLabel: 'Dev',
    fullRoleLabel: 'Dev',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/C1.svg' },
    accentHex: '#0284c7'
  }
  const validator: BotNode = {
    ...makeBot(),
    id: 'bot-val',
    name: 'Validador-Entregas',
    folder: 'validador-entregas',
    roleLabel: 'Validador',
    fullRoleLabel: 'Validador',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/D1.svg' },
    accentHex: '#7c3aed'
  }
  const tokens = { input: 100_000, output: 10_000, cacheRead: 0, cacheWrite: 0, reasoning: 0 }
  const checklist = (titles: string[], done: number) => ({
    done,
    total: titles.length,
    steps: titles.map((title, index) => ({
      title,
      status: index < done ? ('done' as const) : ('pending' as const)
    })),
    updatedAtMs: NOW,
    source: 'update_steps' as const
  })
  const item = makeItem(192, 'Item 192 Onda 1B UI', {
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead',
    status: 'done',
    currentStage: 'release',
    linkedDispatches: ['ctx_w1'],
    closedAtMs: NOW - 60_000,
    updatedAtMs: NOW - 60_000,
    lastActivityAtMs: NOW - 60_000,
    tasks: checklist(['Checklist inicial do dono'], 0),
    usage: {
      timeStatus: 'closed',
      createdAtMs: NOW - 3_600_000,
      closedAtMs: NOW - 60_000,
      tokens,
      costBreakdown: {
        opencode: {
          tokens,
          reportedCostUsd: 0.43,
          pricedTokens: 110_000,
          pricingStatus: 'reported'
        }
      }
    }
  })
  const insights: ItemInsights = {
    ...emptyInsights(192),
    found: true,
    resolvedPr: {
      url: 'https://github.com/acme/repo/pull/87',
      number: 87,
      state: 'merged',
      source: 'close-note'
    },
    participants: [
      { id: 'bot-team', name: 'Team lead' },
      { id: 'bot-dev', name: 'Orca-Dev' },
      { id: 'bot-val', name: 'Validador-Entregas' }
    ],
    handoffs: [
      {
        id: 'h-dev',
        targetBotId: 'bot-dev',
        targetBotName: 'Orca-Dev',
        targetBotFolder: 'orca-dev',
        role: 'handoff',
        workerDispatchIds: ['ctx_w1'],
        workers: []
      },
      {
        id: 'h-val',
        targetBotId: 'bot-val',
        targetBotName: 'Validador-Entregas',
        targetBotFolder: 'validador-entregas',
        role: 'validator',
        workerDispatchIds: [],
        workers: []
      }
    ],
    taskGroups: [
      {
        actorLabel: 'Team lead',
        actorKind: 'owner',
        phaseLabel: 'Abertura',
        tasks: checklist(['Checklist inicial do dono'], 1)
      },
      {
        actorLabel: 'Orca-Dev',
        actorKind: 'handoff',
        phaseLabel: 'Handoff',
        tasks: checklist(['Implementar Onda 1B', 'Ajustar CSS'], 1)
      },
      {
        actorLabel: 'W1',
        actorKind: 'worker',
        phaseLabel: 'Execução',
        dispatchId: 'ctx_w1',
        tasks: checklist(['Editar item-drawer.ts', 'Rodar testes'], 2)
      },
      {
        actorLabel: 'Validador-Entregas',
        actorKind: 'validator',
        phaseLabel: 'Validação',
        tasks: checklist(['Revisar PR #87'], 0)
      }
    ]
  }
  return { bots: [teamLead, orcaDev, validator], item, insights }
}

async function openItem192(harness: Awaited<ReturnType<typeof prepareTest>>, language: 'pt-BR' | 'en'): Promise<string> {
  const fixture = item192Fixture()
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({
    language,
    bots: [
      ...snapshot.bots.filter((bot) => !['bot-team', 'bot-dev', 'bot-val'].includes(bot.id)),
      ...fixture.bots
    ],
    items: [...snapshot.items.filter((entry) => entry.number !== 192), fixture.item]
  })
  harness.responders.set(192, () => fixture.insights)
  harness.openItem(findItem(harness, 192))
  await harness.flush()
  return harness.drawer.innerHTML
}

test('Item 192 P0: PR resolvido, bots participantes completos, taskGroups reais e rodapé de concluído', async () => {
  const harness = await prepareTest()
  const html = await openItem192(harness, 'pt-BR')

  const prCard = blockOf(html, 'class="drawer-meta-cell drawer-meta-pr"', 'class="drawer-meta-cell')
  assert.ok(prCard.includes('class="pr-pill merged"'))
  assert.ok(prCard.includes('data-open-external="https://github.com/acme/repo/pull/87"'))
  assert.ok(prCard.includes('PR #87 · Mergeado'))
  assert.equal(prCard.includes('PR pendente'), false)
  assert.equal(html.includes('PR pendente'), false)

  const participantsCard = blockOf(html, 'class="drawer-meta-cell drawer-meta-participants"', 'task-checklist-slot')
  assert.ok(html.includes('data-participant-count="3"'))
  assert.ok(participantsCard.includes('Team lead'))
  assert.ok(participantsCard.includes('Orca-Dev'))
  assert.ok(participantsCard.includes('Validador-Entregas'))
  assert.equal((participantsCard.match(/drawer-flow-name">Team lead</g) ?? []).length, 1)
  assert.equal((participantsCard.match(/drawer-flow-name">Orca-Dev</g) ?? []).length, 1)
  assert.equal((participantsCard.match(/drawer-flow-name">Validador-Entregas</g) ?? []).length, 1)
  assert.equal((participantsCard.match(/drawer-participant-arrow/g) ?? []).length, 2)

  assert.ok(html.includes('data-task-checklist-groups="1"'))
  assert.ok(html.includes('data-task-group-kind="handoff"'))
  assert.ok(html.includes('data-task-group-kind="worker"'))
  assert.ok(html.includes('data-task-group-kind="validator"'))
  assert.equal(html.includes('data-task-group-kind="owner"'), false)
  assert.equal(html.includes('Checklist inicial do dono'), false)
  assert.ok(html.includes('Implementar Onda 1B'))
  assert.ok(html.includes('Editar item-drawer.ts'))
  assert.ok(html.includes('Revisar PR #87'))
  assert.ok(html.includes('class="task-checklist-badge is-handoff"'))
  assert.ok(html.includes('class="task-checklist-badge is-worker"'))
  assert.ok(html.includes('class="task-checklist-badge is-validator"'))
  assert.ok(html.includes('>Orca-Dev<'))
  assert.ok(html.includes('>W1<'))
  assert.ok(html.includes('>Validador-Entregas<'))

  const footer = html.slice(html.indexOf('class="drawer-footer"'))
  assert.ok(footer.includes('Concluído'))
  assert.equal(footer.includes('Ativo'), false)
  assert.ok(footer.includes('data-copy-command="orca orchestration worker-show --dispatch ctx_w1"'))
  assert.ok(footer.includes('⎘ Copiar resumo'))
  assert.equal(footer.includes('Copiar worker-show'), false)

  await harness.updateSnapshot({})
  const afterPatch = harness.drawer.innerHTML
  assert.ok(afterPatch.includes('data-task-checklist-groups="1"'))
  assert.ok(afterPatch.includes('Implementar Onda 1B'))
  assert.equal(afterPatch.includes('Checklist inicial do dono'), false)
  harness.closeDrawer()
})

test('Item 192 P0 EN: PR real em inglês, rodapé Done/Copy summary e textos traduzidos', async () => {
  const harness = await prepareTest()
  const html = await openItem192(harness, 'en')
  const prCard = blockOf(html, 'class="drawer-meta-cell drawer-meta-pr"', 'class="drawer-meta-cell')
  assert.ok(prCard.includes('PR #87 · Merged'))
  assert.equal(prCard.includes('PR pending'), false)
  const footer = html.slice(html.indexOf('class="drawer-footer"'))
  assert.ok(footer.includes('Done'))
  assert.ok(footer.includes('Created'))
  assert.equal(footer.includes('Active'), false)
  assert.ok(footer.includes('Copy summary'))
  assert.equal(footer.includes('Copy worker-show'), false)
  harness.closeDrawer()
})

test('Item 192 P0.2: participants sem handoffs preserva papel executor do Orca-Dev na cadeia', async () => {
  const harness = await prepareTest()
  const fixture = item192Fixture()
  fixture.insights.handoffs = []
  fixture.item.usage = {
    ...fixture.item.usage,
    timeStatus: 'closed',
    createdAtMs: NOW - 3_600_000,
    closedAtMs: NOW - 60_000,
    delegatedSessions: [
      {
        sessionId: 'sess-dev-done',
        messageId: 'msg-dev-done',
        chatId: 'sess-dev-done',
        subject: 'Delegar entrega do Item 192',
        depth: 1,
        createdAtMs: NOW - 3_000_000,
        targetBotId: 'bot-dev',
        targetBotName: 'Orca-Dev',
        targetBotFolder: 'orca-dev',
        workerDispatchIds: ['ctx_w1']
      }
    ]
  }
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({
    language: 'pt-BR',
    bots: [
      ...snapshot.bots.filter((bot) => !fixture.bots.some((entry) => entry.id === bot.id)),
      ...fixture.bots
    ],
    items: [...snapshot.items.filter((entry) => entry.number !== 192), fixture.item]
  })
  harness.responders.set(192, () => fixture.insights)
  harness.openItem(findItem(harness, 192))
  await harness.flush()
  const html = harness.drawer.innerHTML
  assert.ok(html.includes('data-participant-role="executor"'))
  assert.ok(html.includes('data-participant-tone="green"'))
  assert.ok(html.includes('<span class="drawer-flow-name">Orca-Dev</span>'))
  assert.ok(html.includes('data-participant-role="validator"'))
  assert.ok(html.includes('<span class="drawer-flow-name">Validador-Entregas</span>'))
  harness.closeDrawer()
})

test('Item 192 P2.8: item encerrado por closedAtMs mostra Fechado no rodapé (nunca Ativo)', async () => {
  const harness = await prepareTest()
  const closedItem = makeItem(193, 'Item fecha sem status done', {
    status: 'cancelled',
    closedAtMs: NOW - 30_000,
    updatedAtMs: NOW - 30_000,
    lastActivityAtMs: NOW - 30_000
  })
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({
    items: [...snapshot.items.filter((entry) => entry.number !== 193), closedItem]
  })
  harness.responders.set(193, () => emptyInsights(193, { found: false }))
  harness.openItem(findItem(harness, 193))
  await harness.flush()
  const closedHtml = harness.drawer.innerHTML
  const footer = closedHtml.slice(closedHtml.indexOf('class="drawer-footer"'))
  assert.ok(footer.includes('Fechado'))
  assert.equal(footer.includes('Ativo'), false)
  harness.closeDrawer()
})
