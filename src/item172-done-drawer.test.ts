import { assert, test } from 'orca/testing'
import { getPanelStrings } from './data/i18n'
import { doneHistoryItemToDrawerItem } from './data/done-history'
import type { BotNode, DoneHistoryItem, TaskFlowItem, TelemetrySnapshot } from './types'
import { doneHistoryRowHtml, kanbanPrCiInfo } from './panel/board-views'
import { drawerDoneBlockHtml, drawerPrChecksPillHtml, drawerStageStepperHtml, itemTimeValueHtml } from './panel/item-drawer-parts'
import { resolvePrChecksDisplay } from './data/pr-ci-filters'

const NOW = Date.UTC(2026, 0, 15, 12, 0, 0)

function makeBot(overrides: Partial<BotNode> = {}): BotNode {
  return {
    id: 'bot-lead',
    folder: 'team-lead',
    name: 'Team Lead',
    roleLabel: 'Coordenação',
    agent: 'opencode',
    modelLabel: '',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' },
    accentHex: '#336699',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    ...overrides
  }
}

function makeDone(overrides: Partial<DoneHistoryItem> = {}): DoneHistoryItem {
  return {
    key: 'bot-lead#1',
    number: 1,
    title: 'Entregar fluxo',
    status: 'done',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Team Lead',
    createdAtMs: NOW - 4_800_000,
    updatedAtMs: NOW,
    closedAtMs: NOW,
    ...overrides
  }
}

function makeSnap(): TelemetrySnapshot {
  return {
    generatedAtMs: NOW,
    revision: 1,
    bots: [
      makeBot(),
      makeBot({
        id: 'bot-dev',
        folder: 'orca-dev',
        name: 'Orca-Dev',
        roleLabel: 'Desenvolvimento',
        avatar: { kind: 'asset', src: 'assets/bot-mascots/C1.svg' },
        accentHex: '#0284c7'
      }),
      makeBot({
        id: 'bot-validador',
        folder: 'validador-entregas',
        name: 'Validador Entregas',
        roleLabel: 'Validação',
        avatar: { kind: 'asset', src: 'assets/bot-mascots/B1.svg' },
        accentHex: '#0f766e'
      })
    ],
    sessionBots: {
      'sess-dev': { botId: 'bot-dev', botName: 'Orca-Dev', accentHex: '#0284c7' },
      'sess-val': { botId: 'bot-validador', botName: 'Validador Entregas', accentHex: '#0f766e' }
    },
    items: [],
    edges: [],
    summary: { needsYou: 0, inProgress: 0, waiting: 0, activeWorkersLocal: 0, activeWorkersSsh: 0 },
    warnings: []
  }
}

test('Finalizados: card exibe pilha de participantes reais com anéis semânticos, tooltip e duração total', () => {
  const str = getPanelStrings('pt-BR')
  const item = makeDone({
    key: 'bot-lead#172',
    number: 172,
    status: 'done',
    assigneeBotName: 'Validador Entregas',
    usage: {
      timeStatus: 'closed',
      createdAtMs: NOW - 4_800_000,
      closedAtMs: NOW,
      delegatedSessions: [
        { sessionId: 'sess-dev', messageId: 'msg-dev', depth: 1, createdAtMs: NOW - 4_700_000 },
        { sessionId: 'sess-val', messageId: 'msg-val', depth: 2, createdAtMs: NOW - 2_000_000 }
      ]
    }
  })
  const html = doneHistoryRowHtml(item, makeSnap(), str, NOW)
  assert.ok(html.includes('data-done-participants="3"'))
  assert.equal((html.match(/class="done-participant-avatar /g) ?? []).length, 3)
  assert.ok(html.includes('done-participant-avatar tone-blue'))
  assert.ok(html.includes('done-participant-avatar tone-green'))
  assert.ok(html.includes('done-participant-avatar tone-purple'))
  assert.ok(html.includes('data-participant-role="owner"'))
  assert.ok(html.includes('data-participant-role="executor"'))
  assert.ok(html.includes('data-participant-role="validator"'))
  assert.ok(
    html.includes(
      'title="Bots participantes: Team Lead (dono) · Orca-Dev (executor) · Validador Entregas (validador)"'
    )
  )
  assert.ok(html.includes('data-done-duration="1"'))
  assert.ok(html.includes('>1h20m<'))
  assert.equal(html.includes('>Team Lead<'), true)
})

test('Finalizados edge: Concluído sem handoffs extras exibe apenas o bot dono, sem duplicar avatares', () => {
  const str = getPanelStrings('pt-BR')
  const item = makeDone({
    key: 'bot-lead#173',
    number: 173,
    assigneeBotName: 'Team Lead',
    usage: undefined
  })
  const html = doneHistoryRowHtml(item, makeSnap(), str, NOW)
  assert.ok(html.includes('data-done-participants="1"'))
  assert.equal((html.match(/class="done-participant-avatar /g) ?? []).length, 1)
  assert.ok(html.includes('title="Bots participantes: Team Lead (dono)"'))
  assert.equal(html.includes('Orca-Dev'), false)
  assert.equal(html.includes('Validador Entregas'), false)
  assert.equal(html.includes('done-participant-stack') && html.includes('avatar xs'), true)
})

test('Drawer stepper compacto: Concluído fica 4/4 verde e nunca preso em 2·Revisão', () => {
  const pt = getPanelStrings('pt-BR')
  const en = getPanelStrings('en')
  const doneItem = makeDone({ number: 174, status: 'done' })
  const doneDrawer = doneHistoryItemToDrawerItem(doneItem, makeSnap().bots)
  const doneHtml = drawerStageStepperHtml(
    { ...doneDrawer, status: 'done', currentStage: 'auditor' },
    pt
  )
  assert.ok(doneHtml.includes('data-drawer-progress="4/4"'))
  assert.ok(doneHtml.includes('data-drawer-active-step="4"'))
  assert.equal((doneHtml.match(/data-drawer-step="/g) ?? []).length, 4)
  assert.equal((doneHtml.match(/is-done/g) ?? []).length, 4)
  assert.ok(doneHtml.includes('1·Aberto'))
  assert.ok(doneHtml.includes('2·Execução'))
  assert.ok(doneHtml.includes('3·Revisão'))
  assert.ok(doneHtml.includes('4·Concluído'))
  assert.equal(doneHtml.includes('is-pending'), false)
  assert.equal(doneHtml.includes('is-current'), false)

  const enDoneHtml = drawerStageStepperHtml(
    { ...doneDrawer, status: 'done', currentStage: 'auditor' },
    en
  )
  assert.ok(enDoneHtml.includes('1·Open'))
  assert.ok(enDoneHtml.includes('2·Execution'))
  assert.ok(enDoneHtml.includes('3·Review'))
  assert.ok(enDoneHtml.includes('4·Done'))

  const activeHtml = drawerStageStepperHtml(
    { status: 'in-progress', currentStage: 'autor' },
    pt
  )
  assert.ok(activeHtml.includes('data-drawer-progress="2/4"'))
  assert.ok(activeHtml.includes('data-drawer-step="1" data-drawer-step-state="done"'))
  assert.ok(activeHtml.includes('data-drawer-step="2" data-drawer-step-state="current"'))
  assert.ok(activeHtml.includes('data-drawer-step="3" data-drawer-step-state="pending"'))

  const gateHtml = drawerStageStepperHtml(
    { status: 'needs-you', currentStage: 'human-gate' },
    pt
  )
  assert.ok(gateHtml.includes('data-drawer-progress="3/4"'))
  assert.ok(gateHtml.includes('data-drawer-step="3" data-drawer-step-state="current"'))
  assert.ok(gateHtml.includes('data-drawer-step="2" data-drawer-step-state="done"'))
})

test('Drawer CI coerente: MERGED com checks vazios/pending mostra CI aprovado; PR aberto com FAILURE sinaliza falha', () => {
  const pt = getPanelStrings('pt-BR')
  const en = getPanelStrings('en')

  const mergedPending = drawerPrChecksPillHtml(resolvePrChecksDisplay('MERGED', 'pending'), pt)
  assert.ok(mergedPending.includes('✓ CI aprovado'))
  assert.ok(mergedPending.includes('data-ci-normalized="1"'))
  assert.equal(mergedPending.includes('pendentes'), false)
  assert.equal(mergedPending.includes('checks: pendentes'), false)

  const mergedEmpty = drawerPrChecksPillHtml(resolvePrChecksDisplay('merged', ''), pt)
  assert.ok(mergedEmpty.includes('✓ CI aprovado'))
  assert.ok(mergedEmpty.includes('data-ci-normalized="0"'))

  const openFailure = drawerPrChecksPillHtml(resolvePrChecksDisplay('open', 'FAILURE'), pt)
  assert.ok(openFailure.includes('✗ checks: falharam'))
  assert.ok(openFailure.includes('is-failing'))
  assert.equal(openFailure.includes('CI aprovado'), false)

  const openPending = drawerPrChecksPillHtml(resolvePrChecksDisplay('open', 'pending'), pt)
  assert.ok(openPending.includes('… checks: pendentes'))

  const enMerged = drawerPrChecksPillHtml(resolvePrChecksDisplay('merged', 'pending'), en)
  assert.ok(enMerged.includes('✓ CI passed'))

  const mergedItem: TaskFlowItem = {
    number: 175,
    title: 'PR mergeado',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Team Lead',
    currentStage: 'auditor',
    nextStepLabel: 'Concluído',
    status: 'done',
    progressPct: 100,
    linkedDispatches: [],
    updatedAtMs: NOW,
    linkedPrState: 'merged',
    linkedPrChecks: 'pending'
  }
  const kanbanMerged = kanbanPrCiInfo(mergedItem, {})
  assert.equal(kanbanMerged.tone, 'ok')
  assert.equal(kanbanMerged.glyph, '✓')
  assert.equal(kanbanMerged.label, 'aprovados')
  assert.equal(kanbanMerged.label.includes('pendentes'), false)

  const openFailingItem: TaskFlowItem = {
    ...mergedItem,
    status: 'in-progress',
    linkedPrState: 'open',
    linkedPrChecks: 'failure'
  }
  const kanbanFailing = kanbanPrCiInfo(openFailingItem, {})
  assert.equal(kanbanFailing.tone, 'fail')
  assert.equal(kanbanFailing.label, 'falharam')
})

test('Drawer Item 182: PRONTO QUANDO com introdução mantém contagem 3 e não numera a introdução', () => {
  const str = getPanelStrings('pt-BR')
  const item: TaskFlowItem = {
    number: 182,
    title: 'Coerência visual',
    status: 'in-progress',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Team Lead',
    updatedAtMs: NOW
  }
  const html = drawerDoneBlockHtml(
    item,
    str,
    true,
    'Entrega focada (onda 2, bloco B): (1) critério A; (2) critério B; (3) critério C'
  )
  assert.ok(html.includes('Pronto quando (3 critérios)'))
  assert.equal(html.includes('4 critérios'), false)
  assert.ok(html.includes('class="done-intro"'))
  assert.equal((html.match(/class="done-num"/g) ?? []).length, 3)
  assert.ok(html.includes('class="done-num" aria-hidden="true">1</span>'))
  assert.ok(html.includes('class="done-num" aria-hidden="true">3</span>'))
  assert.equal(html.includes('class="done-num" aria-hidden="true">4</span>'), false)
})

test('Drawer tempo: fallback de item concluído exibe duração e janela em BRT (nunca UTC cru)', () => {
  const drawer = doneHistoryItemToDrawerItem(
    makeDone({ number: 176, status: 'done', usage: undefined }),
    makeSnap().bots
  )
  const html = itemTimeValueHtml(drawer)
  assert.ok(html.includes('>1h20m<'))
  assert.ok(html.includes('BRT'))
  assert.ok(html.includes('criado '))
  assert.ok(html.includes('→ fechado '))
  assert.equal(html.includes('UTC'), false)
})
