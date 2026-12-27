// Testes do agregador/derivações: status, estágio, progresso, próximo passo, resumo,
// filtro de concluídos e ordenação. Tudo com fixtures determinísticas (sem CLI nem disco).
import { assert, test } from 'orca/testing'
import {
  MAX_TASK_CHECKLIST_BLOCK_BYTES,
  SAFE_SNAPSHOT_BYTES,
  buildItemTimeline,
  buildSnapshot,
  compactSnapshotToByteBudget,
  enforceTaskChecklistBudget,
  taskChecklistBlockBytes,
  ageBand,
  classifyWorkerAttention,
  deriveItemOrigin,
  deriveNextStep,
  deriveProgress,
  deriveStage,
  deriveStatus,
  extractPrInfo,
  formatAgeCompact,
  formatPrLabel,
  humanizeFailureReason,
  isRedundantNextStep,
  lastWorkspaceWorkerIndices,
  planTimelineRows,
  extractRawQuestionText,
  normalizeStatusKey,
  prLabelForItem,
  prStateLabel,
  prStateTone,
  questionPreviewText,
  resolveHostDisplay,
  sortItems,
  stageLongLabel,
  stageShortLabel,
  summarize,
  summarizeReason,
  taskStatusLabel,
  taskStatusPillLabel,
  translatePrChecks,
  utf8ByteLength,
  workerStateLabel,
  workerStateTone
} from './graph-builder'
import { resolveAvatarSource, modelLabelFor } from './bot-fs-reader'
import { toJsonSnapshot } from './json-snapshot'
import { encodePng } from './png'
import { MAX_POST_BYTES, prepareSnapshotCandidate } from '../worker'
import type {
  BotFsRecord,
  BotNode,
  ItemTimelineNode,
  LocalUsageSnapshot,
  RawItem,
  RawWorker,
  RawWorktree,
  SessionTaskChecklist,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
} from '../types'

const NOW = 1_800_000_000_000

function record(overrides: Partial<BotFsRecord> & { folder: string; id: string; name: string; agent: string }): BotFsRecord {
  return {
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

function item(overrides: Partial<RawItem> & { number: number; title: string; status: string }): RawItem {
  return {
    updatedAt: NOW - 60_000,
    links: [],
    ...overrides
  }
}

const bots: BotFsRecord[] = [
  record({ folder: 'studio-bot', id: 'bot-lead', name: 'Lead Bot', agent: 'antigravity' }),
  record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' }),
  record({ folder: 'review-bot-folder', id: 'bot-aud', name: 'Review Bot', agent: 'antigravity' }),
  record({ folder: 'integration', id: 'bot-repo', name: 'Repo Bot', agent: 'opencode' })
]

const itemsByBotName: Record<string, RawItem[]> = {
  'Frontend Bot': [
    item({
      number: 1,
      title: 'Escolher modelo de imagem',
      status: 'needs-you',
      question: 'FLUX 3.1 ou Nano Banana?'
    }),
    item({
      number: 2,
      title: 'Aguardar CI do PR',
      status: 'waiting',
      wait: { text: 'CI do PR #65647' }
    }),
    item({
      number: 3,
      title: 'Implementar card',
      status: 'in-progress',
      links: [
        {
          kind: 'dispatch',
          ref: 'ctx_live',
          state: 'working',
          startedAt: NOW - 30_000
        }
      ]
    }),
    item({
      number: 6,
      title: 'Auditar envelope',
      status: 'in-progress',
      assignee: { kind: 'bot', botId: 'bot-aud', name: 'Review Bot' },
      links: [{ kind: 'pr', ref: 'https://github.com/acme/repo/pull/9' }]
    }),
    item({
      number: 7,
      title: 'Entrega recém concluída',
      status: 'done',
      updatedAt: NOW - 3_600_000
    }),
    item({
      number: 8,
      title: 'Entrega antiga',
      status: 'done',
      updatedAt: NOW - 48 * 3_600_000
    }),
    item({ number: 9, title: 'Próxima da fila', status: 'planned' })
  ],
  'Lead Bot': [
    item({
      number: 4,
      title: 'Validar diff do worker',
      status: 'in-progress',
      links: [
        { kind: 'dispatch', ref: 'ctx_done', state: 'completed', settledAt: NOW - 120_000 }
      ]
    }),
    item({
      number: 5,
      title: 'Corrigir falha do worker',
      status: 'in-progress',
      links: [{ kind: 'dispatch', ref: 'ctx_fail', state: 'failed', reason: 'OOM' }]
    })
  ]
}

const workers: RawWorker[] = [
  {
    dispatchId: 'ctx_live',
    taskId: 'task-live',
    state: 'ready',
    liveness: 'live',
    agent: 'opencode',
    workspace: 'wt-1',
    host: 'local'
  }
]

const worktrees: RawWorktree[] = [
  {
    worktreeId: 'wt-1',
    bot: 'Frontend Bot',
    hostId: 'local',
    branch: 'feat/ui-card',
    displayName: 'feat/ui-card',
    agents: [{ state: 'working', agentType: 'opencode', lastAssistantMessage: 'rodando tsc' }]
  }
]

const snapshot = buildSnapshot({
  now: NOW,
  showDoneHours: 24,
  bots,
  botMeta: [],
  itemsByBotName,
  workers,
  worktrees,
  workerShows: {}
})

function byNumber(number: number): TaskFlowItem {
  const found = snapshot.items.find((candidate) => candidate.number === number)
  assert.ok(found, `item #${number} deveria existir`)
  return found as TaskFlowItem
}

const item149AvatarCache = new Map<number, string>()

function item149AvatarDataUrl(seed: number): string {
  const cached = item149AvatarCache.get(seed)
  if (cached) return cached
  const size = 64
  const data = new Uint8Array(size * size * 4)
  let state = (seed * 2654435761) >>> 0
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state >>> 24
  }
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const at = (y * size + x) * 4
      data[at] = (x * 4 + next()) & 0xff
      data[at + 1] = (y * 4 + next()) & 0xff
      data[at + 2] = ((x + y) * 2 + next()) & 0xff
      data[at + 3] = 255
    }
  }
  const url = `data:image/png;base64,${encodePng({ width: size, height: size, data }).toString('base64')}`
  item149AvatarCache.set(seed, url)
  return url
}

function item149Tokens(scale: number): TokenUsageSummary {
  return {
    input: 12_000 * scale,
    output: 900 * scale,
    cacheRead: 160_000 * scale,
    cacheWrite: 0,
    reasoning: 1_500 * scale
  }
}

function item149Rounds(count: number, lastAtMs: number, context: number): TokenRoundSeries {
  const rounds = Array.from({ length: count }, (_, index) => {
    const contextAt = context - (count - 1 - index) * 800
    const input = Math.max(1_000, Math.round(contextAt * 0.08))
    return {
      atMs: lastAtMs - (count - 1 - index) * 45_000,
      input,
      cacheRead: Math.max(0, contextAt - input),
      cacheWrite: 0,
      context: contextAt,
      output: 220 + index * 7,
      ...(index > 0 && index === Math.floor(count / 2) ? { cacheMiss: true } : {})
    }
  })
  return {
    rounds,
    total: count + 4,
    medianContext: context,
    peakContext: context + 800,
    peakRound: count + 1,
    lastContext: context,
    missCount: 1
  }
}

function item149Uuid(seed: number): string {
  return `80000000-0000-4000-8000-${seed.toString(16).padStart(12, '0')}`
}

interface Item149HeavyOptions {
  now?: number
  botCount?: number
  itemsPerBot?: number
  roundsCount?: number
  avatarEveryBot?: boolean
  multibyte?: boolean
  textRepeats?: number
  sessionCount?: number
  feedCount?: number
  toolLogEntries?: number
  extraStressItems?: number
}

function buildItem149HeavySnapshot(options: Item149HeavyOptions = {}) {
  const now = options.now ?? NOW
  const botCount = options.botCount ?? 12
  const itemsPerBot = options.itemsPerBot ?? 2
  const roundsCount = options.roundsCount ?? 20
  const avatarEveryBot = options.avatarEveryBot !== false
  const sessionCount = options.sessionCount ?? 140
  const feedCount = options.feedCount ?? 25
  const toolLogEntries = options.toolLogEntries ?? 5
  const textRepeats = options.textRepeats ?? 26
  const extraStressItems = options.extraStressItems ?? 0
  const baseText = options.multibyte ? '🚀 Descrição ção é ação ' : 'Descrição longa com acentuação ção é '
  const longText = baseText.repeat(textRepeats)
  const statuses = ['needs-you', 'in-progress', 'reviewing', 'waiting'] as const

  const botRecords = Array.from({ length: botCount }, (_, index) => {
    const number = index + 1
    const agent = index % 2 === 0 ? 'opencode' : 'antigravity'
    return record({
      folder: `bot-folder-${number}`,
      id: `bot-${number}`,
      name: `Bot ${number}`,
      agent,
      rawAgent: index % 2 === 0 ? 'opencode-go/deepseek-v4.1-flash' : 'antigravity/gemini-3-pro',
      launchModel: 'opencode-go/deepseek-v4.1-flash',
      avatar: avatarEveryBot
        ? { kind: 'data' as const, src: item149AvatarDataUrl(number) }
        : { kind: 'fallback' as const, src: null },
      avatarColor: `#${(0x203040 + number * 0x020305).toString(16).slice(-6)}`,
      fullRoleLabel: `Papel ${number}: ${longText}`
    })
  })
  const botMeta = botRecords.map((bot, index) => ({
    id: bot.id,
    name: bot.name,
    agent: bot.agent,
    hostKind: 'local' as const,
    chatsCount: 2,
    ...(index === 0 ? { paused: false } : {})
  }))

  const workers: RawWorker[] = []
  const worktrees: RawWorktree[] = []
  const workerShows: Record<string, { dispatchId: string; progressNote?: string }> = {}
  const botChats: Record<string, Array<Record<string, unknown>>> = {}
  const usage: LocalUsageSnapshot = {
    sessionModels: {},
    chatTokens: {},
    chatRounds: {},
    chatTelemetryAvailable: {},
    dispatches: {},
    itemsByUid: {},
    itemsByKey: {},
    workerToolLogs: {},
    activityFeed: []
  }
  const itemsByBotName: Record<string, RawItem[]> = {}

  for (let index = 0; index < botCount; index += 1) {
    const number = index + 1
    const bot = botRecords[index]
    const dispatchId = `ctx-${number}`
    const homeChatId = `home-${number}`
    const newChatId = `new-${number}`
    const nextBot = botRecords[(index + 1) % botCount]
    workers.push({
      dispatchId,
      taskId: `task-${number}`,
      state: 'working',
      agent: bot.agent,
      workspace: `wt-${number}`,
      host: 'local',
      hostId: 'local',
      startedAt: now - 180_000
    })
    worktrees.push({
      worktreeId: `wt-${number}`,
      bot: bot.name,
      hostId: 'local',
      branch: `feature/item-${number}`,
      identity: { key: `identity-${number}` },
      path: `C:/repo/worktrees/item-${number}`,
      status: 'working',
      lastActivityAt: now - 20_000,
      lastOutputAt: now - 10_000,
      agents: [
        {
          state: 'working',
          agentType: bot.agent,
          orcaSessionId: item149Uuid(index + 1),
          prompt: longText,
          lastAssistantMessage: `Mensagem do worker ${number}: ${longText}`,
          toolName: 'bash',
          toolInput: `npm test -- ${number} ${longText}`,
          stateStartedAt: now - 150_000,
          startedAt: now - 180_000,
          updatedAt: now - 10_000,
          structuredHostOwned: true
        }
      ]
    })
    workerShows[dispatchId] = {
      dispatchId,
      progressNote: `Progresso do worker ${number}: ${longText}`
    }
    botChats[bot.id] = [
      {
        id: homeChatId,
        title: 'Home',
        home: true,
        lastActivityAt: now - 60_000,
        lastAsked: `Pedido da Home ${number}: ${longText}`,
        model: 'opencode-go/deepseek-v4.1-flash',
        provider: 'opencode'
      },
      {
        id: newChatId,
        title: `Chat paralelo ${number}`,
        home: false,
        lastActivityAt: now - 5_000,
        model: 'opencode-go/deepseek-v4.1-flash',
        provider: 'opencode'
      }
    ]
    for (const chatId of [homeChatId, newChatId]) {
      usage.chatTokens![chatId] = item149Tokens(1 + number)
      usage.chatRounds![chatId] = item149Rounds(roundsCount, now - 40_000, 120_000 + number * 2_000)
      usage.chatTelemetryAvailable![chatId] = true
    }
    usage.dispatches[dispatchId] = {
      dispatchId,
      itemUid: `uid-${number}`,
      itemNumber: number * 100 + 1,
      dispatchedAtMs: now - 180_000,
      timingStatus: index % 3 === 0 ? 'running' : 'completed',
      ...(index % 3 === 0 ? {} : { completedAtMs: now - 15_000 }),
      workerState: 'working',
      dispatchStatus: 'dispatched',
      model: 'opencode-go/deepseek-v4.1-flash',
      taskTitle: `Tarefa do worker ${number}`,
      tokens: item149Tokens(2 + number),
      rounds: item149Rounds(roundsCount, now - 8_000, 150_000 + number * 3_000)
    }
    usage.workerToolLogs![dispatchId] = {
      telemetryAvailable: true,
      entries: Array.from({ length: toolLogEntries }, (_, entryIndex) => ({
        timestampMs: now - entryIndex * 5_000,
        timeBrt: '12:00:00',
        tool: entryIndex % 2 === 0 ? 'bash' : 'read',
        target: `ferramenta ${entryIndex + 1} do worker ${number} ${longText.slice(0, 90)}`,
        status: entryIndex === 0 ? 'live' : 'ok'
      }))
    }
    const rawItems: RawItem[] = []
    for (let itemIndex = 0; itemIndex < itemsPerBot; itemIndex += 1) {
      const itemNumber = number * 100 + itemIndex + 1
      const status = statuses[(index + itemIndex) % statuses.length]
      const isNeedsYou = status === 'needs-you'
      const isWaiting = status === 'waiting'
      const assignee =
        itemIndex === 0 && number % 3 === 0
          ? { kind: 'bot', botId: nextBot.id, name: nextBot.name }
          : undefined
      rawItems.push({
        number: itemNumber,
        title: `Item ${itemNumber} — entrega ${longText.slice(0, 70)}`,
        status,
        description: longText,
        doneMeans: longText,
        ...(isNeedsYou ? { question: `Pergunta ${itemNumber}: ${longText}` } : {}),
        ...(isWaiting ? { wait: { text: `Aguardando revisão ${itemNumber}: ${longText}`, at: now - 60_000 } } : {}),
        ...(assignee ? { assignee } : {}),
        createdAt: now - 3_600_000,
        updatedAt: now - (index + itemIndex) * 2_000,
        chat: { id: homeChatId, title: 'Home' },
        links: [
          {
            kind: 'dispatch',
            ref: dispatchId,
            state: 'working',
            title: `Execução ${itemNumber}: ${longText}`,
            agent: bot.agent,
            startedAt: now - 180_000
          }
        ]
      })
      const recordUid = `uid-${itemNumber}`
      const itemRecord = {
        uid: recordUid,
        number: itemNumber,
        ownerBotId: bot.id,
        chatId: homeChatId,
        createdAtMs: now - 3_600_000,
        timeStatus: 'running' as const,
        tokens: item149Tokens(3 + itemIndex),
        principal: {
          chatId: homeChatId,
          tokens: item149Tokens(4 + itemIndex),
          rounds: item149Rounds(roundsCount, now - 20_000, 180_000 + itemNumber * 100)
        },
        dispatchIds: [dispatchId],
        ...(itemIndex === 0 && index < 3
          ? {
              delegatedSessions: [
                {
                  sessionId: newChatId,
                  messageId: `msg-${number}`,
                  subject: `Handoff ${number}`,
                  depth: 1,
                  createdAtMs: now - 600_000,
                  model: 'opencode-go/deepseek-v4.1-flash',
                  tokens: item149Tokens(1),
                  rounds: item149Rounds(Math.max(2, roundsCount - 2), now - 30_000, 90_000 + number * 500),
                  workerDispatchIds: [dispatchId]
                }
              ]
            }
          : {})
      }
      usage.itemsByUid![recordUid] = itemRecord
      usage.itemsByKey![`${bot.id}#${itemNumber}`] = itemRecord
    }
    itemsByBotName[bot.id] = rawItems
  }

  if (extraStressItems > 0) {
    const stressOwner = botRecords[0]
    const stressItems = itemsByBotName[stressOwner.id] ?? []
    for (let index = 0; index < extraStressItems; index += 1) {
      const number = 10_000 + index
      const status = statuses[index % statuses.length]
      stressItems.push({
        number,
        title: `Carga sintética ${number} ${'x'.repeat(160)}`,
        status,
        description: `Descrição de estresse ${number}: ${longText}`,
        doneMeans: `Critério de estresse ${number}: ${longText}`,
        updatedAt: now - index * 1_000,
        createdAt: now - 3_600_000,
        chat: { id: 'home-1', title: 'Home' },
        links: []
      })
    }
    itemsByBotName[stressOwner.id] = stressItems
  }

  const feed = Array.from({ length: feedCount }, (_, index) => ({
    id: `msg:item149-${index}`,
    category: (index % 3 === 0 ? 'handoffs' : index % 3 === 1 ? 'workers' : 'items') as
      | 'handoffs'
      | 'workers'
      | 'items',
    kind: 'worker_finish' as const,
    timestampMs: now - index * 60_000,
    timeBrt: '12:00:00',
    dateBrt: '14/12/2026',
    actorLabel: `Bot ${(index % botCount) + 1}`,
    targetLabel: `Bot ${((index + 1) % botCount) + 1}`,
    summary: `Evento ${index} do item ${index + 1} ${longText.slice(0, 60)}`,
    detailText: `Detalhe factual ${index}: ${longText.slice(0, 420)}`,
    itemNumber: index + 1,
    itemOwnerBotId: botRecords[index % botCount]?.id ?? 'bot-1',
    dispatchId: `ctx-${(index % botCount) + 1}`,
    workerLabel: `Worker #${(index % botCount) + 1}`,
    workspaceId: `wt-${(index % botCount) + 1}`,
    worktreeBranch: `feature/item-${(index % botCount) + 1}`,
    worktreeIdentityKey: `identity-${(index % botCount) + 1}`
  }))
  usage.activityFeed = feed

  const previousSessionBots: Record<string, {
    botId: string
    botName: string
    accentHex: string
    lastSeenAtMs: number
  }> = {}
  for (let index = 0; index < sessionCount; index += 1) {
    const bot = botRecords[index % botCount]
    previousSessionBots[item149Uuid(0x1000 + index)] = {
      botId: bot.id,
      botName: bot.name,
      accentHex: '#203040',
      lastSeenAtMs: now - index * 500
    }
  }

  return buildSnapshot({
    now,
    showDoneHours: 24,
    bots: botRecords,
    botMeta,
    itemsByBotName,
    workers,
    worktrees,
    workerShows,
    botChats: botChats as never,
    previousSessionBots,
    localUsage: usage,
    activityFeed: feed as never
  })
}

test('item 149: snapshot realista pesado (>375 KiB) compacta com margem e preserva a UI', () => {
  const snapshot = buildItem149HeavySnapshot({
    itemsPerBot: 1,
    textRepeats: 36,
    sessionCount: 180
  })
  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  assert.ok(rawBytes > 375 * 1024, `fixture realista precisa passar de 375 KiB (${rawBytes})`)
  const prepared = prepareSnapshotCandidate(snapshot, MAX_POST_BYTES)
  assert.equal(prepared.withinBudget, true)
  assert.equal(prepared.compacted, true)
  assert.ok(prepared.bytes <= MAX_POST_BYTES)
  assert.ok(prepared.bytes <= SAFE_SNAPSHOT_BYTES, `margem segura esperada (${prepared.bytes})`)
  assert.ok(prepared.bytes <= 220 * 1024)
  const out = prepared.snapshot
  assert.equal(utf8ByteLength(JSON.stringify(out)), prepared.bytes)
  assert.equal(out.bots.length, 12)
  for (const bot of out.bots) {
    assert.ok(bot.id && bot.name && bot.folder)
    assert.equal(bot.avatar.kind, 'data')
    assert.ok(bot.avatar.src?.startsWith('data:image/png;base64,'))
    assert.ok(bot.accentHex && bot.modelLabel && bot.roleLabel)
  }
  const bot = out.bots.find((entry) => entry.id === 'bot-1')
  assert.ok(bot)
  assert.equal(bot?.telemetryChat?.sessionId, 'home-1')
  assert.equal(bot?.telemetryChat?.isHome, true)
  assert.ok((bot?.chatRounds?.total ?? 0) >= 20)
  assert.ok((bot?.chatRounds?.lastContext ?? 0) > 0)
  assert.equal(bot?.chatRounds?.rounds.length, 16)
  assert.equal(bot?.recentNonHomeChat?.sessionId, 'new-1')
  assert.equal(bot?.recentNonHomeChat?.title, 'Chat paralelo 1')
  assert.equal(bot?.recentNonHomeChat?.roundsCount, 24)
  assert.ok(
    (bot?.recentNonHomeChat?.contextPct ?? -1) >= 0 ||
      (bot?.recentNonHomeChat?.contextTokens ?? 0) > 0
  )
  assert.equal(bot?.recentNonHomeChat?.rounds?.total, 24)
  assert.equal(bot?.recentNonHomeChat?.rounds?.rounds.length, 0)
  const worker = bot?.activeWorkers.find((entry) => entry.dispatchId === 'ctx-1')
  assert.ok(worker)
  assert.equal(worker?.state, 'working')
  assert.equal(worker?.rounds?.total, 24)
  assert.equal(worker?.rounds?.rounds.length, 16)
  assert.ok((worker?.toolLog?.entries.length ?? 0) >= 1)
  assert.ok(worker?.title && worker.modelLabel && worker.host)

  assert.equal(out.items.length, 12)
  const allowedStages = new Set([
    'spec',
    'autor',
    'review-local',
    'auditor',
    'integration',
    'release',
    'human-gate'
  ])
  for (const item of out.items) {
    assert.ok(Number.isFinite(item.number))
    assert.ok(item.title && item.nextStepLabel && item.ownerBotName && item.ownerBotId)
    assert.ok(allowedStages.has(item.currentStage))
    assert.ok(Array.isArray(item.linkedDispatches) && item.linkedDispatches.length > 0)
    assert.ok(Number.isFinite(item.updatedAtMs))
  }
  const firstItem = out.items.find((entry) => entry.number === 101)
  assert.ok(firstItem)
  assert.equal(firstItem?.status, 'needs-you')
  assert.ok(firstItem?.question && firstItem.description && firstItem.doneMeans)
  assert.ok((firstItem?.timelineNodes?.length ?? 0) > 0)
  assert.equal(firstItem?.usage?.principal?.rounds?.rounds.length, 16)
  assert.equal(firstItem?.usage?.dispatches?.['ctx-1']?.rounds?.rounds.length, 16)
  assert.ok((firstItem?.usage?.tokens?.input ?? 0) > 0)
  assert.ok(out.edges.length > 0)
  assert.ok((out.activityFeed?.length ?? 0) >= 1)
  assert.ok((out.activityFeed?.[0]?.summary ?? '').length > 0)
  assert.ok(Object.keys(out.sessionBots).length >= 8)
})

test('item 149 edge 1: 13 bots com avatares PNG grandes preservam cards/identidade e cabem no teto', () => {
  const snapshot = buildItem149HeavySnapshot({
    botCount: 13,
    itemsPerBot: 1,
    roundsCount: 16,
    sessionCount: 90,
    feedCount: 16,
    toolLogEntries: 3,
    textRepeats: 22
  })
  const before = JSON.parse(JSON.stringify(snapshot)) as typeof snapshot
  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  assert.ok(rawBytes > MAX_POST_BYTES, `fixture de avatares precisa exceder 256 KiB (${rawBytes})`)
  const rawAvatarBytes = before.bots.reduce(
    (total, bot) => total + (bot.avatar.src?.length ?? 0),
    0
  )
  assert.ok(rawAvatarBytes > 120 * 1024)
  const prepared = prepareSnapshotCandidate(snapshot, MAX_POST_BYTES)
  assert.equal(prepared.withinBudget, true)
  assert.equal(prepared.compacted, true)
  assert.ok(prepared.bytes <= MAX_POST_BYTES)
  assert.ok(prepared.bytes <= SAFE_SNAPSHOT_BYTES)
  assert.equal(utf8ByteLength(JSON.stringify(prepared.snapshot)), prepared.bytes)
  const out = prepared.snapshot
  assert.equal(out.bots.length, 13)
  const outAvatarBytes = out.bots.reduce((total, bot) => total + (bot.avatar.src?.length ?? 0), 0)
  assert.ok(outAvatarBytes < rawAvatarBytes, 'avatares grandes devem ser reduzidos')
  for (let index = 0; index < 13; index += 1) {
    const entry = out.bots.find((bot) => bot.id === `bot-${index + 1}`)
    assert.ok(entry)
    assert.equal(entry?.name, `Bot ${index + 1}`)
    assert.equal(entry?.folder, `bot-folder-${index + 1}`)
    assert.equal(entry?.avatar.kind, 'data')
    assert.ok(entry?.avatar.src?.startsWith('data:image/png;base64,'))
    assert.ok(entry?.accentHex && entry?.agent && entry?.modelLabel && entry?.liveState)
  }
})

test('item 149 edge 2: textos multibyte gigantes medem UTF-8 e preservam Drawer/Kanban', () => {
  const snapshot = buildItem149HeavySnapshot({
    botCount: 2,
    itemsPerBot: 8,
    roundsCount: 12,
    avatarEveryBot: false,
    multibyte: true,
    textRepeats: 180,
    sessionCount: 12,
    feedCount: 8,
    toolLogEntries: 2
  })
  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  assert.ok(rawBytes > 375 * 1024, `fixture multibyte precisa passar de 375 KiB (${rawBytes})`)
  const prepared = prepareSnapshotCandidate(snapshot, MAX_POST_BYTES)
  assert.equal(prepared.withinBudget, true)
  assert.equal(prepared.compacted, true)
  assert.ok(prepared.bytes <= MAX_POST_BYTES)
  assert.ok(prepared.bytes <= SAFE_SNAPSHOT_BYTES)
  const serialized = JSON.stringify(prepared.snapshot)
  assert.equal(utf8ByteLength(serialized), prepared.bytes)
  assert.ok(prepared.bytes > serialized.length, 'medição precisa ser em bytes UTF-8, não UTF-16')
  assert.ok(/[^\u0000-\u007f]/.test(serialized))
  const out = prepared.snapshot
  assert.equal(out.items.length, 16)
  const allowedStages = new Set([
    'spec',
    'autor',
    'review-local',
    'auditor',
    'integration',
    'release',
    'human-gate'
  ])
  for (const item of out.items) {
    assert.ok(item.title && item.description && item.doneMeans)
    assert.ok(allowedStages.has(item.currentStage))
    assert.ok((item.timelineNodes?.length ?? 0) > 0)
    assert.ok(item.linkedDispatches.length > 0)
  }
  const withQuestion = out.items.find((item) => item.status === 'needs-you')
  assert.ok(withQuestion?.question && withQuestion?.description)
  const withWait = out.items.find((item) => item.status === 'waiting')
  assert.ok(withWait?.waitText)
  const worker = out.bots
    .flatMap((entry) => entry.activeWorkers)
    .find((entry) => entry.dispatchId === 'ctx-1')
  assert.ok(worker)
  assert.ok(worker?.progressHint || worker?.lastMessage || worker?.title)
  assert.ok((worker?.toolLog?.entries.length ?? 0) >= 1)
})

test('item 149 edge 3: estresse extremo degrada de forma determinística e respeita o teto duro', () => {
  const snapshot = buildItem149HeavySnapshot({
    botCount: 13,
    itemsPerBot: 1,
    extraStressItems: 1_300,
    roundsCount: 32,
    sessionCount: 240,
    feedCount: 25,
    toolLogEntries: 5,
    textRepeats: 14
  })
  const originalItemCount = snapshot.items.length
  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  assert.ok(rawBytes > 768 * 1024, `fixture de estresse precisa ser grande (${rawBytes})`)
  const first = prepareSnapshotCandidate(snapshot, MAX_POST_BYTES)
  const second = prepareSnapshotCandidate(snapshot, MAX_POST_BYTES)
  assert.equal(first.withinBudget, true)
  assert.equal(first.compacted, true)
  assert.ok(first.bytes <= MAX_POST_BYTES)
  assert.ok(first.bytes <= SAFE_SNAPSHOT_BYTES)
  assert.equal(first.bytes, second.bytes)
  assert.equal(JSON.stringify(first.snapshot), JSON.stringify(second.snapshot))
  assert.equal(utf8ByteLength(JSON.stringify(first.snapshot)), first.bytes)
  const direct = compactSnapshotToByteBudget(snapshot, MAX_POST_BYTES)
  assert.equal(direct.withinBudget, true)
  assert.ok(direct.bytes <= MAX_POST_BYTES)
  assert.ok(direct.bytes <= SAFE_SNAPSHOT_BYTES)
  assert.equal(direct.bytes, compactSnapshotToByteBudget(snapshot, MAX_POST_BYTES).bytes)
  const out = first.snapshot
  assert.equal(out.bots.length, 13)
  assert.ok(out.items.length > 0)
  assert.ok(out.items.length < originalItemCount)
  const needsYou = out.items.find((item) => item.number === 101)
  assert.ok(needsYou)
  assert.equal(needsYou?.status, 'needs-you')
  assert.ok(needsYou?.title && needsYou?.currentStage && needsYou?.nextStepLabel)
  assert.ok(needsYou?.linkedDispatches.includes('ctx-1'))
  for (const item of out.items) {
    assert.ok(Number.isFinite(item.number))
    assert.ok(item.title && item.ownerBotId && item.ownerBotName && item.nextStepLabel)
    assert.ok(Array.isArray(item.linkedDispatches))
  }
  for (const bot of out.bots) {
    assert.ok(bot.id && bot.name && bot.agent && bot.modelLabel && bot.avatar)
  }
  const homeBot = out.bots.find((bot) => bot.id === 'bot-1')
  assert.ok(homeBot?.chatRounds && homeBot.chatRounds.rounds.length <= 16)
  assert.ok((homeBot?.chatRounds?.total ?? 0) >= 1)
  assert.equal(out.warnings.some((line) => line.includes('excede o limite')), false)
})

test('item 151: compactSnapshotToByteBudget preserva steps dos checklists ativos na compactação normal', () => {
  const snapshot = buildItem149HeavySnapshot({
    botCount: 4,
    itemsPerBot: 4,
    roundsCount: 16,
    sessionCount: 12,
    feedCount: 16,
    toolLogEntries: 3,
    textRepeats: 120
  })
  const smallChecklist = (label: string): SessionTaskChecklist => ({
    done: 2,
    total: 5,
    currentTitle: `${label} passo 3`,
    steps: Array.from({ length: 5 }, (_, index) => ({
      title: `${label} passo ${index + 1}`,
      status:
        index < 2
          ? ('done' as const)
          : index === 2
            ? ('in_progress' as const)
            : ('pending' as const)
    })),
    updatedAtMs: NOW,
    source: 'update_steps'
  })
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-1')
  assert.ok(bot)
  const worker = bot?.activeWorkers.find((entry) => entry.dispatchId === 'ctx-1')
  assert.ok(worker)
  const activeItem = snapshot.items.find((entry) => entry.number === 101)
  assert.ok(activeItem)
  bot.homeTasks = smallChecklist('home')
  worker.tasks = smallChecklist('worker')
  activeItem.tasks = smallChecklist('item')

  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  assert.ok(rawBytes > MAX_POST_BYTES, `fixture precisa exceder 256 KiB (${rawBytes})`)
  assert.ok(taskChecklistBlockBytes(snapshot) < 4 * 1024)

  const result = compactSnapshotToByteBudget(snapshot, MAX_POST_BYTES)
  assert.equal(result.withinBudget, true)
  assert.equal(result.compacted, true)
  assert.ok(result.bytes <= MAX_POST_BYTES)
  assert.ok(result.bytes <= SAFE_SNAPSHOT_BYTES)
  assert.equal(utf8ByteLength(JSON.stringify(result.snapshot)), result.bytes)

  const outBot = result.snapshot.bots.find((entry) => entry.id === 'bot-1')
  const outWorker = outBot?.activeWorkers.find((entry) => entry.dispatchId === 'ctx-1')
  const outItem = result.snapshot.items.find((entry) => entry.number === 101)
  assert.equal(outBot?.homeTasks?.steps?.length, 5)
  assert.equal(outBot?.homeTasks?.summaryOnly, undefined)
  assert.equal(outWorker?.tasks?.steps?.length, 5)
  assert.equal(outWorker?.tasks?.summaryOnly, undefined)
  assert.equal(outItem?.tasks?.steps?.length, 5)
  assert.equal(outItem?.tasks?.summaryOnly, undefined)
})
