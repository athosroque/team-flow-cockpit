import { assert, test } from 'orca/testing'
import type { BotNode, FlowEdge, TaskFlowItem } from '../types'
import {
  buildHandoffCards,
  findActiveHandoffForItem,
  handoffRelatedBotIds,
  renderHandoffLinkPillHtml,
  renderHandoffsBarHtml,
  type HandoffCard
} from './handoff-view'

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

test('renderHandoffsBarHtml oculta com 0 handoffs ativos e renderiza avatar/sigla, nomes, seta e #item', () => {
  assert.equal(renderHandoffsBarHtml([]), '')
  assert.equal(renderHandoffsBarHtml([], 'en'), '')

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
      itemOpenKey: 'local:bot-b:7',
      toFolder: 'bot-beta',
      toHostId: 'local'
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

  // Sem nenhum ativo a barra some por completo (mesmo havendo handoff inativo).
  assert.equal(renderHandoffsBarHtml([cards[1]], 'pt-BR'), '')
  assert.equal(renderHandoffsBarHtml([cards[1]], 'en'), '')

  const pt = renderHandoffsBarHtml(cards, 'pt-BR')
  assert.match(pt, /<div class="handoffs-bar" data-dom-key="handoffs-bar" role="region"/)
  assert.ok(pt.includes('● Em handoff (1)'))
  assert.ok(pt.includes('data-handoff-from="bot-a"'))
  assert.ok(pt.includes('data-handoff-to="bot-b"'))
  assert.ok(pt.includes('data-open-item="local:bot-b:7"'))
  assert.ok(pt.includes('>BA</span>'), 'sigla do remetente quando não há imagem')
  assert.ok(pt.includes('>BB</span>'), 'sigla do destinatário quando não há imagem')
  assert.ok(pt.indexOf('Bot Alfa') < pt.indexOf('→'))
  assert.ok(pt.indexOf('→') < pt.indexOf('Bot Beta'))
  assert.ok(pt.includes('<span class="handoff-item-badge">#7</span>'))
  assert.ok(pt.includes('title="Revisão · #7 · Ajustar painel"'))
  assert.equal(pt.includes('Bot Gama'), false, 'handoff inativo fora da barra')

  const en = renderHandoffsBarHtml(cards, 'en')
  assert.ok(en.includes('● In handoff (1)'))
})

test('buildHandoffCards usa direção remetente → destinatário e resolve avatar/sigla dos bots', () => {
  const cards = buildHandoffCards({
    bots: [
      bot({ id: 'bot-lead', name: 'Team lead-3D', accentHex: '#111111', hostId: 'local' }),
      bot({ id: 'bot-dev', name: 'Orca-Dev', accentHex: '#222222', hostId: 'local' })
    ],
    items: [item({ number: 121, title: 'Card e handoffs', ownerBotId: 'bot-lead' })],
    edges: [
      edge({
        id: 'worker:ctx_1',
        fromBotId: 'bot-lead',
        toBotId: 'bot-dev',
        kind: 'worker-delegation',
        itemNumber: 121
      })
    ]
  })
  assert.equal(cards.length, 1)
  const card = cards[0]
  assert.equal(card.fromBot, 'Team lead-3D')
  assert.equal(card.toBot, 'Orca-Dev')
  assert.equal(card.fromAccent, '#111111')
  assert.equal(card.toAccent, '#222222')
  assert.equal(card.itemNumber, 121)
  assert.equal(card.itemOpenKey, 'local:bot-lead:121')
  const html = renderHandoffsBarHtml(cards, 'pt-BR')
  assert.ok(html.indexOf('Team lead-3D') < html.indexOf('→'))
  assert.ok(html.indexOf('→') < html.indexOf('Orca-Dev'))
  assert.ok(html.includes('>TL</span>'))
  assert.ok(html.includes('>OD</span>'))
  assert.ok(html.includes('#121'))
})

test('renderHandoffLinkPillHtml exibe siglas e direção remetente → destinatário no VÍNCULO', () => {
  const card: HandoffCard = {
    id: 'worker:ctx_1',
    fromBotId: 'bot-lead',
    fromBot: 'Team lead-3D',
    toBotId: 'bot-dev',
    toBot: 'Orca-Dev',
    kind: 'worker-delegation',
    active: true,
    label: 'ctx_1 · Local',
    itemNumber: 121,
    itemTitle: 'Card e handoffs',
    itemOpenKey: 'local:bot-lead:121'
  }
  const html = renderHandoffLinkPillHtml(card)
  const body = html.replace(/title="[^"]*"/, '')
  assert.ok(html.includes('>TL</span>'))
  assert.ok(html.includes('>OD</span>'))
  assert.ok(body.indexOf('>TL</span>') < body.indexOf('→'))
  assert.ok(body.indexOf('→') < body.indexOf('>OD</span>'))
  assert.ok(html.includes('>Orca-Dev</span>'))
  assert.ok(html.includes('title="Team lead-3D → Orca-Dev · #121 · Card e handoffs · ctx_1 · Local"'))
})

test('findActiveHandoffForItem e handoffRelatedBotIds resolvem o item e os dois bots', () => {
  const active: HandoffCard = {
    id: 'h-active',
    fromBotId: 'bot-lead',
    fromBot: 'Team lead-3D',
    toBotId: 'bot-dev',
    toBot: 'Orca-Dev',
    kind: 'worker-delegation',
    active: true,
    label: '',
    itemNumber: 121,
    itemOpenKey: 'local:bot-lead:121'
  }
  const inactive: HandoffCard = { ...active, id: 'h-off', active: false }
  const cards = [inactive, active]
  const found = findActiveHandoffForItem(
    cards,
    { number: 121, ownerBotId: 'bot-lead' },
    'local:bot-lead:121'
  )
  assert.equal(found?.id, 'h-active')
  assert.equal(
    findActiveHandoffForItem([inactive], { number: 121, ownerBotId: 'bot-lead' }, 'local:bot-lead:121'),
    undefined
  )
  assert.equal(
    findActiveHandoffForItem(cards, { number: 999, ownerBotId: 'bot-lead' }, 'local:bot-lead:999'),
    undefined
  )
  assert.deepEqual(handoffRelatedBotIds(active), ['bot-lead', 'bot-dev'])
  assert.deepEqual(handoffRelatedBotIds({ fromBotId: 'bot-a', toBotId: 'bot-a' }), ['bot-a'])
  assert.deepEqual(handoffRelatedBotIds({ fromBotId: '', toBotId: '' }), [])
})

test('pílula de handoff sem item vinculado vira botão que abre o chat do destinatário', () => {
  const card: HandoffCard = {
    id: 'h-chat',
    fromBotId: 'bot-lead',
    fromBot: 'Team lead-3D',
    toBotId: 'bot-dev',
    toBot: 'Orca-Dev',
    kind: 'worker-delegation',
    active: true,
    label: 'Handoff',
    toFolder: 'orca-dev',
    toHostId: 'local'
  }
  const html = renderHandoffsBarHtml([card], 'pt-BR')
  assert.ok(html.includes('data-open-bot="bot-dev"'))
  assert.ok(html.includes('data-bot-name="Orca-Dev"'))
  assert.ok(html.includes('data-bot-folder="orca-dev"'))
  assert.ok(html.includes('data-host-id="local"'))
  assert.ok(html.includes('title="Handoff"'))
  assert.equal(html.includes('data-open-item'), false)
})

test('renderHandoffsBarHtml e renderHandoffLinkPillHtml escapam todo texto dinâmico contra XSS', () => {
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
  for (const html of [renderHandoffsBarHtml([malicious], 'pt-BR'), renderHandoffLinkPillHtml(malicious)]) {
    assert.equal(html.includes('<img'), false)
    assert.equal(html.includes('<script'), false)
    assert.equal(html.includes('<svg'), false)
    assert.equal(html.includes('<b>'), false)
    assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt; &amp;'))
    assert.ok(html.includes('Dev &gt; Ops'))
  }
  const bar = renderHandoffsBarHtml([malicious], 'pt-BR')
  assert.ok(bar.includes('data-open-item="local:&quot;&gt;&lt;svg onload=alert(1)&gt;:3"'))
  assert.ok(bar.includes('title="&quot;x&quot; &lt;b&gt;label&lt;/b&gt; · #3 · &lt;script&gt;'))
  const link = renderHandoffLinkPillHtml(malicious)
  assert.ok(link.includes('title="&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt; &amp; → Dev &gt; Ops'))
})
