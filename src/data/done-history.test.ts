import { assert, test } from 'orca/testing'
import type { BotNode, DoneHistoryItem, RawItem } from '../types'
import {
  doneHistoryItemToDrawerItem,
  filterDoneHistoryItems,
  formatDoneHistoryDuration,
  normalizeDoneHistoryItems,
  normalizeDoneHistoryWindow
} from './done-history'
import type { DoneHistoryWindow } from '../types'

function makeBot(overrides: Partial<BotNode> = {}): BotNode {
  return {
    id: 'bot-lead',
    folder: 'bots/lead-bot',
    name: 'Lead Bot',
    roleLabel: 'Coordenação',
    agent: 'opencode',
    modelLabel: 'vendor/model-x',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#336699',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    ...overrides
  }
}

function rawItem(overrides: Record<string, unknown> = {}): RawItem {
  return {
    number: 1,
    title: 'Item',
    status: 'done',
    ...overrides
  } as unknown as RawItem
}

function makeDone(overrides: Partial<DoneHistoryItem> = {}): DoneHistoryItem {
  return {
    key: 'bot-lead#1',
    number: 1,
    title: 'Item finalizado',
    status: 'done',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Lead Bot',
    createdAtMs: 1_900_000_000_000,
    updatedAtMs: 2_000_000_000_000,
    closedAtMs: 2_000_000_000_000,
    ...overrides
  }
}

const NOW = Date.UTC(2026, 0, 15, 12, 0, 0)
const HOUR = 3_600_000
const DAY = 24 * HOUR

test('normalizeDoneHistoryItems filtra só done/cancelled, ignora abertos e ordena por fechamento', () => {
  const bots = [
    makeBot({ id: 'bot-lead', name: 'Lead Bot', hostKind: 'local' }),
    makeBot({ id: 'bot-dev', name: 'Dev Bot', hostKind: 'ssh' })
  ]
  const items = normalizeDoneHistoryItems(
    {
      'local:Lead Bot': [
        rawItem({
          number: 10,
          title: 'Entregar autenticação',
          status: 'done',
          updatedAt: 2_000_000_000_000,
          links: [
            {
              kind: 'pr',
              pr: {
                url: 'https://github.com/acme/demo-app/pull/12',
                ref: 'acme/demo-app#12',
                state: 'merged'
              }
            }
          ],
          closeNote: 'Validado em produção'
        }),
        rawItem({ number: 11, title: 'Em curso', status: 'in-progress' }),
        rawItem({ number: 12, title: 'Aguardando', status: 'waiting' }),
        rawItem({ number: 13, title: 'Needs you', status: 'needs-you' }),
        rawItem({ number: 14, title: 'Planejado', status: 'planned' }),
        rawItem({ number: 15, title: 'Bloqueado', status: 'blocked' }),
        rawItem({
          number: 16,
          title: 'Cancelado com razão',
          status: ' CANCELED ',
          createdAt: 1_900_000_000_000,
          updatedAt: 2_100_000_000_000,
          closedAt: 2_150_000_000_000,
          cancelReason: 'Escopo mudou',
          links: [{ kind: 'pr', url: 'https://github.com/acme/old-app/pull/44' }]
        }),
        rawItem({
          number: 17,
          title: 'URL perigosa',
          status: 'done',
          updatedAt: 2_050_000_000_000,
          links: [
            { kind: 'pr', pr: 'javascript:alert(1)' },
            { kind: 'pr', pr: { url: 'file:///etc/passwd' } },
            { kind: 'pr', pr: { url: 'data:text/html,<script>alert(1)</script>' } }
          ]
        })
      ],
      'Dev Bot': [
        rawItem({
          number: 20,
          title: 'Trabalho no worktree',
          status: 'done',
          createdAt: 2_180_000_000_000,
          updatedAt: 2_190_000_000_000,
          closed_at: 2_200_000_000_000,
          links: [{ kind: 'worktree', ref: 'wt-9::/home/dev/projects/acme-workshop' }],
          wait: { text: 'Nota de espera' }
        }),
        rawItem({
          number: 21,
          title: 'Corrigir login em acme/panel-app',
          status: 'done',
          updatedAt: 2_000_000_000_000,
          resolution: 'Resolvido',
          links: [{ kind: 'pr', pr: { ref: 'acme/panel-app#7', state: 'open' } }]
        })
      ]
    },
    bots
  )

  assert.deepEqual(
    items.map((item) => item.number),
    [20, 16, 17, 21, 10],
    'ordena por fechamento desc (empate: updatedAt desc, number desc)'
  )
  assert.equal(items.length, 5, 'itens abertos são ignorados')

  const first = items[0]
  assert.equal(first.key, 'bot-dev#20')
  assert.equal(first.status, 'done')
  assert.equal(first.ownerBotId, 'bot-dev')
  assert.equal(first.ownerBotName, 'Dev Bot')
  assert.equal(first.hostKind, 'ssh')
  assert.equal(first.repoName, 'acme-workshop')
  assert.equal(first.closeNote, 'Nota de espera')
  assert.equal(first.createdAtMs, 2_180_000_000_000)
  assert.equal(first.updatedAtMs, 2_190_000_000_000)
  assert.equal(first.closedAtMs, 2_200_000_000_000)

  const cancelled = items[1]
  assert.equal(cancelled.key, 'bot-lead#16')
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.ownerBotId, 'bot-lead')
  assert.equal(cancelled.ownerBotName, 'Lead Bot')
  assert.equal(cancelled.hostKind, 'local')
  assert.equal(cancelled.createdAtMs, 1_900_000_000_000)
  assert.equal(cancelled.updatedAtMs, 2_100_000_000_000)
  assert.equal(cancelled.closedAtMs, 2_150_000_000_000)
  assert.equal(cancelled.closeNote, 'Escopo mudou')
  assert.equal(cancelled.linkedPrUrl, 'https://github.com/acme/old-app/pull/44')
  assert.equal(cancelled.linkedPrNumber, 44)
  assert.equal(cancelled.repoName, 'old-app')

  const dangerous = items[2]
  assert.equal(dangerous.number, 17)
  assert.equal(dangerous.linkedPrUrl, undefined)
  assert.equal(dangerous.createdAtMs, 2_050_000_000_000)
  assert.equal(dangerous.closedAtMs, 2_050_000_000_000)

  const prItem = items[3]
  assert.equal(prItem.number, 21)
  assert.equal(prItem.linkedPrUrl, 'https://github.com/acme/panel-app/pull/7')
  assert.equal(prItem.linkedPrNumber, 7)
  assert.equal(prItem.linkedPrState, 'open')
  assert.equal(prItem.linkedPrRef, 'acme/panel-app#7')
  assert.equal(prItem.repoName, 'panel-app')
  assert.equal(prItem.closeNote, 'Resolvido')
  assert.equal(prItem.createdAtMs, 2_000_000_000_000)
  assert.equal(prItem.closedAtMs, 2_000_000_000_000)

  const prItemWithUrl = items[4]
  assert.equal(prItemWithUrl.number, 10)
  assert.equal(prItemWithUrl.linkedPrUrl, 'https://github.com/acme/demo-app/pull/12')
  assert.equal(prItemWithUrl.linkedPrNumber, 12)
  assert.equal(prItemWithUrl.linkedPrState, 'merged')
  assert.equal(prItemWithUrl.linkedPrRef, 'acme/demo-app#12')
  assert.equal(prItemWithUrl.repoName, 'demo-app')
  assert.equal(prItemWithUrl.closeNote, 'Validado em produção')
})

test('normalizeDoneHistoryItems resolve por bot.id, extrai close_note/reason e corta em <= 400 chars', () => {
  const bots = [makeBot({ id: 'bot-lead', name: 'Lead Bot' })]
  const longNote = 'x'.repeat(500)
  const items = normalizeDoneHistoryItems(
    {
      'bot-lead': [
        rawItem({
          number: 1,
          title: 'A',
          status: 'DONE',
          updatedAt: 2_000_000_000_000,
          close_note: longNote
        }),
        rawItem({
          number: 2,
          title: 'B',
          status: 'cancelled',
          updatedAt: 2_000_000_000_000,
          reason: 'Motivo direto'
        }),
        rawItem({
          number: 3,
          title: 'C',
          status: 'done',
          updatedAt: 2_000_000_000_000,
          owner: { botId: 'bot-other', name: 'Other Bot' }
        })
      ]
    },
    bots
  )
  const first = items.find((item) => item.number === 1)
  assert.equal(first?.ownerBotId, 'bot-lead')
  assert.equal(first?.ownerBotName, 'Lead Bot')
  assert.equal(first?.closeNote?.length, 400)
  assert.ok(first?.closeNote?.endsWith('…'))
  assert.equal(items.find((item) => item.number === 2)?.closeNote, 'Motivo direto')
  const overridden = items.find((item) => item.number === 3)
  assert.equal(overridden?.ownerBotId, 'bot-other')
  assert.equal(overridden?.ownerBotName, 'Other Bot')
  assert.equal(overridden?.key, 'bot-other#3')
  assert.notEqual(first?.key, overridden?.key)
})

function filterFixture(): DoneHistoryItem[] {
  return [
    makeDone({
      key: 'bot-lead#42',
      number: 42,
      title: 'Corrigir autenticação',
      ownerBotId: 'bot-lead',
      ownerBotName: 'Lead Bot',
      repoName: 'acme/demo-app',
      linkedPrNumber: 123,
      linkedPrRef: 'acme/demo-app#123',
      linkedPrUrl: 'https://github.com/acme/demo-app/pull/123',
      closeNote: 'Deploy validado em produção',
      createdAtMs: NOW - 5 * HOUR,
      updatedAtMs: NOW - 1 * HOUR,
      closedAtMs: NOW - 1 * HOUR
    }),
    makeDone({
      key: 'bot-dev#43',
      number: 43,
      title: 'Migrar checkout',
      status: 'cancelled',
      ownerBotId: 'bot-dev',
      ownerBotName: 'Dev Bot',
      repoName: 'acme/old-app',
      closeNote: 'Cancelado por mudança de escopo',
      createdAtMs: NOW - 3 * DAY,
      updatedAtMs: NOW - 2 * DAY,
      closedAtMs: NOW - 2 * DAY
    }),
    makeDone({
      key: 'bot-dev#44',
      number: 44,
      title: 'Ajustar filtro de relatórios',
      ownerBotId: 'bot-dev',
      ownerBotName: 'Dev Bot',
      repoName: 'acme/demo-app',
      createdAtMs: NOW - 15 * DAY,
      updatedAtMs: NOW - 10 * DAY,
      closedAtMs: NOW - 10 * DAY
    }),
    makeDone({
      key: 'bot-lead#45',
      number: 45,
      title: 'Experimento antigo',
      status: 'cancelled',
      ownerBotId: 'bot-lead',
      ownerBotName: 'Lead Bot',
      repoName: 'acme/lab',
      closeNote: 'Substituído por outra abordagem',
      createdAtMs: NOW - 60 * DAY,
      updatedAtMs: NOW - 40 * DAY,
      closedAtMs: NOW - 40 * DAY
    }),
    makeDone({
      key: 'bot-lead#46',
      number: 46,
      title: 'Revisar entrega final',
      ownerBotId: 'bot-lead',
      ownerBotName: 'Lead Bot',
      repoName: 'acme/demo-app',
      createdAtMs: NOW - 6 * HOUR,
      updatedAtMs: NOW - 3 * HOUR,
      closedAtMs: undefined
    })
  ]
}

test('filterDoneHistoryItems aplica janelas enxutas 12h, 24h e 7d sobre closedAtMs/updatedAtMs', () => {
  const items = filterFixture()
  const numbers = (window: DoneHistoryWindow) =>
    filterDoneHistoryItems(items, { window, outcome: 'all', now: NOW }).map((item) => item.number)
  assert.deepEqual(numbers('12h'), [42, 46])
  assert.deepEqual(numbers('24h'), [42, 46])
  assert.deepEqual(numbers('7d'), [42, 43, 46])
  assert.equal(normalizeDoneHistoryWindow('12h'), '12h')
  assert.equal(normalizeDoneHistoryWindow('24h'), '24h')
  assert.equal(normalizeDoneHistoryWindow('7d'), '7d')
})

test('filterDoneHistoryItems: janela legada/desconhecida (30d, all, vazio) faz fallback para 12h', () => {
  const items = filterFixture()
  const numbers = (window: string) =>
    filterDoneHistoryItems(items, { window: window as DoneHistoryWindow, outcome: 'all', now: NOW }).map(
      (item) => item.number
    )
  for (const legacy of ['30d', 'all', '', 'unknown']) {
    assert.equal(normalizeDoneHistoryWindow(legacy), '12h', `fallback 12h para ${legacy}`)
    assert.deepEqual(numbers(legacy), [42, 46], `janela legada ${legacy} nunca amplia o histórico`)
  }
  assert.equal(normalizeDoneHistoryWindow('7D'), '7d')
})

test('filterDoneHistoryItems aplica desfecho done/cancelled/all', () => {
  const items = filterFixture()
  const numbers = (outcome: 'all' | 'done' | 'cancelled') =>
    filterDoneHistoryItems(items, { window: '7d', outcome, now: NOW }).map((item) => item.number)
  assert.deepEqual(numbers('all'), [42, 43, 46])
  assert.deepEqual(numbers('done'), [42, 46])
  assert.deepEqual(numbers('cancelled'), [43])
})

test('filterDoneHistoryItems combina botId, repoFilter normalizado e busca AND', () => {
  const items = filterFixture()
  const numbers = (opts: {
    window?: DoneHistoryWindow
    outcome?: 'all' | 'done' | 'cancelled'
    query?: string
    repoFilter?: string
    botId?: string | null
  }) =>
    filterDoneHistoryItems(items, {
      window: opts.window ?? '7d',
      outcome: opts.outcome ?? 'all',
      query: opts.query,
      repoFilter: opts.repoFilter,
      botId: opts.botId,
      now: NOW
    }).map((item) => item.number)

  assert.deepEqual(numbers({ botId: 'bot-dev' }), [43])
  assert.deepEqual(numbers({ botId: 'all' }), [42, 43, 46])
  assert.deepEqual(numbers({ botId: null }), [42, 43, 46])
  assert.deepEqual(numbers({ botId: '' }), [42, 43, 46])
  assert.deepEqual(numbers({ botId: 'bot-dev', window: '24h' }), [])

  assert.deepEqual(numbers({ repoFilter: 'acme/demo-app' }), [42, 46])
  assert.deepEqual(numbers({ repoFilter: 'ACME/Demo-App' }), [42, 46])
  assert.deepEqual(numbers({ repoFilter: 'all' }), [42, 43, 46])
  assert.deepEqual(numbers({ repoFilter: '' }), [42, 43, 46])

  assert.deepEqual(numbers({ query: 'autenticacao' }), [42])
  assert.deepEqual(numbers({ query: 'mudanca' }), [43])
  assert.deepEqual(numbers({ query: '#42' }), [42])
  assert.deepEqual(numbers({ query: '42' }), [42])
  assert.deepEqual(numbers({ query: 'pr#123' }), [42])
  assert.deepEqual(numbers({ query: 'pr 123' }), [42])
  assert.deepEqual(numbers({ query: 'escopo' }), [43])
  assert.deepEqual(numbers({ query: 'lead bot' }), [42, 46])
  assert.deepEqual(numbers({ query: 'demo deploy' }), [42])
  assert.deepEqual(numbers({ query: 'demo nada' }), [])
})

test('filterDoneHistoryItems: janelas temporais ignoram timestamps zerados, inclusive legado', () => {
  const zero = makeDone({ key: 'bot-lead#1', number: 1, createdAtMs: 0, updatedAtMs: 0, closedAtMs: 0 })
  for (const window of ['12h', '24h', '7d'] as const) {
    assert.deepEqual(
      filterDoneHistoryItems([zero], { window, outcome: 'all', now: NOW }),
      []
    )
  }
  for (const legacy of ['30d', 'all', ''] as const) {
    assert.deepEqual(
      filterDoneHistoryItems([zero], { window: legacy as DoneHistoryWindow, outcome: 'all', now: NOW }),
      []
    )
  }
})

test('formatDoneHistoryDuration formata duração total real em formato enxuto a partir de usage/timestamps', () => {
  assert.equal(
    formatDoneHistoryDuration({
      createdAtMs: 1_900_000_000_000,
      updatedAtMs: 1_900_004_800_000,
      closedAtMs: 1_900_004_800_000
    }),
    '1h20m'
  )
  assert.equal(
    formatDoneHistoryDuration({
      createdAtMs: 1_900_000_000_000,
      updatedAtMs: 1_900_000_042_000,
      closedAtMs: 1_900_000_042_000
    }),
    '42s'
  )
  assert.equal(
    formatDoneHistoryDuration({
      createdAtMs: 1_900_000_000_000,
      updatedAtMs: 1_900_000_000_000,
      usage: {
        timeStatus: 'closed',
        createdAtMs: 1_900_000_000_000,
        closedAtMs: 1_900_003_600_000
      }
    }),
    '1h'
  )
  assert.equal(formatDoneHistoryDuration({ createdAtMs: 0, updatedAtMs: 0 }), '')
})

const baseDone = makeDone({
  key: 'bot-lead#42',
  number: 42,
  title: 'Entregar autenticação',
  ownerBotId: 'bot-lead',
  ownerBotName: 'Lead Bot',
  repoName: 'demo-app',
  linkedPrUrl: 'https://github.com/acme/demo-app/pull/123',
  linkedPrNumber: 123,
  linkedPrState: 'merged',
  linkedPrRef: 'acme/demo-app#123',
  closeNote: 'Validado em produção',
  createdAtMs: 1_900_000_000_000,
  updatedAtMs: 2_000_000_000_000,
  closedAtMs: 2_000_000_000_000,
  chatId: 'chat-1'
})

test('doneHistoryItemToDrawerItem adapta item done preservando closeNote e PR seguro', () => {
  const drawer = doneHistoryItemToDrawerItem(baseDone)
  assert.equal(drawer.number, 42)
  assert.equal(drawer.title, 'Entregar autenticação')
  assert.equal(drawer.ownerBotId, 'bot-lead')
  assert.equal(drawer.ownerBotName, 'Lead Bot')
  assert.equal(drawer.status, 'done')
  assert.equal(drawer.currentStage, 'auditor')
  assert.equal(drawer.progressPct, 100)
  assert.equal(drawer.nextStepLabel, 'Concluído')
  assert.deepEqual(drawer.linkedDispatches, [])
  assert.equal(drawer.linkedPrUrl, 'https://github.com/acme/demo-app/pull/123')
  assert.equal(drawer.linkedPrNumber, 123)
  assert.equal(drawer.linkedPrState, 'merged')
  assert.equal(drawer.linkedPrRef, 'acme/demo-app#123')
  assert.equal(drawer.repoName, 'demo-app')
  assert.equal(drawer.chatId, 'chat-1')
  assert.equal(drawer.createdAtMs, 1_900_000_000_000)
  assert.equal(drawer.updatedAtMs, 2_000_000_000_000)
  assert.equal(drawer.description, 'Validado em produção')
  assert.equal(drawer.fullDescription, 'Validado em produção')
  assert.equal(drawer.waitText, 'Validado em produção')
  assert.equal(drawer.fullWaitText, 'Validado em produção')
})

test('doneHistoryItemToDrawerItem adapta cancelled indicando desfecho e closeNote', () => {
  const drawer = doneHistoryItemToDrawerItem({
    ...baseDone,
    status: 'cancelled',
    closeNote: 'Escopo mudou'
  })
  assert.equal(drawer.status, 'done')
  assert.equal(drawer.currentStage, 'auditor')
  assert.equal(drawer.progressPct, 100)
  assert.equal(drawer.nextStepLabel, 'Cancelado')
  assert.equal(drawer.fullDescription, 'Escopo mudou')
  assert.equal(drawer.waitText, 'Escopo mudou')
})

test('doneHistoryItemToDrawerItem rejeita linkedPrUrl com esquema inválido e usa bots como fallback', () => {
  for (const unsafeUrl of [
    'javascript:alert(1)',
    'file:///etc/passwd',
    'data:text/html,<script>alert(1)</script>',
    'ftp://example.com/pull/1'
  ]) {
    const drawer = doneHistoryItemToDrawerItem({ ...baseDone, linkedPrUrl: unsafeUrl })
    assert.equal(drawer.linkedPrUrl, undefined, `esquema inválido não pode passar: ${unsafeUrl}`)
    assert.equal(Object.prototype.hasOwnProperty.call(drawer, 'linkedPrUrl'), false)
  }
  const withFallback = doneHistoryItemToDrawerItem(
    { ...baseDone, ownerBotName: '', closeNote: undefined },
    [makeBot({ id: 'bot-lead', name: 'Lead Bot' })]
  )
  assert.equal(withFallback.ownerBotName, 'Lead Bot')
  assert.equal(withFallback.waitText, undefined)
  assert.equal(withFallback.description, undefined)
})

test('normalizeDoneHistoryItems preserva todos os campos reais do item finalizado e monta timeline/links', () => {
  const bots = [makeBot({ id: 'bot-lead', name: 'Lead Bot', hostKind: 'local' })]
  const startedAt = Date.UTC(2026, 0, 10, 12, 0, 0)
  const settledAt = startedAt + 60_000
  const items = normalizeDoneHistoryItems(
    {
      'bot-lead': [
        rawItem({
          number: 9,
          title: 'Publicar release',
          status: 'done',
          updatedAt: settledAt,
          createdAt: startedAt - 60_000,
          description: 'Descrição real completa do item\ncom múltiplas linhas',
          doneMeans: 'Deploy validado em produção',
          closeNote: 'Nota de fechamento real',
          question: { text: 'Pergunta original?' },
          wait: { text: 'Aguardando revisão externa' },
          assignee: { name: 'Review Bot', botId: 'bot-review' },
          owner: { botId: 'bot-lead', name: 'Lead Bot' },
          chat: { id: 'chat-x', kind: 'home', title: 'Home Chat' },
          links: [
            { kind: 'issue', url: 'https://github.com/acme/demo-app/issues/9' },
            {
              kind: 'dispatch',
              ref: 'ctx_1',
              title: 'Implementar entrega',
              state: 'succeeded',
              agent: 'opencode',
              startedAt,
              settledAt,
              report: { subject: 'Relatório do worker', body: 'Corpo do relatório' }
            },
            {
              kind: 'pr',
              pr: {
                url: 'https://github.com/acme/demo-app/pull/10',
                number: 10,
                state: 'open',
                checks: 'success',
                ref: 'acme/demo-app#10',
                worktreeId: 'wt-1::/home/dev/demo-app'
              }
            }
          ]
        })
      ]
    },
    bots
  )
  assert.equal(items.length, 1)
  const item = items[0]
  assert.equal(item.description, 'Descrição real completa do item\ncom múltiplas linhas')
  assert.equal(item.fullDescription, 'Descrição real completa do item\ncom múltiplas linhas')
  assert.equal(item.doneMeans, 'Deploy validado em produção')
  assert.equal(item.fullDoneMeans, 'Deploy validado em produção')
  assert.equal(item.closeNote, 'Nota de fechamento real')
  assert.equal(item.question, 'Pergunta original?')
  assert.equal(item.waitText, 'Aguardando revisão externa')
  assert.equal(item.linkedPrChecks, 'success')
  assert.equal(item.chatTitle, 'Home Chat')
  assert.equal(item.chatIsHome, true)
  assert.equal(item.assigneeBotName, 'Review Bot')
  assert.equal(item.linkedIssueUrl, 'https://github.com/acme/demo-app/issues/9')
  assert.equal(item.linkedWorkspaceId, 'wt-1')
  assert.equal(item.linkedWorkspaceLabel, 'demo-app')
  assert.deepEqual(item.linkedDispatches, ['ctx_1'])
  assert.equal(item.lastWorkerState, 'succeeded')
  assert.equal(item.timelineNodes?.length, 1)
  const node = item.timelineNodes![0]
  assert.equal(node.kind, 'worker')
  assert.equal(node.dispatchId, 'ctx_1')
  assert.equal(node.agent, 'opencode')
  assert.equal(node.badge, 'Concluído')
  assert.equal(node.timestampMs, startedAt)
  assert.ok(node.subtitle.includes('Implementar entrega'))
  assert.ok(node.subtitle.includes('Relatório do worker'))
  assert.ok(node.subtitle.includes('Corpo do relatório'))
  assert.equal(node.tone, 'worker')

  const dedicated = normalizeDoneHistoryItems(
    {
      'bot-lead': [
        rawItem({
          number: 10,
          title: 'Item em chat dedicado',
          status: 'done',
          updatedAt: settledAt,
          chat: { id: 'chat-y', kind: 'dedicated', title: '' }
        })
      ]
    },
    bots
  )[0]
  assert.equal(dedicated.chatIsHome, false)
})

test('doneHistoryItemToDrawerItem repassa todos os campos reais sem sobrescrever description com closeNote', () => {
  const bots = [makeBot({ id: 'bot-lead', name: 'Lead Bot' })]
  const startedAt = Date.UTC(2026, 0, 10, 12, 0, 0)
  const timelineNodes = [
    {
      id: 'worker:ctx_9',
      kind: 'worker' as const,
      order: 0,
      title: 'OpenCode Go — ctx_9',
      subtitle: 'Implementar entrega · Relatório do worker · Concluído',
      badge: 'Concluído',
      tone: 'worker' as const,
      dispatchId: 'ctx_9',
      timestampMs: startedAt
    }
  ]
  const drawer = doneHistoryItemToDrawerItem(
    {
      ...baseDone,
      description: 'Descrição real do item',
      doneMeans: 'Critério de pronto real',
      closeNote: 'Nota de fechamento separada',
      question: 'Pergunta registrada?',
      waitText: 'Aguardando revisão',
      linkedPrChecks: 'success',
      chatTitle: 'Chat do item',
      chatIsHome: false,
      assigneeBotName: 'Review Bot',
      linkedIssueUrl: 'https://github.com/acme/demo-app/issues/10',
      linkedWorkspaceId: 'wt-9',
      linkedWorkspaceLabel: 'demo-app',
      linkedWorkspaceBranch: 'feat/release',
      linkedWorkspaceIdentityKey: 'repo::/home/dev/demo-app',
      linkedWorkspaceHostId: 'local',
      linkedDispatches: ['ctx_9'],
      lastWorkerState: 'succeeded',
      timelineNodes
    },
    bots
  )
  assert.equal(drawer.description, 'Descrição real do item')
  assert.equal(drawer.fullDescription, 'Descrição real do item')
  assert.notEqual(drawer.fullDescription, 'Nota de fechamento separada')
  assert.equal(drawer.doneMeans, 'Critério de pronto real')
  assert.equal(drawer.fullDoneMeans, 'Critério de pronto real')
  assert.equal(drawer.closeNote, 'Nota de fechamento separada')
  assert.equal(drawer.question, 'Pergunta registrada?')
  assert.equal(drawer.waitText, 'Aguardando revisão')
  assert.equal(drawer.fullWaitText, 'Aguardando revisão')
  assert.equal(drawer.linkedPrChecks, 'success')
  assert.equal(drawer.chatTitle, 'Chat do item')
  assert.equal(drawer.chatIsHome, false)
  assert.equal(drawer.assigneeBotName, 'Review Bot')
  assert.equal(drawer.linkedIssueUrl, 'https://github.com/acme/demo-app/issues/10')
  assert.equal(drawer.linkedWorkspaceId, 'wt-9')
  assert.equal(drawer.linkedWorkspaceLabel, 'demo-app')
  assert.equal(drawer.linkedWorkspaceBranch, 'feat/release')
  assert.equal(drawer.linkedWorkspaceIdentityKey, 'repo::/home/dev/demo-app')
  assert.equal(drawer.linkedWorkspaceHostId, 'local')
  assert.deepEqual(drawer.linkedDispatches, ['ctx_9'])
  assert.equal(drawer.lastWorkerState, 'succeeded')
  assert.deepEqual(drawer.timelineNodes, timelineNodes)
  assert.equal(drawer.currentStage, 'auditor')

  const releaseDrawer = doneHistoryItemToDrawerItem(
    {
      ...baseDone,
      title: 'Entregar release final',
      doneMeans: 'Deploy validado em produção',
      description: undefined,
      closeNote: 'Fechado após deploy'
    },
    bots
  )
  assert.equal(releaseDrawer.currentStage, 'release')
  assert.equal(releaseDrawer.fullDescription, 'Fechado após deploy')
})
