// Testes de contrato dos P0/P1 residuais pós-auditoria: snapshot leve, escopo remoto,
// paginação de worker-list, chaves compostas e foco do popover. Fixtures 100% sintéticas.
import { assert, test } from 'orca/testing'
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { readPanelSource } from './panel-source-helper'
import {
  buildSessionBotMap,
  buildSnapshot,
  compactSnapshotToByteBudget,
  itemCompositeKey,
  MAX_SESSION_BOTS,
  SESSION_BOT_TTL_MS,
  utf8ByteLength
} from './data/graph-builder'
import {
  botServerSelector,
  createBridge,
  MAX_WORKER_LIST_PAGES,
  MAX_WORKER_LIST_WORKERS,
  WORKER_LIST_PAGE_SIZE
} from './data/orca-cli-bridge'
import {
  findAgentMailSenderBot,
  parseAgentMail,
  resolveAgentMailSenderSession
} from './data/agent-mail'
import { encodePng, pngToDataUrl } from './data/png'
import {
  deactivate,
  getWorkerLifecycleState,
  MAX_POST_BYTES,
  publishSnapshot
} from './worker'
import type {
  BotFsRecord,
  BotNode,
  BotSessionRef,
  FlowEdge,
  RawItem,
  TaskFlowItem,
  TelemetrySnapshot
} from './types'

const NOW = 1_800_000_000_000

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
}

function botRecord(overrides: Partial<BotFsRecord> = {}): BotFsRecord {
  return {
    folder: 'bot-alpha',
    id: 'bot-alpha',
    name: 'Bot Alpha',
    agent: 'opencode',
    avatarRaw: null,
    avatarColor: null,
    generatedOverMascot: null,
    avatarRevision: null,
    avatarPngPath: null,
    avatarMtimeMs: null,
    avatarSize: null,
    avatar: { kind: 'fallback', src: null },
    ...overrides
  }
}

function botNode(overrides: Partial<BotNode> = {}): BotNode {
  return {
    id: 'bot-alpha',
    folder: 'bot-alpha',
    name: 'Bot Alpha',
    roleLabel: 'Bot do time',
    agent: 'opencode',
    modelLabel: 'OpenCode Go',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#475569',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    ...overrides
  }
}

function rawItem(
  overrides: Partial<RawItem> & { number: number; title: string; status: string }
): RawItem {
  return {
    updatedAt: NOW - 60_000,
    links: [],
    ...overrides
  }
}

function baseSnapshot(overrides: Partial<TelemetrySnapshot> = {}): TelemetrySnapshot {
  return {
    generatedAtMs: NOW,
    revision: 0,
    bots: [],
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
    warnings: [],
    ...overrides
  }
}

function fakeWorkerOrca(): {
  orca: OrcaWorkerApi
  logs: string[]
  posts: TelemetrySnapshot[]
} {
  const logs: string[] = []
  const posts: TelemetrySnapshot[] = []
  const orca = {
    log: (line: string) => {
      logs.push(line)
    },
    panels: {
      post: (event: string, payload: TelemetrySnapshot) => {
        if (event === 'snapshot') posts.push(payload)
      },
      handle: () => ({ dispose: () => undefined })
    },
    host: { call: async () => undefined },
    settings: { get: async () => ({ notifyOnNeedsYou: false }) },
    commands: { register: () => ({ dispose: () => undefined }) },
    events: { on: () => ({ dispose: () => undefined }) }
  } as unknown as OrcaWorkerApi
  return { orca, logs, posts }
}

function readSource(file: string): string {
  if (file === 'panel-frame.ts') return readPanelSource()
  return readFileSync(resolve(import.meta.dirname, file), 'utf8')
}

// --- P0-1: sessionBots leve / poda / compactação ----------------------------------------

test('P0-1: buildSessionBotMap atualiza dono, expira por TTL e limita por LRU sem avatar', () => {
  const bots = [
    botNode({ id: 'bot-alpha', name: 'Bot Alpha', accentHex: '#111111' }),
    botNode({ id: 'bot-beta', name: 'Bot Beta', accentHex: '#222222' })
  ]
  const sessionA = uuid(0xa1)
  const oldSession = uuid(0xa2)
  const map = buildSessionBotMap(bots, {
    now: NOW,
    worktrees: [
      {
        worktreeId: 'wt-owner-change',
        bot: 'Bot Beta',
        agents: [{ state: 'working', orcaSessionId: sessionA }]
      }
    ],
    botChats: {},
    previousSessionBots: {
      [sessionA]: {
        botId: 'bot-alpha',
        botName: 'Bot Alpha',
        accentHex: '#111111',
        avatar: { kind: 'data', src: 'data:image/png;base64,LEGADO' },
        lastSeenAtMs: NOW - 1_000
      },
      [oldSession]: {
        botId: 'bot-alpha',
        botName: 'Bot Alpha',
        accentHex: '#111111',
        lastSeenAtMs: NOW - SESSION_BOT_TTL_MS - 1
      }
    }
  })
  assert.equal(map[sessionA]?.botId, 'bot-beta', 'fonte atual sobrescreve o dono anterior')
  assert.equal(map[sessionA]?.lastSeenAtMs, NOW)
  assert.equal(Object.prototype.hasOwnProperty.call(map[sessionA], 'avatar'), false)
  assert.equal(map[oldSession], undefined, 'sessão antiga além do TTL não é reaproveitada')

  const previous: Record<string, BotSessionRef> = {}
  for (let index = 0; index < MAX_SESSION_BOTS + 15; index += 1) {
    previous[uuid(0x1000 + index)] = {
      botId: 'bot-alpha',
      botName: 'Bot Alpha',
      accentHex: '#111111',
      lastSeenAtMs: NOW - index * 1000
    }
  }
  const capped = buildSessionBotMap(bots, {
    now: NOW,
    worktrees: [],
    botChats: {},
    previousSessionBots: previous
  })
  assert.equal(Object.keys(capped).length, MAX_SESSION_BOTS)
  assert.ok(capped[uuid(0x1000)], 'entrada mais recente permanece')
  assert.equal(capped[uuid(0x1000 + MAX_SESSION_BOTS + 14)], undefined, 'LRU descarta a mais antiga')
})

test('P0-1: compactação remove avatar residual e poda sessionBots/timeline/itens/edges', () => {
  const sessionBots: Record<string, BotSessionRef> = {}
  for (let index = 0; index < 300; index += 1) {
    sessionBots[uuid(index + 1)] = {
      botId: 'bot-alpha',
      botName: 'Bot Alpha',
      accentHex: '#123456',
      lastSeenAtMs: NOW - index,
      avatar: { kind: 'data', src: 'data:image/png;base64,AAAA' }
    }
  }
  const timelineNodes = Array.from({ length: 12 }, (_, index) => ({
    id: `node-${index}`,
    kind: index === 0 ? ('owner' as const) : ('worker' as const),
    order: index,
    title: `Nó ${index}`,
    subtitle: 'Resumo sintético',
    badge: 'ok',
    tone: index === 0 ? ('owner' as const) : ('worker' as const)
  }))
  const items: TaskFlowItem[] = Array.from({ length: 1_050 }, (_, index) => ({
    number: index + 1,
    title: `Item ${index + 1}`,
    ownerBotId: 'bot-alpha',
    ownerBotName: 'Bot Alpha',
    currentStage: 'autor',
    nextStepLabel: 'Aguardando',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: NOW - index,
    timelineNodes: timelineNodes.map((node) => ({ ...node, id: `${index}:${node.id}` }))
  }))
  const edges: FlowEdge[] = Array.from({ length: 700 }, (_, index) => ({
    id: `edge:${index}`,
    fromBotId: 'bot-alpha',
    toBotId: 'bot-beta',
    kind: 'handoff',
    active: index % 2 === 0,
    label: `Handoff ${index}`
  }))
  const snap = baseSnapshot({
    bots: [botNode()],
    sessionBots,
    items,
    edges
  })
  assert.ok(utf8ByteLength(JSON.stringify(snap)) > MAX_POST_BYTES)
  const result = compactSnapshotToByteBudget(snap, 1)
  assert.equal(result.compacted, true)
  assert.equal(result.withinBudget, false)
  assert.ok(Object.keys(result.snapshot.sessionBots).length <= 32)
  for (const ref of Object.values(result.snapshot.sessionBots)) {
    assert.equal(Object.prototype.hasOwnProperty.call(ref, 'avatar'), false)
  }
  assert.ok(result.snapshot.items.length <= 1_000)
  for (const item of result.snapshot.items) {
    assert.ok((item.timelineNodes?.length ?? 0) <= 4)
  }
  assert.ok(result.snapshot.edges.length <= 250)
})

test('P0-1: overflow repetido não acumula pendingWarnings e voltar ao budget limpa a fila', async () => {
  deactivate()
  const { orca, posts } = fakeWorkerOrca()
  const huge = (count: number): TelemetrySnapshot =>
    baseSnapshot({
      items: Array.from({ length: count }, (_, index) => ({
        number: index + 1,
        title: `Tarefa sintética ${index + 1} ${'x'.repeat(220)}`,
        ownerBotId: 'bot-alpha',
        ownerBotName: 'Bot Alpha',
        currentStage: 'autor',
        nextStepLabel: `Próximo passo ${'y'.repeat(120)}`,
        status: 'in-progress',
        progressPct: 40,
        linkedDispatches: [],
        updatedAtMs: NOW
      }))
    })

  await publishSnapshot(orca, huge(2_500))
  assert.equal(getWorkerLifecycleState().pendingWarnings.length, 1)
  await publishSnapshot(orca, huge(2_501))
  await publishSnapshot(orca, huge(2_499))
  await publishSnapshot(orca, huge(2_502))
  assert.equal(
    getWorkerLifecycleState().pendingWarnings.length,
    1,
    'byte count variável não pode empilhar novos warnings de overflow'
  )
  assert.match(getWorkerLifecycleState().pendingWarnings[0] ?? '', /excede o limite/)

  const small = baseSnapshot({
    items: [
      {
        number: 1,
        title: 'Item pequeno',
        ownerBotId: 'bot-alpha',
        ownerBotName: 'Bot Alpha',
        currentStage: 'autor',
        nextStepLabel: 'Aguardando',
        status: 'in-progress',
        progressPct: 40,
        linkedDispatches: [],
        updatedAtMs: NOW
      }
    ]
  })
  await publishSnapshot(orca, small)
  assert.equal(getWorkerLifecycleState().pendingWarnings.length, 0)
  assert.equal(posts.length, 1)
  assert.ok(posts[0].warnings.some((line) => line.includes('excede o limite')))
  deactivate()
})

function avatarDataUrl(seed: number): string {
  const size = 32
  const data = new Uint8Array(size * size * 4)
  let state = (seed + 1) >>> 0
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state >>> 24
  }
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const at = (y * size + x) * 4
      data[at] = (x * 8 + next()) & 0xff
      data[at + 1] = (y * 8 + next()) & 0xff
      data[at + 2] = ((x + y) * 4 + next()) & 0xff
      data[at + 3] = 255
    }
  }
  return pngToDataUrl(encodePng({ width: size, height: size, data }), size)
}

test('P0-1: fixture realista de 11 bots com avatar PNG base64 + 21 sessões cabe em <=200 KB', async () => {
  deactivate()
  const { orca, posts } = fakeWorkerOrca()
  const bots: BotFsRecord[] = Array.from({ length: 11 }, (_, index) => {
    const id = `bot-${String(index + 1).padStart(2, '0')}`
    return botRecord({
      folder: `bot-alpha-${String(index + 1).padStart(2, '0')}`,
      id,
      name: `Bot Alpha ${String(index + 1).padStart(2, '0')}`,
      agent: index % 2 === 0 ? 'opencode' : 'antigravity',
      avatar: { kind: 'data', src: avatarDataUrl(index + 1) },
      avatarColor: `#${(0x203040 + index * 0x010203).toString(16).slice(-6)}`
    })
  })
  const worktrees = Array.from({ length: 21 }, (_, index) => {
    const sessionNumber = index + 1
    const bot = bots[index % bots.length]
    return {
      worktreeId: `wt-session-${sessionNumber}`,
      bot: bot.name,
      botHome: true,
      hostId: 'local',
      displayName: `Sessão ${sessionNumber}`,
      status: 'working' as const,
      agents: [
        {
          state: 'working',
          agentType: bot.agent,
          orcaSessionId: uuid(0x5000 + sessionNumber),
          stateStartedAt: NOW - sessionNumber * 1000,
          prompt: `Pedido sintético da sessão ${sessionNumber} para o cockpit`
        }
      ]
    }
  })
  const itemsByBotName: Record<string, RawItem[]> = {}
  for (let index = 0; index < 11; index += 1) {
    const bot = bots[index]
    itemsByBotName[bot.id] = [
      rawItem({
        number: index * 2 + 1,
        title: `Entrega sintética ${index + 1}`,
        status: index < 3 ? 'needs-you' : index < 7 ? 'in-progress' : 'waiting',
        question: index < 3 ? `Pergunta sintética ${index + 1}` : null,
        description: `Descrição sintética do item ${index + 1} com contexto suficiente para o painel.`
      }),
      rawItem({
        number: index * 2 + 2,
        title: `Revisão sintética ${index + 1}`,
        status: 'in-progress',
        assignee: { kind: 'bot', botId: bots[(index + 1) % 11].id, name: bots[(index + 1) % 11].name }
      })
    ]
  }

  let previousSessionBots: Record<string, BotSessionRef> | undefined
  const measuredBytes: number[] = []
  for (let cycle = 0; cycle < 5; cycle += 1) {
    const now = NOW + cycle * 1000
    const snapshot = buildSnapshot({
      now,
      showDoneHours: 24,
      bots,
      botMeta: [],
      itemsByBotName,
      workers: [],
      worktrees,
      workerShows: {},
      ...(previousSessionBots ? { previousSessionBots } : {})
    })
    snapshot.warnings = [`Ciclo sintético ${cycle}`]
    const published = await publishSnapshot(orca, snapshot)
    const bytes = utf8ByteLength(JSON.stringify(published))
    measuredBytes.push(bytes)
    assert.ok(bytes <= 204_800, `snapshot realista excedeu 200 KB: ${bytes}`)
    assert.ok(bytes <= MAX_POST_BYTES)
    assert.equal(getWorkerLifecycleState().pendingWarnings.length, 0)
    assert.equal(Object.keys(published.sessionBots).length, 21)
    assert.equal(JSON.stringify(published.sessionBots).includes('data:image'), false)
    assert.equal(JSON.stringify(published).includes('No bot named'), false)
    for (const bot of published.bots) {
      for (const worker of bot.activeWorkers) {
        assert.equal(Object.prototype.hasOwnProperty.call(worker, 'parentBotAvatar'), false)
      }
    }
    previousSessionBots = published.sessionBots
  }
  assert.equal(posts.length, 5)
  assert.equal(measuredBytes.length, 5)
  deactivate()
})

test('P0-1: agent mail e painel resolvem avatar pelo snapshot.bots sem avatar em sessionBots', () => {
  const sessionId = uuid(0x6001)
  const avatar = { kind: 'data' as const, src: 'data:image/png;base64,QUJD' }
  const bots = [
    { id: 'bot-alpha', name: 'Bot Alpha', folder: 'bot-alpha', avatar, accentHex: '#123456' }
  ]
  const sessionBots: Record<string, BotSessionRef> = {
    [sessionId]: { botId: 'bot-alpha', botName: 'Bot Alpha', accentHex: '#123456' }
  }
  const mail = parseAgentMail(
    `From: ORCA_SESSION_ID:${sessionId} (orca_session_id:${sessionId}) (status)\nSubject: Entrega sintética\n`
  )
  assert.ok(mail)
  const resolved = resolveAgentMailSenderSession(mail.senderSessionId, sessionBots, bots)
  assert.equal(resolved?.name, 'Bot Alpha')
  assert.equal(resolved?.avatar?.src, avatar.src)
  assert.equal(
    findAgentMailSenderBot(
      mail.senderName,
      bots,
      mail.senderBotId,
      mail.senderSessionId,
      sessionBots
    )?.avatar?.src,
    avatar.src
  )
  const frame = readSource('panel-frame.ts')
  assert.ok(
    frame.includes(
      'findAgentMailSenderBot(mail.senderName, snapshot?.bots ?? [], mail.senderBotId, mail.senderSessionId, snapshot?.sessionBots)'
    )
  )
})

// --- P0-2: bots remotos/servidor e diagnostics por fonte --------------------------------

test('targetEnvironment do overlay é resolvido no gather e em action:diagnostics-memory', () => {
  const workerSource = readSource('worker.ts')
  assert.ok(
    (workerSource.match(/resolveEffectiveTargetEnvironment\(/g) ?? []).length >= 3,
    'helper deve ser definido e usado no gather e em action:diagnostics-memory'
  )
  assert.ok(
    workerSource.includes(
      "bridge.configure(effectiveTargetEnvironment, settings.includeLocalBots, settings.cliPath ?? '')"
    )
  )
  assert.ok(workerSource.includes('loadRemoteBotRecords(effectiveTargetEnvironment, { force })'))
  assert.ok(workerSource.includes('environmentDetail(effectiveTargetEnvironment)'))
  assert.ok(workerSource.includes('const configuredTarget = effectiveTargetEnvironment.trim()'))
})

test('P0-2/item 157: modo local descobre bot de servidor, mas nunca consulta remoto sem --environment', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    if (args[0] === 'bot' && args[1] === 'list') {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            bots: [
              { id: 'local-bot-1', name: 'bot-alpha', agent: 'opencode' },
              {
                id: 'remote-bot-1',
                name: 'remote-bot-1',
                agent: 'opencode',
                server: { name: 'remote-host-a', on: 'remote-host-a' }
              }
            ]
          }
        }),
        ''
      )
      return
    }
    if (args[0] === 'bot' && args[1] === 'item') {
      cb(null, JSON.stringify({ ok: true, result: { items: [] } }), '')
      return
    }
    if (args[0] === 'bot' && args[1] === 'chats') {
      cb(null, JSON.stringify({ ok: true, result: { chats: [] } }), '')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: {} }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true
  })
  const bots = await bridge.botList(true)
  assert.deepEqual(bots.map((bot) => bot.id), ['local-bot-1', 'remote-bot-1'])
  assert.equal(bridge.botScopeFor('remote-bot-1', 'remote-bot-1'), 'remote')

  for (const bot of bots) {
    await bridge.botItems(bot.name, true, undefined, bot.id)
    await bridge.botChats(bot.name, true, undefined, bot.id)
  }
  await bridge.botItems('remote-bot-1', true)
  await bridge.botItems('remote-bot-1', true, 'local')
  await bridge.botChats('remote-bot-1', true)

  const remoteCalls = calls.filter((args) => {
    const botIndex = args.indexOf('--bot')
    return botIndex >= 0 && args[botIndex + 1] === 'remote-bot-1'
  })
  assert.ok(remoteCalls.length >= 4, 'bot de servidor pode ser consultado no próprio ambiente')
  for (const args of remoteCalls) {
    assert.ok(args.includes('--environment'), 'bot remoto nunca é consultado sem --environment')
    assert.equal(args[args.indexOf('--environment') + 1], 'remote-host-a')
  }
  assert.equal(
    remoteCalls.some((args) => !args.includes('--environment')),
    false
  )
  assert.equal(
    calls.some((args) => args.includes('bot') && args.includes('item') && !args.includes('--bot')),
    false
  )
  const localItemCalls = calls.filter(
    (args) => args[0] === 'bot' && args[1] === 'item' && args.includes('bot-alpha')
  )
  assert.equal(localItemCalls.length, 1, 'bot local continua sendo consultado normalmente')
  assert.equal(localItemCalls[0].includes('--environment'), false)
})

test('P0-2: bot com server usa seletor explícito e deduplica mesmo id preservando o seletor', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    if (args[0] === 'bot' && args[1] === 'list') {
      const remote = args.includes('--environment')
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            bots: remote
              ? [{ id: 'remote-bot-1', name: 'Bot Alpha', agent: 'opencode' }]
              : [
                  { id: 'local-bot-1', name: 'Bot Alpha', agent: 'opencode' },
                  {
                    id: 'remote-bot-1',
                    name: 'Bot Alpha',
                    agent: 'opencode',
                    server: { name: 'remote-host-a', on: 'remote-host-on-a' }
                  },
                  {
                    id: 'remote-bot-2',
                    name: 'Remote Bot Two',
                    agent: 'opencode',
                    server: { name: 'remote-host-b' }
                  }
                ]
          }
        }),
        ''
      )
      return
    }
    if (args[0] === 'bot' && args[1] === 'item') {
      cb(null, JSON.stringify({ ok: true, result: { items: [] } }), '')
      return
    }
    if (args[0] === 'bot' && args[1] === 'chats') {
      cb(null, JSON.stringify({ ok: true, result: { chats: [] } }), '')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: {} }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'paired-env',
    includeLocalBots: true
  })
  const bots = await bridge.botList(true)
  const remoteSameId = bots.filter((bot) => bot.id === 'remote-bot-1')
  assert.equal(remoteSameId.length, 1)
  assert.equal(remoteSameId[0].server?.on, 'remote-host-on-a')
  assert.equal(botServerSelector(remoteSameId[0]), 'remote-host-on-a')
  assert.deepEqual(
    bots.filter((bot) => bot.name === 'Bot Alpha').map((bot) => bot.id).sort(),
    ['local-bot-1', 'remote-bot-1'],
    'homônimos locais/remotos com ids distintos não podem ser colapsados'
  )
  assert.equal(bridge.botScopeFor('Bot Alpha', 'local-bot-1'), 'local')
  assert.equal(bridge.botScopeFor('Bot Alpha', 'remote-bot-1'), 'remote')
  assert.equal(bridge.botEnvironmentFor('Bot Alpha', 'remote-bot-1'), 'remote-host-on-a')

  const countBefore = calls.length
  await bridge.botItems('Bot Alpha', true, 'local', 'local-bot-1')
  assert.deepEqual(calls[countBefore].slice(0, 5), ['bot', 'item', 'list', '--bot', 'Bot Alpha'])
  assert.equal(calls[countBefore].includes('--environment'), false)

  await bridge.botItems('Bot Alpha', true, undefined, 'remote-bot-1')
  const remoteItemCall = calls[calls.length - 1]
  assert.ok(remoteItemCall.includes('--environment'))
  assert.equal(remoteItemCall[remoteItemCall.indexOf('--environment') + 1], 'remote-host-on-a')

  await bridge.botChats('Bot Alpha', true, 'remote', 'remote-bot-1')
  const remoteChatCall = calls[calls.length - 1]
  assert.ok(remoteChatCall.includes('--environment'))
  assert.equal(remoteChatCall[remoteChatCall.indexOf('--environment') + 1], 'remote-host-on-a')

  await bridge.botItems('Remote Bot Two', true)
  const byNameCall = calls[calls.length - 1]
  assert.equal(byNameCall[byNameCall.indexOf('--environment') + 1], 'remote-host-b')

  const callsBeforeForcedLocal = calls.length
  await bridge.botItems('Bot Alpha', true, 'local', 'remote-bot-1')
  assert.equal(calls.length, callsBeforeForcedLocal, 'bot de servidor nunca roda sem --environment')
})

test('P0-2: falha recente por fonte permanece em diagnostics após sucesso de outro bot/fonte', async () => {
  let failBadBot = true
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    const botIndex = args.indexOf('--bot')
    const botName = botIndex >= 0 ? args[botIndex + 1] : ''
    if (args[0] === 'bot' && args[1] === 'item' && botName === 'bot-bad' && failBadBot) {
      cb(
        null,
        JSON.stringify({
          ok: false,
          error: { code: 'synth_denied', message: 'permissao negada sintetica' }
        }),
        ''
      )
      return
    }
    cb(null, JSON.stringify({ ok: true, result: { items: [], chats: [] } }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true
  })

  await assert.rejects(bridge.botItems('bot-bad', true))
  const firstDiagnostics = bridge.diagnostics() ?? ''
  assert.match(firstDiagnostics, /synth_denied/)
  assert.match(firstDiagnostics, /permissao negada sintetica/)

  await bridge.botItems('bot-good', true)
  assert.match(bridge.diagnostics() ?? '', /synth_denied/, 'sucesso de outro bot não apaga a falha')
  await bridge.botChats('bot-good', true)
  assert.match(bridge.diagnostics() ?? '', /synth_denied/, 'sucesso de outra fonte não apaga a falha')

  failBadBot = false
  await bridge.botItems('bot-bad', true)
  assert.equal(bridge.diagnostics(), undefined, 'a própria fonte recuperada limpa seu diagnostics')
})

// --- P0-3: worker-list paginado ---------------------------------------------------------

test('P0-3: workerList pagina com --limit 100 e nextCursor até >100 workers sem warning', async () => {
  const total = 250
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    if (args.includes('worker-list')) {
      const cursorIndex = args.indexOf('--cursor')
      const start = cursorIndex >= 0 ? Number(args[cursorIndex + 1].replace('cur-', '')) : 0
      const end = Math.min(total, start + WORKER_LIST_PAGE_SIZE)
      const workers = Array.from({ length: end - start }, (_, offset) => ({
        dispatchId: `ctx_${start + offset + 1}`,
        taskId: `task-${start + offset + 1}`,
        state: 'working'
      }))
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: { workers, nextCursor: end < total ? `cur-${end}` : null }
        }),
        ''
      )
      return
    }
    cb(null, JSON.stringify({ ok: true, result: {} }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true
  })
  const workers = await bridge.workerList(true)
  assert.equal(workers.length, total)
  assert.equal(new Set(workers.map((worker) => worker.dispatchId)).size, total)
  assert.equal(calls.length, 3)
  for (const args of calls) {
    const limitIndex = args.indexOf('--limit')
    assert.ok(limitIndex >= 0)
    assert.equal(args[limitIndex + 1], '100')
    assert.equal(args.includes('--include-remote'), false)
  }
  assert.equal(calls[1][calls[1].indexOf('--cursor') + 1], 'cur-100')
  assert.equal(calls[2][calls[2].indexOf('--cursor') + 1], 'cur-200')
  assert.equal(bridge.workerListPaginationWarning(), undefined)
})

test('P0-3: workerList usa --include-remote quando remoto habilitado e avisa só no teto de páginas', async () => {
  const remoteCalls: string[][] = []
  const remoteExec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    remoteCalls.push(args)
    if (args.includes('worker-list')) {
      const cursorIndex = args.indexOf('--cursor')
      const start = cursorIndex >= 0 ? Number(args[cursorIndex + 1].replace('cur-', '')) : 0
      const workers = Array.from({ length: 50 }, (_, offset) => ({
        dispatchId: `ctx_rem_${start + offset + 1}`,
        taskId: `task-${start + offset + 1}`,
        state: 'working'
      }))
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: { workers, nextCursor: start + 50 < 150 ? `cur-${start + 50}` : null }
        }),
        ''
      )
      return
    }
    cb(null, JSON.stringify({ ok: true, result: {} }), '')
  }) as unknown as typeof execFile
  const remoteBridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: remoteExec,
    targetEnvironment: 'paired-env',
    includeLocalBots: false
  })
  const remoteWorkers = await remoteBridge.workerList(true)
  assert.equal(remoteWorkers.length, 150)
  assert.equal(remoteCalls.length, 3)
  for (const args of remoteCalls) {
    assert.ok(args.includes('--include-remote'))
    assert.ok(args.includes('--environment'))
    assert.equal(args[args.indexOf('--environment') + 1], 'paired-env')
  }
  assert.equal(remoteBridge.workerListPaginationWarning(), undefined)

  const cappedCalls: string[][] = []
  const logs: string[] = []
  const cappedExec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    cappedCalls.push(args)
    if (args.includes('worker-list')) {
      const cursorIndex = args.indexOf('--cursor')
      const start = cursorIndex >= 0 ? Number(args[cursorIndex + 1].replace('cur-', '')) : 0
      const workers = Array.from({ length: WORKER_LIST_PAGE_SIZE }, (_, offset) => ({
        dispatchId: `ctx_cap_${start + offset + 1}`,
        taskId: `task-${start + offset + 1}`,
        state: 'working'
      }))
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: { workers, nextCursor: `cur-${start + WORKER_LIST_PAGE_SIZE}` }
        }),
        ''
      )
      return
    }
    cb(null, JSON.stringify({ ok: true, result: {} }), '')
  }) as unknown as typeof execFile
  const cappedBridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: cappedExec,
    targetEnvironment: '',
    includeLocalBots: true
  })
  cappedBridge.setLogger((line) => logs.push(line))
  const cappedWorkers = await cappedBridge.workerList(true)
  assert.equal(cappedCalls.length, MAX_WORKER_LIST_PAGES)
  assert.equal(cappedWorkers.length, MAX_WORKER_LIST_WORKERS)
  const warning = cappedBridge.workerListPaginationWarning() ?? ''
  assert.match(warning, /teto de paginação/)
  assert.ok(logs.some((line) => line.includes('teto de paginação')))
})

// --- P1-10 / P1-5 residuais -------------------------------------------------------------

test('P1-10: buildEdges usa chave composta e itens #7 de bots diferentes no mesmo host não colidem', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      botRecord({ folder: 'bot-alpha', id: 'bot-alpha', name: 'Bot Alpha' }),
      botRecord({ folder: 'bot-beta', id: 'bot-beta', name: 'Bot Beta' }),
      botRecord({ folder: 'bot-review', id: 'bot-review', name: 'Bot Review' })
    ],
    botMeta: [
      { id: 'bot-alpha', name: 'Bot Alpha', agent: 'opencode', hostId: 'local', hostKind: 'local' },
      { id: 'bot-beta', name: 'Bot Beta', agent: 'opencode', hostId: 'local', hostKind: 'local' },
      {
        id: 'bot-review',
        name: 'Bot Review',
        agent: 'opencode',
        hostId: 'runtime:remote-host-a',
        hostKind: 'ssh'
      }
    ],
    itemsByBotName: {
      'bot-alpha': [
        rawItem({
          number: 7,
          title: 'Item 7 do Bot Alpha',
          status: 'in-progress',
          assignee: { kind: 'bot', botId: 'bot-review', name: 'Bot Review' }
        })
      ],
      'bot-beta': [
        rawItem({
          number: 7,
          title: 'Item 7 do Bot Beta',
          status: 'in-progress',
          assignee: { kind: 'bot', botId: 'bot-review', name: 'Bot Review' }
        })
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const sameNumber = snap.items.filter((item) => item.number === 7)
  assert.equal(sameNumber.length, 2)
  const keys = sameNumber.map((item) => itemCompositeKey(item, snap.bots))
  assert.equal(new Set(keys).size, 2)
  const stageEdges = snap.edges.filter((edge) => edge.id.startsWith('stage:'))
  assert.equal(stageEdges.length, 2)
  assert.equal(new Set(stageEdges.map((edge) => edge.id)).size, 2)
  for (const edge of stageEdges) {
    assert.ok(edge.id.includes('local'))
    assert.ok(edge.id.includes(':7:'))
  }
})

test('P1-10: painel usa itemCompositeKey em selectedItem e data-open-item', () => {
  const frame = readSource('panel-frame.ts')
  assert.ok(frame.includes('itemCompositeKey'))
  assert.ok(frame.includes('selectedItem: string | null'))
  const helperBlock = frame.slice(
    frame.indexOf('function itemOpenKey'),
    frame.indexOf('function isSnapshotPayload')
  )
  assert.ok(helperBlock.includes('return itemCompositeKey(item, snap?.bots ?? [])'))
  assert.ok(helperBlock.includes('workerItemOpenKey'))
  assert.ok(frame.includes('const openKey = itemOpenKey(item, snap)'))
  assert.ok(frame.includes('data-open-item="${esc(openKey)}"'))
  assert.ok(frame.includes('const linkedItemKey = linkedItem ? itemOpenKey(linkedItem, snapshot) : \'\''))
  assert.ok(frame.includes('data-open-item="${esc(linkedItemKey)}"'))
  assert.match(frame, /itemOpenKey\(candidate, snapshot\) === selectedItem/)
  assert.ok(frame.includes('selectedItem = target.dataset.openItem'))
  assert.equal(frame.includes('selectedItem = Number('), false)
  const drawerBlock = frame.slice(
    frame.indexOf('function renderDrawer'),
    frame.indexOf('function closeDrawer')
  )
  assert.ok(drawerBlock.includes('itemOpenKey(candidate, snapshot) === selectedItem'))
})

test('P1-5 residual: patchTelemetryDom reconsulta [data-measure-mem] em next após replaceWith', () => {
  const frame = readSource('panel-frame.ts')
  const block = frame.slice(
    frame.indexOf('function patchTelemetryDom'),
    frame.indexOf('function render(): void')
  )
  assert.equal(block.includes('focusedMeasure?.focus()'), false)
  const replaceIndex = block.indexOf('popover.replaceWith(next)')
  const queryIndex = block.indexOf("next.querySelector<HTMLElement>('[data-measure-mem]')")
  const focusIndex = block.indexOf('.focus()', Math.max(0, queryIndex))
  assert.ok(replaceIndex > 0, 'replaceWith precisa existir')
  assert.ok(queryIndex > replaceIndex, 'querySelector em next precisa vir depois do replaceWith')
  assert.ok(focusIndex > queryIndex, 'focus precisa ser chamado no nó novo consultado em next')
  assert.ok(block.includes('popover.contains(active)'))
})
