import { assert, test } from 'orca/testing'
import type { BotNode, FlowEdge, TaskFlowItem } from '../types'
import { buildHandoffCards, renderHandoffsStripHtml, type HandoffCard } from './handoff-view'

function bot(overrides: Partial<BotNode> & { id: string; name: string }): BotNode {
  return {
    folder: overrides.id,
    roleLabel: 'Bot do time',
    agent: 'opencode',
    modelLabel: 'OpenCode Go',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 1,
    needsYouCount: 0,
    ...overrides
  }
}

function item(overrides: Partial<TaskFlowItem> & { number: number; title: string }): TaskFlowItem {
  return {
    ownerBotId: 'bot-a',
    ownerBotName: 'Bot Alfa',
    currentStage: 'autor',
    nextStepLabel: 'Worker executando',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: 1_700_000_000_000,
    ...overrides
  }
}

function edge(overrides: Partial<FlowEdge> & { id: string }): FlowEdge {
  return {
    fromBotId: 'bot-a',
    toBotId: 'bot-b',
    kind: 'handoff',
    active: true,
    label: 'Handoff',
    ...overrides
  }
}

const bots = [
  bot({ id: 'bot-a', name: 'Bot Alfa', hostId: 'local' }),
  bot({ id: 'bot-b', name: 'Bot Beta', hostId: 'local' })
]

test('buildHandoffCards resolve nomes dos bots, ignora edges sem ids e preenche título/chave do item', () => {
  const items = [
    item({ number: 7, title: 'Item de outro dono', ownerBotId: 'bot-c' }),
    item({ number: 7, title: 'Item do remetente', ownerBotId: 'bot-a' }),
    item({ number: 7, title: 'Item do destino', ownerBotId: 'bot-b' }),
    item({ number: 9, title: 'Item avulso', ownerBotId: 'bot-q' })
  ]
  const cards = buildHandoffCards({
    bots,
    items,
    edges: [
      edge({ id: 'e-missing-from', fromBotId: '', toBotId: 'bot-b' }),
      edge({ id: 'e-missing-to', fromBotId: 'bot-a', toBotId: '   ' }),
      edge({
        id: 'e-target',
        fromBotId: 'bot-a',
        toBotId: 'bot-b',
        itemNumber: 7,
        label: 'Revisar entrega'
      }),
      edge({ id: 'e-fallback', fromBotId: 'bot-a', toBotId: 'bot-desconhecido', itemNumber: 9 }),
      edge({ id: 'e-no-item', fromBotId: 'bot-b', toBotId: 'bot-a' })
    ]
  })

  assert.equal(cards.length, 3)
  const byId = new Map(cards.map((card) => [card.id, card]))
  const target = byId.get('e-target')
  assert.ok(target)
  assert.equal(target.fromBot, 'Bot Alfa')
  assert.equal(target.toBot, 'Bot Beta')
  assert.equal(target.itemNumber, 7)
  assert.equal(target.itemTitle, 'Item do destino')
  assert.equal(target.itemOpenKey, 'local:bot-b:7')
  assert.equal(target.kind, 'handoff')
  assert.equal(target.active, true)
  assert.equal(target.label, 'Revisar entrega')

  const fallback = byId.get('e-fallback')
  assert.ok(fallback)
  assert.equal(fallback.toBot, 'bot-desconhecido')
  assert.equal(fallback.itemTitle, 'Item avulso')
  assert.equal(fallback.itemOpenKey, 'bot:bot-q:bot-q:9')

  const noItem = byId.get('e-no-item')
  assert.ok(noItem)
  assert.equal('itemNumber' in noItem, false)
  assert.equal('itemTitle' in noItem, false)
  assert.equal('itemOpenKey' in noItem, false)
})

test('buildHandoffCards ordena por ativo, prioridade de kind, itemNumber desc e id', () => {
  const cards = buildHandoffCards({
    bots,
    items: [],
    edges: [
      edge({ id: 'e-inactive', kind: 'handoff', active: false, itemNumber: 99 }),
      edge({ id: 'e-worker', kind: 'worker-delegation', active: true, itemNumber: 10 }),
      edge({ id: 'e-handoff-2', kind: 'handoff', active: true, itemNumber: 2 }),
      edge({ id: 'e-handoff-9-b', kind: 'handoff', active: true, itemNumber: 9 }),
      edge({ id: 'e-handoff-9-a', kind: 'handoff', active: true, itemNumber: 9 }),
      edge({ id: 'e-return-no-num', kind: 'return-review', active: true }),
      edge({ id: 'e-return-3', kind: 'return-review', active: true, itemNumber: 3 }),
      edge({ id: 'e-release', kind: 'release-trigger', active: true, itemNumber: 1 })
    ]
  })

  assert.deepEqual(
    cards.map((card) => card.id),
    [
      'e-handoff-9-a',
      'e-handoff-9-b',
      'e-handoff-2',
      'e-return-3',
      'e-return-no-num',
      'e-release',
      'e-worker',
      'e-inactive'
    ]
  )
})

test('buildHandoffCards filtra por visibleBotIds em Set, array, vazio e nulo', () => {
  const snapshot = {
    bots,
    items: [],
    edges: [
      edge({ id: 'e-ab', fromBotId: 'bot-a', toBotId: 'bot-b' }),
      edge({ id: 'e-bc', fromBotId: 'bot-b', toBotId: 'bot-c' }),
      edge({ id: 'e-cd', fromBotId: 'bot-c', toBotId: 'bot-d' })
    ]
  }

  assert.deepEqual(
    buildHandoffCards(snapshot, new Set(['bot-b'])).map((card) => card.id),
    ['e-ab', 'e-bc']
  )
  assert.deepEqual(
    buildHandoffCards(snapshot, ['bot-a']).map((card) => card.id),
    ['e-ab']
  )
  assert.deepEqual(buildHandoffCards(snapshot, new Set<string>()), [])
  assert.deepEqual(buildHandoffCards(snapshot, []), [])
  assert.equal(buildHandoffCards(snapshot, null).length, 3)
  assert.equal(buildHandoffCards(snapshot).length, 3)
})

test('renderHandoffsStripHtml oculta faixa vazia e renderiza pílulas clicáveis e spans', () => {
  assert.equal(renderHandoffsStripHtml([]), '')
  assert.equal(renderHandoffsStripHtml([], 'en'), '')

  const cards: HandoffCard[] = [
    {
      id: 'h1',
      fromBotId: 'bot-a',
      fromBot: 'Bot Alfa',
      toBotId: 'bot-b',
      toBot: 'Bot Beta',
      kind: 'handoff',
      active: true,
      label: 'Revisão',
      itemNumber: 7,
      itemTitle: 'Ajustar painel',
      itemOpenKey: 'local:bot-b:7'
    },
    {
      id: 'h2',
      fromBotId: 'bot-b',
      fromBot: 'Bot Beta',
      toBotId: 'bot-c',
      toBot: 'Bot Gama',
      kind: 'return-review',
      active: false,
      label: 'Retorno'
    }
  ]

  const pt = renderHandoffsStripHtml(cards, 'pt-BR')
  assert.match(pt, /<div class="handoffs-strip">/)
  assert.match(pt, /Handoffs ativos \(1\)/)
  assert.match(
    pt,
    /<button type="button" class="handoff-pill is-active" data-open-item="local:bot-b:7" title="Revisão · #7 · Ajustar painel">Bot Alfa → Bot Beta · #7<\/button>/
  )
  assert.match(
    pt,
    /<span class="handoff-pill" title="Retorno">Bot Beta → Bot Gama<\/span>/
  )

  const en = renderHandoffsStripHtml(cards, 'en')
  assert.match(en, /Active handoffs \(1\)/)

  const inactiveOnly = renderHandoffsStripHtml([cards[1]], 'pt-BR')
  assert.match(inactiveOnly, /Handoffs \(1\)/)
  assert.equal(inactiveOnly.includes('Handoffs ativos'), false)
  const inactiveEn = renderHandoffsStripHtml([cards[1]], 'en')
  assert.match(inactiveEn, /Handoffs \(1\)/)
  assert.equal(inactiveEn.includes('Active handoffs'), false)
})

test('renderHandoffsStripHtml escapa todo texto dinâmico contra XSS', () => {
  const malicious: HandoffCard = {
    id: 'h-xss',
    fromBotId: 'bot-a',
    fromBot: `<img src=x onerror="alert('x')"> &`,
    toBotId: 'bot-b',
    toBot: 'Dev > Ops',
    kind: 'handoff',
    active: true,
    label: `"x" <b>label</b>`,
    itemNumber: 3,
    itemTitle: '<script>alert(1)</script>',
    itemOpenKey: `local:"><svg onload=alert(1)>:3`
  }
  const html = renderHandoffsStripHtml([malicious], 'pt-BR')
  assert.equal(html.includes('<img'), false)
  assert.equal(html.includes('<script'), false)
  assert.equal(html.includes('<svg'), false)
  assert.equal(html.includes('<b>'), false)
  assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt; &amp;'))
  assert.ok(html.includes('Dev &gt; Ops'))
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.ok(html.includes('data-open-item="local:&quot;&gt;&lt;svg onload=alert(1)&gt;:3"'))
  assert.ok(html.includes('title="&quot;x&quot; &lt;b&gt;label&lt;/b&gt; · #3 · &lt;script&gt;'))
})
