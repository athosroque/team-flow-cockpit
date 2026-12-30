// Fixtures ricas, realistas e 100% fictícias/sanitizadas para a vitrine pública (Item #204).
// Idioma: English (`en`) em todo o conteúdo visível. Nomes permitidos: bots Team Lead, Frontend,
// QA, Docs, Reviewer; projetos Alpha App, Core API, Design System; ambientes Local / SSH (Workstation).
import {
  ANTIGRAVITY,
  DEFAULT_CONTEXT_LIMIT,
  chartFields,
  cleanHomeSeries,
  createBot,
  createItem,
  createSnapshot,
  createWorker,
  homeChatRef,
  recentChat,
  taskChecklist,
  workerRoundSeries,
  workerRoundUsage
} from '../ui-audit-fixtures/shared.mjs'

export const SHOWCASE_NOW_ISO = '2026-12-29T15:00:00-03:00'
export const SHOWCASE_NOW_MS = Date.parse(SHOWCASE_NOW_ISO)

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

const minutesAgo = (minutes) => SHOWCASE_NOW_MS - minutes * MINUTE_MS
const secondsAgo = (seconds) => SHOWCASE_NOW_MS - seconds * 1000
const hoursAgo = (hours) => SHOWCASE_NOW_MS - hours * HOUR_MS

const pad2 = (value) => String(value).padStart(2, '0')
function brtParts(ms) {
  const shifted = new Date(ms - 3 * HOUR_MS)
  return {
    time: `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(shifted.getUTCSeconds())}`,
    date: `${pad2(shifted.getUTCDate())}/${pad2(shifted.getUTCMonth() + 1)}/${shifted.getUTCFullYear()}`
  }
}

export const SHOWCASE_AVATARS = {
  'bot-team-lead': 'assets/bot-mascots/R3.svg',
  'bot-frontend': 'assets/bot-mascots/D1.svg',
  'bot-qa': 'assets/bot-mascots/B1.svg',
  'bot-docs': 'assets/bot-mascots/E1.svg',
  'bot-reviewer': 'assets/bot-mascots/G1.svg'
}

const CHATS = {
  leadHome: 'a2040001-0000-4000-8000-000000000001',
  frontHome: 'a2040001-0000-4000-8000-000000000002',
  qaHome: 'a2040001-0000-4000-8000-000000000003',
  docsHome: 'a2040001-0000-4000-8000-000000000004',
  reviewerHome: 'a2040001-0000-4000-8000-000000000005',
  frontHandoffA: 'a2040002-0000-4000-8000-000000000011',
  frontHandoffB: 'a2040002-0000-4000-8000-000000000012',
  qaHandoff: 'a2040002-0000-4000-8000-000000000013',
  handoffFrontSession: 'a2040002-0000-4000-8000-000000000021',
  docsSession: 'a2040002-0000-4000-8000-000000000022',
  valR1Session: 'a2040002-0000-4000-8000-000000000023',
  valR2Session: 'a2040002-0000-4000-8000-000000000024'
}

const DISPATCHES = {
  waveW1: 'ctx_showcase_wave_w1',
  waveW2: 'ctx_showcase_wave_w2',
  waveW3: 'ctx_showcase_wave_w3',
  waveW4: 'ctx_showcase_wave_w4',
  leadW1: 'ctx_showcase_lead_w1',
  frontW1: 'ctx_showcase_front_w1',
  frontW2: 'ctx_showcase_front_w2',
  frontDone: 'ctx_showcase_front_done',
  qaW1: 'ctx_showcase_qa_w1',
  docsW1: 'ctx_showcase_docs_w1'
}

export const SHOWCASE_IDS = {
  bots: {
    lead: 'bot-team-lead',
    frontend: 'bot-frontend',
    qa: 'bot-qa',
    docs: 'bot-docs',
    reviewer: 'bot-reviewer'
  },
  chats: CHATS,
  dispatches: DISPATCHES,
  richItemNumber: 318,
  richItemKey: `local:${'bot-team-lead'}:318`,
  needsItemKey: `workstation:bot-qa:320`,
  handoffToggleFrontA: `bot-frontend:${CHATS.frontHandoffA}`,
  handoffToggleFrontB: `bot-frontend:${CHATS.frontHandoffB}`,
  doneWaveToggleFrontB: `bot-frontend:${CHATS.frontHandoffB}`,
  homeTasksToggleLead: 'bot-home:bot-team-lead'
}

export const SHOWCASE_STORAGE_KEYS = {
  esteira: 'team-flow-cockpit:esteira-visibility:v1',
  focusMode: 'team-flow-cockpit:focus-mode:v1',
  botOrder: 'team-flow-cockpit:bot-order:v1'
}

const SHOWCASE_BOT_ORDER = [
  'bot-team-lead',
  'bot-frontend',
  'bot-qa',
  'bot-docs',
  'bot-reviewer'
]

function sumTokens(left, right) {
  return {
    input: left.input + right.input,
    output: left.output + right.output,
    cacheRead: left.cacheRead + right.cacheRead,
    cacheWrite: left.cacheWrite + right.cacheWrite,
    reasoning: left.reasoning + right.reasoning
  }
}

function breakdownTextList(items, nowMs, limit = 6) {
  return items.map((text, index) => ({
    title: text,
    status: index < limit - 1 ? 'done' : 'in_progress'
  }))
}

function buildRoundDetails(count, seed) {
  const toolSets = [
    [
      { tool: 'read_file', status: 'completed', target: 'docs/CODEBASE_MAP.md', durMs: 1180 },
      { tool: 'grep', status: 'completed', target: 'src/panel/board-views.ts', durMs: 640 },
      { tool: 'edit_file', status: 'completed', target: 'src/panel/board-views.ts', durMs: 2860 }
    ],
    [
      { tool: 'bash', status: 'completed', target: 'npm run test:file -- src/panel.test.ts', durMs: 7420 },
      { tool: 'read_file', status: 'completed', target: 'src/data/execution-graph.ts', durMs: 990 },
      { tool: 'edit_file', status: 'completed', target: 'src/data/execution-graph.ts', durMs: 3240 }
    ],
    [
      { tool: 'skill', status: 'completed', target: 'skills/verify-changes/SKILL.md', durMs: 420 },
      { tool: 'bash', status: 'completed', target: 'node scripts/ui-audit.mjs --scenario drawer', durMs: 18350 },
      { tool: 'read_file', status: 'completed', target: 'docs/wave-1-report.md', durMs: 810 }
    ]
  ]
  const rounds = []
  for (let index = 0; index < count; index += 1) {
    const tools = toolSets[(index + seed) % toolSets.length].map((tool) => ({ ...tool }))
    rounds.push({
      ok: true,
      durationResolution: 'ms',
      durationMs: 14_200 + index * 1350,
      totalTokens: 18_400 + index * 4200,
      partial: false,
      tools
    })
  }
  return rounds
}

function buildRoundDetailsBySession() {
  return {
    [CHATS.leadHome]: buildRoundDetails(12, 0),
    [CHATS.frontHome]: buildRoundDetails(10, 1),
    [CHATS.qaHome]: buildRoundDetails(8, 2),
    [CHATS.docsHome]: buildRoundDetails(8, 0),
    [CHATS.frontHandoffA]: buildRoundDetails(4, 1),
    [CHATS.frontHandoffB]: buildRoundDetails(4, 2),
    [CHATS.handoffFrontSession]: buildRoundDetails(5, 1),
    [DISPATCHES.waveW1]: buildRoundDetails(4, 0),
    [DISPATCHES.frontW1]: buildRoundDetails(4, 2)
  }
}

function buildActivityFeed() {
  const events = [
    {
      id: 'act-show-01',
      category: 'handoffs',
      kind: 'handoff',
      atMs: minutesAgo(2),
      actorLabel: 'Team Lead',
      targetLabel: 'Frontend',
      summary: 'Handed off Wave 2 responsive layout to Frontend',
      itemNumber: 318,
      itemOwnerBotId: 'bot-team-lead',
      itemKey: SHOWCASE_IDS.richItemKey,
      workerLabel: 'Worker #2',
      detailText:
        'Wave 2 assigned to Frontend with 4 linked workers. Scope: responsive layout, compact card spacing and wave transition polish.'
    },
    {
      id: 'act-show-02',
      category: 'workers',
      kind: 'worker_start',
      atMs: minutesAgo(4),
      actorLabel: 'Frontend',
      targetLabel: 'Worker #2',
      summary: 'Started wave transition polish for Alpha App',
      itemNumber: 318,
      itemOwnerBotId: 'bot-team-lead',
      itemKey: SHOWCASE_IDS.richItemKey,
      dispatchId: DISPATCHES.frontW2,
      detailText:
        'Worker #2 started on feat/wave-handoff-board. Initial context 30.0k tokens with local cache enabled.'
    },
    {
      id: 'act-show-03',
      category: 'workers',
      kind: 'worker_done',
      outcome: 'done',
      atMs: minutesAgo(7),
      actorLabel: 'Worker #1',
      targetLabel: 'Team Lead',
      summary: 'Finished telemetry schema discovery',
      itemNumber: 318,
      itemOwnerBotId: 'bot-team-lead',
      itemKey: SHOWCASE_IDS.richItemKey,
      dispatchId: DISPATCHES.waveW1,
      detailText: 'Worker #1 completed the read-only loader and exposed the on-demand insights RPC.'
    },
    {
      id: 'act-show-04',
      category: 'items',
      kind: 'item_status',
      atMs: minutesAgo(9),
      actorLabel: 'Docs',
      targetLabel: 'Design System',
      summary: 'Moved migration guide to In progress',
      itemNumber: 321,
      itemOwnerBotId: 'bot-docs',
      itemKey: 'local:bot-docs:321',
      detailText: 'Docs is updating token migration examples for the Design System guide.'
    },
    {
      id: 'act-show-05',
      category: 'items',
      kind: 'question',
      atMs: minutesAgo(12),
      actorLabel: 'QA',
      targetLabel: 'Operator',
      summary: 'Asked to approve staging cutover for Core API',
      itemNumber: 320,
      itemOwnerBotId: 'bot-qa',
      itemKey: SHOWCASE_IDS.needsItemKey,
      detailText: 'Question: Approve staging cutover for Core API? All checks are green.'
    },
    {
      id: 'act-show-06',
      category: 'handoffs',
      kind: 'handoff',
      atMs: minutesAgo(16),
      actorLabel: 'Team Lead',
      targetLabel: 'QA',
      summary: 'Requested validation of graph and audit reader',
      itemNumber: 318,
      itemOwnerBotId: 'bot-team-lead',
      itemKey: SHOWCASE_IDS.richItemKey,
      detailText: 'QA validation round 1 covers graph layout; round 2 covers the clickable audit readers.'
    },
    {
      id: 'act-show-07',
      category: 'workers',
      kind: 'worker_finish',
      outcome: 'done',
      atMs: minutesAgo(21),
      actorLabel: 'Worker #4',
      targetLabel: 'QA',
      summary: 'Completed keyboard accessibility review',
      itemNumber: 318,
      itemOwnerBotId: 'bot-team-lead',
      itemKey: SHOWCASE_IDS.richItemKey,
      dispatchId: DISPATCHES.waveW4,
      detailText: 'Worker #4 reviewed focus order and keyboard navigation for the execution graph.'
    },
    {
      id: 'act-show-08',
      category: 'items',
      kind: 'merge_ready',
      atMs: minutesAgo(27),
      actorLabel: 'Frontend',
      targetLabel: 'Team Lead',
      summary: 'Marked PR #812 ready for review',
      itemNumber: 318,
      itemOwnerBotId: 'bot-team-lead',
      itemKey: SHOWCASE_IDS.richItemKey,
      detailText: 'PR #812 on alpha-app passed lint and unit checks and is ready for review.'
    }
  ]
  return events.map(({ atMs, ...event }) => {
    const stamp = brtParts(atMs)
    return {
      ...event,
      timestampMs: atMs,
      timeBrt: stamp.time,
      dateBrt: stamp.date
    }
  })
}

function buildAssets() {
  const bots = {}
  for (const [botId, avatar] of Object.entries(SHOWCASE_AVATARS)) bots[botId] = { avatar }
  return { assetsVersion: 'showcase-v204', bots }
}

function buildRichItemData() {
  const W1 = DISPATCHES.waveW1
  const W2 = DISPATCHES.waveW2
  const W3 = DISPATCHES.waveW3
  const W4 = DISPATCHES.waveW4
  const workerStartedW1 = minutesAgo(48)
  const workerCompletedW1 = minutesAgo(35)
  const workerStartedW2 = minutesAgo(25)
  const workerCompletedW2 = minutesAgo(13)
  const workerStartedW3 = minutesAgo(12)
  const workerStartedW4 = minutesAgo(33)
  const workerCompletedW4 = minutesAgo(27)
  const w1Usage = workerRoundUsage({
    nowMs: workerCompletedW1,
    total: 4,
    startContext: 86_000,
    endContext: 128_000,
    missRound: 2,
    stepMinutes: 2
  })
  const w2Usage = workerRoundUsage({
    nowMs: workerCompletedW2,
    total: 5,
    startContext: 120_000,
    endContext: 342_000,
    stepMinutes: 3
  })
  const w3Usage = workerRoundUsage({
    nowMs: SHOWCASE_NOW_MS,
    total: 4,
    startContext: 40_000,
    endContext: 64_000,
    stepMinutes: 3
  })
  const w4Usage = workerRoundUsage({
    nowMs: workerCompletedW4,
    total: 3,
    startContext: 62_000,
    endContext: 520_000,
    stepMinutes: 2
  })
  const devDelegatedUsage = workerRoundUsage({
    nowMs: minutesAgo(13),
    total: 4,
    startContext: 180_000,
    endContext: 420_000,
    stepMinutes: 5
  })
  const valR1Usage = workerRoundUsage({
    nowMs: minutesAgo(34),
    total: 2,
    startContext: 80_000,
    endContext: 120_000,
    stepMinutes: 1
  })
  const valR2Usage = workerRoundUsage({
    nowMs: minutesAgo(26),
    total: 2,
    startContext: 90_000,
    endContext: 140_000,
    stepMinutes: 1
  })
  const docsUsage = workerRoundUsage({
    nowMs: minutesAgo(22),
    total: 3,
    startContext: 60_000,
    endContext: 96_000,
    stepMinutes: 3
  })
  const opencodeTokens = {
    input: 640_000,
    output: 16_000,
    cacheRead: 12_400_000,
    cacheWrite: 0,
    reasoning: 48_000
  }
  const antigravityTokens = {
    input: 90_000,
    output: 0,
    cacheRead: 7_000_000,
    cacheWrite: 0,
    reasoning: 0
  }
  const combinedTokens = sumTokens(opencodeTokens, antigravityTokens)
  const opencodePricedTokens =
    opencodeTokens.input +
    opencodeTokens.output +
    opencodeTokens.cacheRead +
    opencodeTokens.cacheWrite +
    opencodeTokens.reasoning
  const antigravityUnpricedTokens =
    antigravityTokens.input +
    antigravityTokens.output +
    antigravityTokens.cacheRead +
    antigravityTokens.cacheWrite +
    antigravityTokens.reasoning

  const itemTitle = 'Wave-based handoff board for Alpha App'
  const itemTasks = taskChecklist({
    currentTitle: 'Run final visual audit across 3 viewports',
    source: 'update_steps',
    steps: [
      { title: 'Implement read-only insights loader and RPC', status: 'done' },
      { title: 'Render the four insight blocks in the drawer', status: 'done' },
      { title: 'Run final visual audit across 3 viewports', status: 'in_progress' }
    ]
  })

  const baseItem = createItem({
    number: 318,
    title: itemTitle,
    bot: { id: 'bot-team-lead', name: 'Team Lead' },
    stage: 'autor',
    status: 'in-progress',
    progressPct: 72,
    nextStepLabel: 'Run final visual audit across 3 viewports',
    linkedDispatches: [W1, W2, W3, W4],
    createdAtMs: minutesAgo(52),
    updatedAtMs: minutesAgo(2),
    repoName: 'alpha-app',
    prNumber: 812,
    prState: 'open',
    prChecks: 'pending',
    description:
      'Consolidates multi-wave handoffs, execution graph, Gantt timeline and token cost telemetry into one reviewable board for Alpha App.',
    tasks: itemTasks
  })
  baseItem.linkedPrUrl = 'https://github.com/team-flow/alpha-app/pull/812'
  baseItem.linkedPrRef = 'alpha-app#812'
  baseItem.doneMeans =
    'Wave 2 delivery: (1) Handoff graph validated at 3 viewports; (2) No overflow or layout collisions; (3) Consolidated PR with checklist complete'
  baseItem.fullDoneMeans = baseItem.doneMeans
  baseItem.usage = {
    tokens: combinedTokens,
    costBreakdown: {
      opencode: {
        tokens: opencodeTokens,
        reportedCostUsd: 1.84,
        pricedTokens: opencodePricedTokens,
        unpricedTokens: 0,
        pricingStatus: 'reported'
      },
      antigravity: {
        tokens: antigravityTokens,
        unpricedTokens: antigravityUnpricedTokens,
        pricingStatus: 'unpriced',
        unpricedModels: ['gemini-pro'],
        missingFields: ['thinking', 'cacheWrite']
      },
      sharedHomeExcluded: true,
      excludedHomeCount: 1
    },
    tokensPartial: false,
    timeStatus: 'running',
    createdAtMs: minutesAgo(52),
    executionStartedAtMs: minutesAgo(51),
    executionDurationMs: 3_000_000,
    queueDurationMs: 60_000,
    delegatedSessions: [
      {
        sessionId: CHATS.handoffFrontSession,
        messageId: 'msg_showcase_handoff_front',
        chatId: CHATS.handoffFrontSession,
        subject: 'Delegate wave execution to Frontend',
        depth: 1,
        createdAtMs: minutesAgo(50),
        targetBotId: 'bot-frontend',
        targetBotName: 'Frontend',
        targetBotFolder: 'frontend',
        model: 'deepseek-v4.1-flash',
        modelContextLimit: DEFAULT_CONTEXT_LIMIT,
        workerDispatchIds: [W1, W4, W2, W3],
        tokens: devDelegatedUsage.tokens,
        rounds: devDelegatedUsage.series
      },
      {
        sessionId: CHATS.docsSession,
        messageId: 'msg_showcase_handoff_docs',
        chatId: CHATS.docsSession,
        subject: 'Publish token migration notes',
        depth: 1,
        createdAtMs: minutesAgo(24),
        targetBotId: 'bot-docs',
        targetBotName: 'Docs',
        targetBotFolder: 'docs',
        model: 'gemini-pro',
        modelContextLimit: 200_000,
        workerDispatchIds: [],
        tokens: antigravityTokens,
        rounds: docsUsage.series
      },
      {
        sessionId: CHATS.valR1Session,
        messageId: 'msg_showcase_val_r1',
        chatId: CHATS.valR1Session,
        subject: 'Validate R1 - graph and Gantt layout',
        depth: 2,
        createdAtMs: minutesAgo(34),
        targetBotId: 'bot-qa',
        targetBotName: 'QA',
        targetBotFolder: 'qa',
        model: 'deepseek-v4.1-flash',
        modelContextLimit: DEFAULT_CONTEXT_LIMIT,
        workerDispatchIds: [W1],
        tokens: valR1Usage.tokens,
        rounds: valR1Usage.series
      },
      {
        sessionId: CHATS.valR2Session,
        messageId: 'msg_showcase_val_r2',
        chatId: CHATS.valR2Session,
        subject: 'Validate R2 - audit bento readers',
        depth: 2,
        createdAtMs: minutesAgo(26),
        targetBotId: 'bot-qa',
        targetBotName: 'QA',
        targetBotFolder: 'qa',
        model: 'deepseek-v4.1-flash',
        modelContextLimit: DEFAULT_CONTEXT_LIMIT,
        workerDispatchIds: [W4],
        tokens: valR2Usage.tokens,
        rounds: valR2Usage.series
      }
    ],
    dispatches: {
      [W1]: {
        dispatchedAtMs: workerStartedW1,
        completedAtMs: workerCompletedW1,
        timingStatus: 'completed',
        workerState: 'succeeded',
        taskTitle: 'Wave 1A: read local telemetry and expose on-demand RPC',
        model: 'deepseek-v4.1-flash',
        tokens: w1Usage.tokens,
        rounds: w1Usage.series,
        modelContextLimit: DEFAULT_CONTEXT_LIMIT
      },
      [W2]: {
        dispatchedAtMs: workerStartedW2,
        completedAtMs: workerCompletedW2,
        timingStatus: 'completed',
        workerState: 'succeeded',
        taskTitle: 'Wave 2: render the four insight blocks',
        model: 'deepseek-v4.1-flash',
        tokens: w2Usage.tokens,
        rounds: w2Usage.series,
        modelContextLimit: DEFAULT_CONTEXT_LIMIT
      },
      [W3]: {
        dispatchedAtMs: workerStartedW3,
        timingStatus: 'running',
        workerState: 'working',
        taskTitle: 'Micro-fix: audit the drawer at 3 viewports',
        model: 'deepseek-v4.1-flash',
        tokens: w3Usage.tokens,
        tokensPartial: true,
        rounds: w3Usage.series,
        modelContextLimit: DEFAULT_CONTEXT_LIMIT
      },
      [W4]: {
        dispatchedAtMs: workerStartedW4,
        completedAtMs: workerCompletedW4,
        timingStatus: 'completed',
        workerState: 'succeeded',
        taskTitle: 'Track B: review graph accessibility',
        model: 'deepseek-v4.1-flash',
        tokens: w4Usage.tokens,
        rounds: w4Usage.series,
        modelContextLimit: DEFAULT_CONTEXT_LIMIT
      }
    }
  }

  const workers = [
    {
      dispatchId: W1,
      taskId: 'task-showcase-w1',
      ordinal: 1,
      workerLabel: 'Worker #1',
      stageLabel: 'Stage 1 - Read-only loader',
      cleanTitle: 'Wave 1A: read local telemetry and expose on-demand RPC',
      title: 'Wave 1A: read local telemetry and expose on-demand RPC',
      model: 'deepseek-v4.1-flash',
      effort: 'HIGH',
      status: 'succeeded',
      startedAtMs: workerStartedW1,
      completedAtMs: workerCompletedW1,
      durationMs: 780_000,
      peakContextTokens: 128_000,
      contextLimit: DEFAULT_CONTEXT_LIMIT,
      contextAlert: false,
      tokensTotal: 420_000,
      source: 'item-link'
    },
    {
      dispatchId: W2,
      taskId: 'task-showcase-w2',
      ordinal: 2,
      workerLabel: 'Worker #2',
      stageLabel: 'Stage 2 - Drawer render',
      cleanTitle: 'Wave 2: render the four insight blocks',
      title: 'Wave 2: render the four insight blocks',
      model: 'deepseek-v4.1-flash',
      effort: 'MAX',
      status: 'succeeded',
      startedAtMs: workerStartedW2,
      completedAtMs: workerCompletedW2,
      durationMs: 720_000,
      peakContextTokens: 342_000,
      contextLimit: DEFAULT_CONTEXT_LIMIT,
      contextAlert: true,
      tokensTotal: 1_180_000,
      source: 'delegation'
    },
    {
      dispatchId: W3,
      taskId: 'task-showcase-w3',
      ordinal: 3,
      workerLabel: 'Worker #3',
      stageLabel: 'Stage 3 - Visual audit harness',
      cleanTitle: 'Micro-fix: audit the drawer at 3 viewports',
      title: 'Micro-fix: audit the drawer at 3 viewports',
      model: 'deepseek-v4.1-flash',
      effort: 'HIGH',
      status: 'working',
      inProgress: true,
      startedAtMs: workerStartedW3,
      durationMs: 720_000,
      peakContextTokens: 64_000,
      contextLimit: DEFAULT_CONTEXT_LIMIT,
      contextAlert: false,
      tokensTotal: 96_000,
      source: 'delegation'
    },
    {
      dispatchId: W4,
      taskId: 'task-showcase-w4',
      ordinal: 4,
      workerLabel: 'Worker #4',
      stageLabel: 'Stage 4 - Parallel review',
      cleanTitle: 'Track B: review graph accessibility',
      title: 'Track B: review graph accessibility',
      model: 'deepseek-v4.1-flash',
      effort: 'HIGH',
      status: 'succeeded',
      startedAtMs: workerStartedW4,
      completedAtMs: workerCompletedW4,
      durationMs: 360_000,
      peakContextTokens: 520_000,
      contextLimit: DEFAULT_CONTEXT_LIMIT,
      contextAlert: false,
      tokensTotal: 300_000,
      source: 'item-link'
    }
  ]

  const itemInsights = {
    itemNumber: 318,
    found: true,
    generatedAtMs: SHOWCASE_NOW_MS,
    ownerBotId: 'bot-team-lead',
    ownerBotName: 'Team Lead',
    flow: {
      ownerBotId: 'bot-team-lead',
      ownerBotName: 'Team Lead',
      executorBotId: 'bot-frontend',
      executorBotName: 'Frontend',
      hasHandoff: true
    },
    handoffs: [
      {
        id: 'handoff-show-318',
        sessionId: CHATS.handoffFrontSession,
        chatId: CHATS.handoffFrontSession,
        messageId: 'msg_showcase_handoff_front',
        handoffMessageId: 'msg_showcase_handoff_front',
        subject: 'Delegate wave execution to Frontend',
        targetBotId: 'bot-frontend',
        targetBotName: 'Frontend',
        targetBotFolder: 'frontend',
        botId: 'bot-frontend',
        workspaceId: 'ws-show-front',
        workerDispatchIds: [W2, W3],
        workers: [workers[1], workers[2]]
      }
    ],
    workers: {
      total: 4,
      highContextCount: 1,
      items: workers
    },
    triage: {
      found: true,
      hasFormalManifesto: true,
      profile: 'M',
      strategy: 'Wave split: discovery, implementation, validation',
      scout: 'used',
      detectedStagesCount: 3,
      detectedWorkersCount: 4,
      detectedWavesCount: 2,
      sourceEventIds: [],
      stages: [
        { index: 1, title: 'Discovery and telemetry map', status: 'completed' },
        { index: 2, title: 'Drawer render and execution graph', status: 'completed' },
        { index: 3, title: 'Visual audit across three viewports', status: 'in progress' }
      ]
    },
    skills: {
      prescribed: [
        { name: 'clean-code', path: 'skills/clean-code/SKILL.md', source: 'manifesto' },
        { name: 'verify-changes', path: 'skills/verify-changes/SKILL.md', source: 'manifesto' },
        { name: 'design-review', path: 'skills/design-review/SKILL.md', source: 'task-spec' }
      ],
      read: [
        {
          sessionId: 'a2040003-0000-4000-8000-000000000001',
          dispatchId: W1,
          name: 'clean-code',
          path: 'skills/clean-code/SKILL.md',
          readAtMs: minutesAgo(46),
          outputBytes: 18_432,
          truncated50k: false,
          partial: false,
          sourceTool: 'read'
        },
        {
          sessionId: 'a2040003-0000-4000-8000-000000000002',
          dispatchId: W2,
          name: 'verify-changes',
          path: 'skills/verify-changes/SKILL.md',
          readAtMs: minutesAgo(28),
          outputBytes: 61_440,
          truncated50k: true,
          partial: false,
          sourceTool: 'skill'
        },
        {
          sessionId: 'a2040003-0000-4000-8000-000000000003',
          dispatchId: W2,
          name: 'extra-docs',
          path: 'docs/review-checklist.md',
          readAtMs: minutesAgo(24),
          outputBytes: 28_672,
          truncated50k: false,
          partial: true,
          sourceTool: 'read'
        }
      ],
      comparison: [
        {
          name: 'clean-code',
          status: 'read',
          prescribedBy: ['manifesto'],
          readCount: 2,
          truncated50k: false,
          partial: false,
          maxOutputBytes: 18_432,
          sourceTools: ['read'],
          readers: [
            { label: 'W#1', kind: 'worker', dispatchId: W1 },
            { label: 'W#2', kind: 'worker', dispatchId: W2 },
            { label: 'Frontend', kind: 'handoff', botId: 'bot-frontend', botName: 'Frontend' }
          ]
        },
        {
          name: 'verify-changes',
          status: 'read',
          prescribedBy: ['manifesto'],
          readCount: 1,
          truncated50k: true,
          partial: false,
          maxOutputBytes: 61_440,
          sourceTools: ['skill'],
          readers: [{ label: 'Frontend', kind: 'handoff', botId: 'bot-frontend', botName: 'Frontend' }]
        },
        {
          name: 'design-review',
          status: 'unread',
          prescribedBy: ['task-spec'],
          readCount: 0,
          truncated50k: false,
          partial: false,
          maxOutputBytes: 0,
          sourceTools: []
        },
        {
          name: 'extra-docs',
          status: 'extra',
          prescribedBy: [],
          readCount: 1,
          truncated50k: false,
          partial: true,
          maxOutputBytes: 28_672,
          sourceTools: ['read'],
          readers: [{ label: 'W#2', kind: 'worker', dispatchId: W2 }]
        }
      ],
      longReads: [
        {
          sessionId: 'a2040003-0000-4000-8000-000000000001',
          dispatchId: W1,
          path: 'docs/wave-1-report.md',
          outputBytes: 36_864,
          truncated50k: false,
          readAtMs: minutesAgo(42),
          count: 2,
          sources: ['W#1', 'W#2'],
          readers: [
            { label: 'W#1', kind: 'worker', dispatchId: W1 },
            { label: 'W#2', kind: 'worker', dispatchId: W2 }
          ]
        },
        {
          sessionId: 'a2040003-0000-4000-8000-000000000002',
          dispatchId: W2,
          path: 'docs/drawer-render-guide.md',
          outputBytes: 52_480,
          truncated50k: true,
          readAtMs: minutesAgo(20),
          count: 1,
          sources: ['W#2'],
          readers: [{ label: 'W#2', kind: 'worker', dispatchId: W2 }]
        }
      ]
    },
    time: {
      windowStartMs: minutesAgo(52),
      windowEndMs: SHOWCASE_NOW_MS,
      totalMs: 3_000_000,
      executionDurationMs: 3_000_000,
      queueDurationMs: 60_000,
      toolActiveDurationMs: 2_700_000,
      workersCompletedMs: 1_980_000,
      workersEffortMs: 2_732_000,
      inProgressMs: 720_000,
      coordinationMs: 300_000,
      pendingPhases: ['ci'],
      buckets: [
        { key: 'workers', ms: 1_980_000, pct: 66, intervalCount: 3, unavailable: false },
        { key: 'inProgress', ms: 720_000, pct: 24, intervalCount: 1, unavailable: false },
        { key: 'validator', intervalCount: 0, unavailable: true },
        { key: 'ci', intervalCount: 0, unavailable: true },
        { key: 'coordination', ms: 300_000, pct: 10, intervalCount: 1, unavailable: false }
      ],
      overlapsResolvedByUnion: true
    },
    taskGroups: [
      {
        actorLabel: 'Team Lead',
        actorKind: 'owner',
        phaseLabel: 'Opening',
        tasks: taskChecklist({
          source: 'update_steps',
          steps: [{ title: 'Open Alpha App wave plan', status: 'done' }]
        })
      },
      {
        actorLabel: 'Frontend',
        actorKind: 'handoff',
        phaseLabel: 'Handoff',
        tasks: taskChecklist({
          source: 'update_steps',
          steps: [
            { title: 'Implement responsive layout pass', status: 'done' },
            { title: 'Polish wave transition animations', status: 'done' }
          ]
        })
      },
      {
        actorLabel: 'Worker #1',
        actorKind: 'worker',
        phaseLabel: 'Execution',
        dispatchId: W1,
        tasks: taskChecklist({
          source: 'todowrite',
          steps: [
            { title: 'Explore local telemetry schema', status: 'done' },
            { title: 'Expose on-demand insights RPC', status: 'in_progress' }
          ]
        })
      },
      {
        actorLabel: 'QA',
        actorKind: 'validator',
        phaseLabel: 'Validation',
        tasks: taskChecklist({
          source: 'update_steps',
          steps: [
            { title: 'Review graph and Gantt layout', status: 'done' },
            { title: 'Validate audit bento readers', status: 'done' }
          ]
        })
      }
    ]
  }

  return { baseItem, itemInsights, usage: { w1Usage, w2Usage, w3Usage, w4Usage, devDelegatedUsage, valR1Usage, valR2Usage, docsUsage } }
}

function buildBots(options = {}) {
  const { includeReviewer = false, compactHandoffs = false, needsYou = true, focusScene = false } = options
  const frontendChatsCount = compactHandoffs ? 1 : 2

  const leadHome = CHATS.leadHome
  const teamLead = createBot({
    id: 'bot-team-lead',
    folder: 'team-lead',
    name: 'Team Lead',
    roleLabel: 'Coordination - Planning',
    avatarSrc: SHOWCASE_AVATARS['bot-team-lead'],
    accentHex: '#7c3aed',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 2,
    homeTasks: taskChecklist({
      currentTitle: 'Align wave owners for Alpha App',
      source: 'todowrite',
      steps: [
        { title: 'Collect wave scope from Alpha App backlog', status: 'done' },
        { title: 'Split delivery into two parallel waves', status: 'done' },
        { title: 'Align wave owners for Alpha App', status: 'in_progress' },
        { title: 'Review responsive layout handoff', status: 'pending' },
        { title: 'Confirm validation checkpoint with QA', status: 'pending' },
        { title: 'Report delivery summary to Operator', status: 'pending' }
      ]
    }),
    ...chartFields({
      homeChatId: leadHome,
      nowMs: SHOWCASE_NOW_MS,
      total: 12,
      payload: 12,
      startContext: 92_000,
      endContext: 212_000,
      missRound: 7,
      stepMinutes: 3
    }),
    lastActivityAtMs: secondsAgo(6)
  })
  teamLead.activeWorkers = [
    createWorker(teamLead, {
      dispatchId: DISPATCHES.leadW1,
      startedAtMs: minutesAgo(9),
      lastOutputAtMs: secondsAgo(6),
      title: 'Coordinate wave handoffs for Alpha App',
      fullTitle: 'Coordinate wave handoffs for Alpha App',
      itemNumber: 318,
      itemTitle: 'Wave-based handoff board for Alpha App',
      workspaceLabel: 'alpha-app',
      worktreeBranch: 'feat/wave-handoff-board',
      workspaceId: 'ws-show-lead',
      toolName: 'read_file',
      toolInput: 'docs/wave-plan.md',
      lastMessage: 'Wave 2 in progress across two workers',
      fullLastMessage: 'Wave 2 in progress across two workers',
      tasks: taskChecklist({
        currentTitle: 'Update wave status board',
        source: 'todowrite',
        steps: [
          { title: 'Draft wave plan for Alpha App', status: 'done' },
          { title: 'Update wave status board', status: 'in_progress' },
          { title: 'Summarize delivery evidence', status: 'pending' }
        ]
      }),
      rounds: workerRoundSeries({
        nowMs: SHOWCASE_NOW_MS,
        total: 4,
        payload: 4,
        startContext: 40_000,
        endContext: 70_000,
        stepMinutes: 2
      })
    })
  ]

  const frontHome = CHATS.frontHome
  const frontChatA = recentChat({
    chatId: CHATS.frontHandoffA,
    title: 'Team Lead: Wave 2 - responsive layout for Alpha App',
    atMs: minutesAgo(4),
    roundsCount: 4,
    contextPct: 18,
    isRunning: true
  })
  frontChatA.modelLabel = 'OpenCode Go · deepseek-v4.1-flash'
  const frontChatB = recentChat({
    chatId: CHATS.frontHandoffB,
    title: 'Team Lead: Wave 3 - animation polish for Alpha App',
    atMs: minutesAgo(3),
    roundsCount: 3,
    contextPct: 14,
    isRunning: true
  })
  frontChatB.modelLabel = 'OpenCode Go · deepseek-v4.1-flash'
  const frontend = createBot({
    id: 'bot-frontend',
    folder: 'frontend',
    name: 'Frontend',
    roleLabel: 'Frontend - Alpha App',
    avatarSrc: SHOWCASE_AVATARS['bot-frontend'],
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: frontendChatsCount,
    openItemsCount: 1,
    activeNonHomeChats: frontendChatsCount > 1 ? [frontChatA, frontChatB] : [frontChatA],
    ...chartFields({
      homeChatId: frontHome,
      nowMs: SHOWCASE_NOW_MS,
      total: 10,
      payload: 10,
      startContext: 64_000,
      endContext: 186_000,
      missRound: 6,
      stepMinutes: 4
    }),
    lastActivityAtMs: secondsAgo(4)
  })
  frontend.activeWorkers = [
    createWorker(frontend, {
      dispatchId: DISPATCHES.frontW1,
      startedAtMs: minutesAgo(8),
      lastOutputAtMs: secondsAgo(7),
      creatorSessionId: CHATS.frontHandoffA,
      title: 'Implement responsive grid for Alpha App',
      fullTitle: 'Implement responsive grid for Alpha App',
      itemNumber: 319,
      itemTitle: 'Responsive layout pass for Alpha App',
      workspaceLabel: 'alpha-app',
      worktreeBranch: 'feat/responsive-grid',
      workspaceId: 'ws-show-front',
      toolName: 'edit_file',
      toolInput: 'src/components/Board.tsx',
      lastMessage: 'Grid breakpoints updated for compact cards',
      fullLastMessage: 'Grid breakpoints updated for compact cards',
      tasks: taskChecklist({
        currentTitle: 'Tune compact card spacing',
        source: 'todowrite',
        steps: [
          { title: 'Review responsive breakpoints', status: 'done' },
          { title: 'Tune compact card spacing', status: 'in_progress' },
          { title: 'Capture 3 viewport screenshots', status: 'pending' }
        ]
      }),
      rounds: workerRoundSeries({
        nowMs: SHOWCASE_NOW_MS,
        total: 4,
        payload: 4,
        startContext: 52_000,
        endContext: 96_000,
        missRound: 3,
        stepMinutes: 2
      })
    })
  ]
  if (frontendChatsCount > 1) {
    frontend.activeWorkers.push(
      createWorker(frontend, {
        dispatchId: DISPATCHES.frontW2,
        startedAtMs: minutesAgo(5),
        lastOutputAtMs: secondsAgo(4),
        creatorSessionId: CHATS.frontHandoffB,
        title: 'Polish wave transition animations',
        fullTitle: 'Polish wave transition animations',
        itemNumber: 319,
        itemTitle: 'Responsive layout pass for Alpha App',
        workspaceLabel: 'alpha-app',
        worktreeBranch: 'feat/wave-handoff-board',
        workspaceId: 'ws-show-front',
        toolName: 'edit_file',
        toolInput: 'src/components/WaveGraph.tsx',
        lastMessage: 'Wave transitions tuned to reduced motion',
        fullLastMessage: 'Wave transitions tuned to reduced motion',
        rounds: workerRoundSeries({
          nowMs: SHOWCASE_NOW_MS,
          total: 3,
          payload: 3,
          startContext: 30_000,
          endContext: 48_000,
          stepMinutes: 2
        })
      }),
      createWorker(frontend, {
        dispatchId: DISPATCHES.frontDone,
        state: 'succeeded',
        startedAtMs: minutesAgo(18),
        lastOutputAtMs: minutesAgo(15),
        creatorSessionId: CHATS.frontHandoffB,
        title: 'Draft responsive breakpoints',
        fullTitle: 'Draft responsive breakpoints',
        itemNumber: 319,
        itemTitle: 'Responsive layout pass for Alpha App',
        workspaceLabel: 'alpha-app',
        worktreeBranch: 'feat/wave-handoff-board',
        workspaceId: 'ws-show-front',
        rounds: workerRoundSeries({
          nowMs: minutesAgo(15),
          total: 2,
          payload: 2,
          startContext: 24_000,
          endContext: 36_000,
          stepMinutes: 2
        })
      })
    )
  }

  const qaHome = CHATS.qaHome
  const qaRecentChat = recentChat({
    chatId: CHATS.qaHandoff,
    title: 'Validate wave handoffs on staging',
    atMs: minutesAgo(5),
    roundsCount: 2,
    contextPct: 12,
    isRunning: !focusScene
  })
  qaRecentChat.hostId = 'workstation'
  qaRecentChat.modelLabel = 'OpenCode Go · deepseek-v4.1-flash'
  const qa = focusScene
    ? createBot({
        id: 'bot-qa',
        folder: 'qa',
        name: 'QA',
        roleLabel: 'QA - Core API',
        avatarSrc: SHOWCASE_AVATARS['bot-qa'],
        accentHex: '#0f766e',
        liveState: 'idle',
        activeChatsCount: 0,
        openItemsCount: 1,
        needsYouCount: 0,
        hostKind: 'ssh',
        hostId: 'workstation',
        hostDetail: 'Workstation',
        recentNonHomeChat: qaRecentChat,
        ...chartFields({
          homeChatId: qaHome,
          nowMs: hoursAgo(2),
          total: 8,
          payload: 8,
          startContext: 48_000,
          endContext: 132_000,
          stepMinutes: 3
        }),
        chatLastActivityAtMs: minutesAgo(5),
        lastActivityAtMs: minutesAgo(5)
      })
    : createBot({
        id: 'bot-qa',
        folder: 'qa',
        name: 'QA',
        roleLabel: 'QA - Core API',
        avatarSrc: SHOWCASE_AVATARS['bot-qa'],
        accentHex: '#0f766e',
        liveState: 'working',
        activeChatsCount: 1,
        openItemsCount: 1,
        needsYouCount: needsYou ? 1 : 0,
        hostKind: 'ssh',
        hostId: 'workstation',
        hostDetail: 'Workstation',
        activeNonHomeChats: [qaRecentChat],
        ...chartFields({
          homeChatId: qaHome,
          nowMs: SHOWCASE_NOW_MS,
          total: 8,
          payload: 8,
          startContext: 48_000,
          endContext: 132_000,
          stepMinutes: 3
        }),
        lastActivityAtMs: secondsAgo(5)
      })
  qa.activeWorkers = []
  if (!focusScene) {
    qa.activeWorkers = [
      createWorker(qa, {
        dispatchId: DISPATCHES.qaW1,
        startedAtMs: minutesAgo(6),
        lastOutputAtMs: secondsAgo(5),
        creatorSessionId: CHATS.qaHandoff,
        host: 'Workstation',
        hostId: 'workstation',
        hostKind: 'ssh',
        hostDetail: 'Workstation',
        title: 'Validate wave handoffs on staging',
        fullTitle: 'Validate wave handoffs on staging',
        itemNumber: 320,
        itemTitle: 'Approve staging cutover for Core API',
        workspaceLabel: 'core-api',
        worktreeBranch: 'qa/wave-validation',
        workspaceId: 'ws-show-qa',
        toolName: 'bash',
        toolInput: 'npm run test:integration',
        lastMessage: 'Integration suite running on staging',
        fullLastMessage: 'Integration suite running on staging',
        rounds: workerRoundSeries({
          nowMs: SHOWCASE_NOW_MS,
          total: 3,
          payload: 3,
          startContext: 20_000,
          endContext: 44_000,
          stepMinutes: 2
        })
      })
    ]
  }

  const docsHome = CHATS.docsHome
  const docs = focusScene
    ? createBot({
        id: 'bot-docs',
        folder: 'docs',
        name: 'Docs',
        roleLabel: 'Docs - Design System',
        avatarSrc: SHOWCASE_AVATARS['bot-docs'],
        accentHex: '#b45309',
        provider: ANTIGRAVITY,
        liveState: 'idle',
        activeChatsCount: 0,
        openItemsCount: 0,
        modelContextLimit: 200_000,
        chatRounds: cleanHomeSeries(hoursAgo(26)),
        chatUsageId: docsHome,
        telemetryChat: homeChatRef(docsHome, hoursAgo(26)),
        latestChat: homeChatRef(docsHome, hoursAgo(26)),
        lastActivityAtMs: hoursAgo(26)
      })
    : createBot({
        id: 'bot-docs',
        folder: 'docs',
        name: 'Docs',
        roleLabel: 'Docs - Design System',
        avatarSrc: SHOWCASE_AVATARS['bot-docs'],
        accentHex: '#b45309',
        provider: ANTIGRAVITY,
        liveState: 'working',
        activeChatsCount: 0,
        openItemsCount: 1,
        modelContextLimit: 200_000,
        ...chartFields({
          homeChatId: docsHome,
          nowMs: SHOWCASE_NOW_MS,
          total: 8,
          payload: 8,
          startContext: 28_000,
          endContext: 74_000,
          stepMinutes: 5
        }),
        lastActivityAtMs: secondsAgo(8)
      })
  docs.activeWorkers = []
  if (!focusScene) {
    docs.activeWorkers = [
      createWorker(docs, {
        dispatchId: DISPATCHES.docsW1,
        startedAtMs: minutesAgo(7),
        lastOutputAtMs: secondsAgo(8),
        agentIconSrc: 'assets/agent-icons/antigravity.png',
        title: 'Refresh Design System migration guide',
        fullTitle: 'Refresh Design System migration guide',
        itemNumber: 321,
        itemTitle: 'Design System migration guide',
        workspaceLabel: 'design-system',
        worktreeBranch: 'docs/tokens-guide',
        workspaceId: 'ws-show-docs',
        toolName: 'edit_file',
        toolInput: 'docs/migration.md',
        lastMessage: 'Token migration examples updated',
        fullLastMessage: 'Token migration examples updated',
        rounds: workerRoundSeries({
          nowMs: SHOWCASE_NOW_MS,
          total: 3,
          payload: 3,
          startContext: 18_000,
          endContext: 34_000,
          stepMinutes: 2
        })
      })
    ]
  }

  const bots = [teamLead, frontend, qa, docs]
  if (includeReviewer) {
    const reviewerHome = CHATS.reviewerHome
    const reviewer = createBot({
      id: 'bot-reviewer',
      folder: 'reviewer',
      name: 'Reviewer',
      roleLabel: 'Review - Quality gate',
      avatarSrc: SHOWCASE_AVATARS['bot-reviewer'],
      accentHex: '#475569',
      liveState: 'idle',
      activeChatsCount: 0,
      openItemsCount: 0,
      chatRounds: cleanHomeSeries(hoursAgo(30)),
      chatUsageId: reviewerHome,
      telemetryChat: homeChatRef(reviewerHome, hoursAgo(30)),
      latestChat: homeChatRef(reviewerHome, hoursAgo(30)),
      lastActivityAtMs: hoursAgo(30)
    })
    bots.push(reviewer)
  }
  return bots
}

function buildItems() {
  const { baseItem } = buildRichItemData()
  const frontHome = CHATS.frontHome
  const itemFront = createItem({
    number: 319,
    title: 'Responsive layout pass for Alpha App',
    bot: { id: 'bot-frontend', name: 'Frontend' },
    stage: 'autor',
    status: 'in-progress',
    progressPct: 55,
    nextStepLabel: 'Finish compact card layout',
    linkedDispatches: [DISPATCHES.frontW1],
    createdAtMs: minutesAgo(28),
    updatedAtMs: minutesAgo(2),
    repoName: 'alpha-app',
    prNumber: 813,
    prChecks: 'pending',
    description: 'Tighten compact card spacing and verify responsive breakpoints at three viewports.',
    tasks: taskChecklist({
      currentTitle: 'Tune compact card spacing',
      source: 'todowrite',
      steps: [
        { title: 'Review responsive breakpoints', status: 'done' },
        { title: 'Tune compact card spacing', status: 'in_progress' },
        { title: 'Capture 3 viewport screenshots', status: 'pending' }
      ]
    })
  })
  itemFront.linkedPrUrl = 'https://github.com/team-flow/alpha-app/pull/813'
  itemFront.linkedPrRef = 'alpha-app#813'

  const itemDocs = createItem({
    number: 321,
    title: 'Design System migration guide',
    bot: { id: 'bot-docs', name: 'Docs' },
    stage: 'autor',
    status: 'in-progress',
    progressPct: 64,
    nextStepLabel: 'Publish token migration examples',
    linkedDispatches: [DISPATCHES.docsW1],
    createdAtMs: minutesAgo(32),
    updatedAtMs: minutesAgo(3),
    repoName: 'design-system',
    prNumber: 814,
    prChecks: 'pending',
    description: 'Document token migration steps and before/after examples for the Design System.',
    usage: {
      tokens: { input: 120_000, output: 4_000, cacheRead: 640_000, cacheWrite: 0, reasoning: 9_000 },
      timeStatus: 'running',
      createdAtMs: minutesAgo(32),
      executionStartedAtMs: minutesAgo(30)
    }
  })
  itemDocs.linkedPrUrl = 'https://github.com/team-flow/design-system/pull/814'
  itemDocs.linkedPrRef = 'design-system#814'

  const itemQaPending = createItem({
    number: 325,
    title: 'Validate wave handoffs on staging',
    bot: { id: 'bot-qa', name: 'QA' },
    stage: 'autor',
    status: 'in-progress',
    progressPct: 45,
    nextStepLabel: 'Run integration suite on staging',
    linkedDispatches: [],
    createdAtMs: minutesAgo(18),
    updatedAtMs: minutesAgo(2),
    repoName: 'core-api',
    description: 'Run the integration suite on staging and record handoff validation evidence for Core API.'
  })

  const itemWaiting = createItem({
    number: 322,
    title: 'Review Alpha App release notes',
    bot: { id: 'bot-reviewer', name: 'Reviewer' },
    stage: 'release',
    status: 'waiting',
    progressPct: 90,
    nextStepLabel: 'Awaiting release window approval',
    linkedDispatches: [],
    createdAtMs: minutesAgo(40),
    updatedAtMs: minutesAgo(5),
    repoName: 'alpha-app',
    description: 'Release notes are drafted; waiting for the agreed release window.'
  })

  const itemNeeds = createItem({
    number: 320,
    title: 'Approve staging cutover for Core API',
    bot: { id: 'bot-qa', name: 'QA' },
    stage: 'human-gate',
    status: 'needs-you',
    progressPct: 80,
    nextStepLabel: 'Awaiting human decision',
    linkedDispatches: [],
    createdAtMs: minutesAgo(22),
    updatedAtMs: minutesAgo(2),
    repoName: 'core-api',
    prNumber: 815,
    prChecks: 'pending',
    description: 'Staging cutover checklist is green and ready for approval.',
    question: 'Approve staging cutover for Core API?',
    questionPreview: 'Approve staging cutover for Core API?'
  })
  itemNeeds.linkedPrUrl = 'https://github.com/team-flow/core-api/pull/815'
  itemNeeds.linkedPrRef = 'core-api#815'

  const itemBacklogDocs = createItem({
    number: 323,
    title: 'Archive v1.2 release notes',
    bot: { id: 'bot-reviewer', name: 'Reviewer' },
    stage: 'spec',
    status: 'planned',
    progressPct: 0,
    nextStepLabel: 'Draft archive index',
    linkedDispatches: [],
    createdAtMs: minutesAgo(95),
    updatedAtMs: minutesAgo(70),
    repoName: 'design-system',
    description: 'Archive the v1.2 release notes and link them from the migration guide.'
  })
  const itemBacklogLead = createItem({
    number: 324,
    title: 'Evaluate keyboard shortcuts for the board',
    bot: { id: 'bot-reviewer', name: 'Reviewer' },
    stage: 'spec',
    status: 'planned',
    progressPct: 0,
    nextStepLabel: 'Collect shortcut candidates',
    linkedDispatches: [],
    createdAtMs: minutesAgo(110),
    updatedAtMs: minutesAgo(80),
    repoName: 'alpha-app',
    description: 'Evaluate keyboard shortcuts for moving across pipeline tabs and opening items.'
  })
  return { baseItem, itemFront, itemDocs, itemQaPending, itemWaiting, itemNeeds, itemBacklogDocs, itemBacklogLead }
}

function buildDoneHistoryItems() {
  const createdAtMs = minutesAgo(180)
  const closedAtMs = minutesAgo(35)
  const secondCreatedAtMs = minutesAgo(260)
  const secondClosedAtMs = minutesAgo(140)
  const usage = workerRoundUsage({
    nowMs: closedAtMs,
    total: 5,
    startContext: 80_000,
    endContext: 140_000,
    stepMinutes: 4
  })
  return [
    {
      key: 'bot-team-lead#310',
      number: 310,
      title: 'Add dark theme tokens to Design System',
      status: 'done',
      ownerBotId: 'bot-team-lead',
      ownerBotName: 'Team Lead',
      hostKind: 'local',
      repoName: 'design-system',
      linkedPrUrl: 'https://github.com/team-flow/design-system/pull/811',
      linkedPrNumber: 811,
      linkedPrState: 'MERGED',
      linkedPrChecks: 'passed',
      linkedPrRef: 'design-system#811',
      description: 'Theme tokens consolidated and documented for both light and dark themes.',
      doneMeans: 'Theme tokens consolidated; contrast verified; docs updated.',
      closeNote: 'Merged with CI green.',
      assigneeBotName: 'Frontend',
      linkedDispatches: [DISPATCHES.leadW1],
      createdAtMs,
      updatedAtMs: closedAtMs,
      closedAtMs,
      usage: {
        tokens: usage.tokens,
        tokensPartial: false,
        timeStatus: 'closed',
        createdAtMs,
        closedAtMs: closedAtMs,
        principal: {
          chatId: CHATS.leadHome,
          tokens: usage.tokens,
          rounds: usage.series,
          modelContextLimit: DEFAULT_CONTEXT_LIMIT
        },
        delegatedSessions: [],
        dispatches: {}
      }
    },
    {
      key: 'bot-frontend#309',
      number: 309,
      title: 'Polish compact worker rows for Alpha App',
      status: 'done',
      ownerBotId: 'bot-frontend',
      ownerBotName: 'Frontend',
      hostKind: 'local',
      repoName: 'alpha-app',
      linkedPrUrl: 'https://github.com/team-flow/alpha-app/pull/810',
      linkedPrNumber: 810,
      linkedPrState: 'MERGED',
      linkedPrChecks: 'passed',
      linkedPrRef: 'alpha-app#810',
      description: 'Compact worker rows aligned with the new board layout.',
      doneMeans: 'Worker rows aligned and verified in three viewports.',
      closeNote: 'Merged with CI green.',
      assigneeBotName: 'Frontend',
      linkedDispatches: [],
      createdAtMs: secondCreatedAtMs,
      updatedAtMs: secondClosedAtMs,
      closedAtMs: secondClosedAtMs,
      usage: {
        tokens: { input: 64_000, output: 3_000, cacheRead: 420_000, cacheWrite: 0, reasoning: 4_000 },
        tokensPartial: false,
        timeStatus: 'closed',
        createdAtMs: secondCreatedAtMs,
        closedAtMs: secondClosedAtMs,
        principal: {
          chatId: CHATS.frontHome,
          tokens: { input: 64_000, output: 3_000, cacheRead: 420_000, cacheWrite: 0, reasoning: 4_000 },
          rounds: workerRoundSeries({
            nowMs: secondClosedAtMs,
            total: 3,
            payload: 3,
            startContext: 40_000,
            endContext: 72_000,
            stepMinutes: 4
          }),
          modelContextLimit: DEFAULT_CONTEXT_LIMIT
        },
        delegatedSessions: [],
        dispatches: {}
      }
    }
  ]
}

function healthySystemMetrics() {
  const GiB = 1024 * 1024 * 1024
  return {
    atMs: SHOWCASE_NOW_MS,
    worker: { rssBytes: 38 * 1024 * 1024, cpuPercent: 0.9 },
    host: {
      totalMemBytes: 32 * GiB,
      freeMemBytes: 18 * GiB,
      usedMemBytes: 14 * GiB,
      memoryUsagePercent: 43.8,
      cpuPercent: 12.4,
      cpuCount: 10
    }
  }
}

export function buildShowcaseData(options = {}) {
  const {
    includeReviewer = false,
    compactHandoffs = false,
    includeNeedsItem = true,
    liteWorkers = false,
    liteItems = false,
    focusScene = false
  } = options
  const bots = buildBots({ includeReviewer, compactHandoffs, needsYou: includeNeedsItem, focusScene })
  if (liteWorkers) {
    for (const bot of bots) {
      for (const worker of bot.activeWorkers ?? []) {
        delete worker.workspaceId
        delete worker.worktreeIdentityKey
        delete worker.worktreeExists
        delete worker.toolName
        delete worker.toolInput
        delete worker.fullToolText
      }
    }
  }
  const itemsBundle = buildItems()
  const { itemInsights } = buildRichItemData()
  let items
  if (focusScene) {
    items = [itemsBundle.baseItem, itemsBundle.itemFront, itemsBundle.itemQaPending]
  } else if (liteItems) {
    for (const item of [itemsBundle.baseItem, itemsBundle.itemFront, itemsBundle.itemDocs]) {
      delete item.assigneeBotName
    }
    delete itemsBundle.baseItem.handoffTargetBotId
    delete itemsBundle.baseItem.handoffTargetName
    items = [itemsBundle.baseItem, itemsBundle.itemFront, itemsBundle.itemDocs]
  } else {
    items = [
      itemsBundle.baseItem,
      itemsBundle.itemFront,
      itemsBundle.itemDocs,
      itemsBundle.itemWaiting,
      ...(includeNeedsItem ? [itemsBundle.itemNeeds] : []),
      itemsBundle.itemBacklogDocs,
      itemsBundle.itemBacklogLead
    ]
  }
  const snapshot = createSnapshot({
    language: 'en',
    nowMs: SHOWCASE_NOW_MS,
    bots,
    items,
    edges: []
  })
  snapshot.systemMetrics = healthySystemMetrics()
  snapshot.stageLabels = {
    ...snapshot.stageLabels,
    'review-local': 'Local review',
    'human-gate': 'Human gate'
  }
  snapshot.activityFeed = buildActivityFeed()
  snapshot.summary = {
    ...snapshot.summary,
    needsYou: includeNeedsItem ? 1 : 0,
    inProgress: items.filter((item) => item.status === 'in-progress' || item.status === 'reviewing').length,
    waiting: items.filter((item) => item.status === 'waiting').length,
    activeWorkersLocal: bots.reduce(
      (count, bot) =>
        count +
        bot.activeWorkers.filter(
          (worker) =>
            worker.kind !== 'session' &&
            !worker.dispatchId.startsWith('session:') &&
            worker.state === 'working' &&
            (worker.hostKind ?? 'local') === 'local'
        ).length,
      0
    ),
    activeWorkersSsh: bots.reduce(
      (count, bot) =>
        count +
        bot.activeWorkers.filter(
          (worker) => worker.state === 'working' && worker.hostKind === 'ssh'
        ).length,
      0
    )
  }
  return {
    bots,
    items,
    snapshot,
    itemInsightsByNumber: { '318': itemInsights },
    doneHistoryItems: buildDoneHistoryItems(),
    assets: buildAssets(),
    roundDetailsBySession: buildRoundDetailsBySession(),
    expectedBotIds: bots.map((bot) => bot.id)
  }
}

function scenario(options) {
  const {
    id,
    title,
    purpose,
    width,
    height,
    theme,
    includeReviewer = false,
    compactHandoffs = false,
    includeNeedsItem = true,
    liteWorkers = false,
    liteItems = false,
    focusScene = false,
    storage = {}
  } = options
  const data = buildShowcaseData({
    includeReviewer,
    compactHandoffs,
    includeNeedsItem,
    liteWorkers,
    liteItems,
    focusScene
  })
  const mergedStorage = {
    [SHOWCASE_STORAGE_KEYS.botOrder]: JSON.stringify({
      version: 1,
      order: SHOWCASE_BOT_ORDER,
      mode: 'manual'
    }),
    ...storage
  }
  return {
    id,
    title,
    purpose,
    width,
    height,
    theme,
    lang: 'en',
    nowMs: SHOWCASE_NOW_MS,
    snapshot: data.snapshot,
    itemInsightsByNumber: data.itemInsightsByNumber,
    doneHistoryItems: data.doneHistoryItems,
    assets: data.assets,
    roundDetailsBySession: data.roundDetailsBySession,
    expectedBotIds: data.expectedBotIds,
    storage: mergedStorage
  }
}

export function buildShowcaseScenarios() {
  return [
    scenario({
      id: 'showcase-cover',
      title: 'Showcase cover (dark, 1280x800)',
      purpose: 'Hero dark com topbar em 1 linha, chips Local/SSH, RAM/CPU saudavel, gavetas e 4 bots ativos.',
      width: 1280,
      height: 800,
      theme: 'dark',
      compactHandoffs: true,
      includeNeedsItem: false,
      liteWorkers: true,
      liteItems: true,
      storage: {
        [SHOWCASE_STORAGE_KEYS.esteira]: 'collapsed',
        [SHOWCASE_STORAGE_KEYS.focusMode]: '0'
      }
    }),
    scenario({
      id: 'showcase-dark',
      title: 'Showcase dark completo (1280x800)',
      purpose: 'Tema escuro completo com esteira aberta, gate humano, kanban/list e bots ativos.',
      width: 1280,
      height: 800,
      theme: 'dark',
      includeReviewer: true,
      compactHandoffs: true,
      storage: {
        [SHOWCASE_STORAGE_KEYS.esteira]: 'auto',
        [SHOWCASE_STORAGE_KEYS.focusMode]: '0'
      }
    }),
    scenario({
      id: 'showcase-light',
      title: 'Showcase light theme completo (1280x800)',
      purpose: 'Light theme completo com a mesma riqueza de dados do dark theme.',
      width: 1280,
      height: 800,
      theme: 'light',
      includeReviewer: true,
      compactHandoffs: true,
      storage: {
        [SHOWCASE_STORAGE_KEYS.esteira]: 'auto',
        [SHOWCASE_STORAGE_KEYS.focusMode]: '0'
      }
    }),
    scenario({
      id: 'showcase-pipeline',
      title: 'Demo GIF - Pipeline & Kanban',
      purpose: 'Abre Pipeline, alterna Active/Backlog/Completed e List/Kanban/Activity.',
      width: 1024,
      height: 640,
      theme: 'dark',
      includeReviewer: true,
      compactHandoffs: true,
      storage: {
        [SHOWCASE_STORAGE_KEYS.esteira]: 'collapsed',
        [SHOWCASE_STORAGE_KEYS.focusMode]: '0'
      }
    }),
    scenario({
      id: 'showcase-drawer',
      title: 'Demo GIF - Drawer DAG & Gantt',
      purpose: 'Abre item multi-onda, navega no DAG/Gantt, abre inspetor e rola ate a auditoria bento.',
      width: 1024,
      height: 640,
      theme: 'dark',
      includeReviewer: true,
      storage: {
        [SHOWCASE_STORAGE_KEYS.esteira]: 'auto',
        [SHOWCASE_STORAGE_KEYS.focusMode]: '0'
      }
    }),
    scenario({
      id: 'showcase-handoffs',
      title: 'Demo GIF - Handoffs & Live Tasks',
      purpose: 'Multiplos handoffs no bot com acordeao/ondas e checklist de Tasks atualizando ao vivo.',
      width: 1024,
      height: 640,
      theme: 'dark',
      includeReviewer: true,
      storage: {
        [SHOWCASE_STORAGE_KEYS.esteira]: 'collapsed',
        [SHOWCASE_STORAGE_KEYS.focusMode]: '0'
      }
    }),
    scenario({
      id: 'showcase-tokens',
      title: 'Demo GIF - Tokens & Cost fidelity',
      purpose: 'Graficos Base + delta por rodada com cache miss e bloco Tokens & Cost no drawer.',
      width: 1024,
      height: 640,
      theme: 'dark',
      includeReviewer: true,
      compactHandoffs: true,
      storage: {
        [SHOWCASE_STORAGE_KEYS.esteira]: 'auto',
        [SHOWCASE_STORAGE_KEYS.focusMode]: '0'
      }
    }),
    scenario({
      id: 'showcase-focus',
      title: 'Demo GIF - Surgical Focus Mode (Proposta A)',
      purpose:
        'Modo Foco Cirurgico: switch no cabecalho, 2 bots rodando em destaque, bot ocioso com item em 1 linha compacta e gaveta de repouso com avatar stack.',
      width: 1024,
      height: 640,
      theme: 'dark',
      includeReviewer: true,
      compactHandoffs: true,
      focusScene: true,
      storage: {
        [SHOWCASE_STORAGE_KEYS.esteira]: 'collapsed',
        [SHOWCASE_STORAGE_KEYS.focusMode]: '0'
      }
    })
  ]
}

export function getShowcaseScenarioMap() {
  return new Map(buildShowcaseScenarios().map((entry) => [entry.id, entry]))
}
