import { assert, test } from 'orca/testing'
import { readPanelCss } from './panel-css-helper'
import type { TelemetrySnapshot, WorkerExecution } from './types'
import { NOW, brt, clickDom, makeBot, sliceCard, createDom, mountPanelFrameFresh, item145CleanSeries, item145Worker, sliceThread, item151Checklist, item170Snapshot } from './panel-frame-dom-test-helpers'

function item175HandoffSnapshot(): TelemetrySnapshot {
  const sender = makeBot({
    id: 'bot-lead-175',
    name: 'Team lead',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' },
    accentHex: '#6d28d9'
  })
  const chatId = 'chat-handoff-175'
  const dispatchId = `session:bot-handoff-175:${chatId}`
  const mailPrompt =
    '──── From: Agente Orca (handoff) ────\nSubject: Revisar entrega do item 175\nTrecho complementar util do pedido'
  const sessionBase = item145Worker(
    'bot-handoff-175',
    'Orca-Dev',
    dispatchId,
    'antigravity',
    'Team lead: Revisar entrega do item 175'
  )
  const session: WorkerExecution = {
    ...sessionBase,
    kind: 'session',
    homeChat: false,
    chatId,
    title: 'Team lead: Revisar entrega do item 175',
    fullTitle: 'Team lead: Revisar entrega do item 175',
    prompt: mailPrompt,
    fullPrompt: mailPrompt,
    workspaceId: 'ws-handoff-175',
    workspaceLabel: 'Orca-Dev',
    effort: 'HIGH',
    originSessionId: 'origin-session-175'
  }
  delete (session as { worktreeBranch?: string }).worktreeBranch
  const fallbackSessionBase = item145Worker(
    'bot-handoff-175',
    'Orca-Dev',
    'session:bot-handoff-175:chat-direct-175',
    'antigravity',
    'Chat sem remetente identificavel'
  )
  const fallbackSession: WorkerExecution = {
    ...fallbackSessionBase,
    kind: 'session',
    homeChat: false,
    chatId: 'chat-direct-175',
    title: 'Chat sem remetente identificavel',
    fullTitle: 'Chat sem remetente identificavel',
    prompt: '──── From: Agente Orca (handoff) ────\nSubject: Assunto sem remetente\ncorpo',
    fullPrompt: '──── From: Agente Orca (handoff) ────\nSubject: Assunto sem remetente\ncorpo',
    workspaceId: 'ws-direct-175',
    workspaceLabel: 'Orca-Dev',
    effort: 'HIGH'
  }
  delete (fallbackSession as { worktreeBranch?: string }).worktreeBranch
  const bot = makeBot({
    id: 'bot-handoff-175',
    name: 'Orca-Dev',
    agent: 'antigravity',
    rawAgent: 'antigravity/gemini-4-neon',
    liveProvider: 'antigravity',
    modelLabel: 'Antigravity · gemini-4-neon',
    effort: 'HIGH',
    liveState: 'working',
    chatRounds: item145CleanSeries(),
    chatTelemetryAvailable: true,
    hasLocalTelemetry: true,
    modelContextLimit: 1_000_000,
    activeWorkers: [session, fallbackSession],
    recentNonHomeChat: {
      sessionId: chatId,
      chatId,
      title: 'Team lead: Revisar entrega do item 175',
      hostId: 'local',
      contextPct: 8,
      roundsCount: 2,
      activityAtMs: NOW - 5_000,
      lastActivityAtMs: NOW - 5_000,
      activityAt: brt(NOW - 5_000),
      isActive: true,
      isRunning: true,
      status: 'active',
      originSessionId: 'origin-session-175'
    },
    lastActivityAtMs: NOW - 5_000,
    lastActivityAt: brt(NOW - 5_000)
  })
  const directBot = makeBot({
    id: 'bot-direct-175',
    name: 'Direto-175',
    liveState: 'working',
    chatRounds: item145CleanSeries(),
    recentNonHomeChat: {
      sessionId: 'chat-direct-live-175',
      chatId: 'chat-direct-live-175',
      title: 'Nova tarefa direta 175',
      hostId: 'local',
      contextPct: 10,
      roundsCount: 2,
      activityAtMs: NOW - 4_000,
      lastActivityAtMs: NOW - 4_000,
      activityAt: brt(NOW - 4_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    },
    lastActivityAtMs: NOW - 4_000,
    lastActivityAt: brt(NOW - 4_000)
  })
  return {
    generatedAtMs: NOW,
    revision: 175,
    bots: [sender, bot, directBot],
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 1,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function item175TruncatedHandoffSnapshot(options: {
  title: string
  prompt: string
  promptTruncated?: string
}): TelemetrySnapshot {
  const chatId = 'chat-handoff-175'
  const dispatchId = `session:bot-orca-dev-175:${chatId}`
  const sessionBase = item145Worker(
    'bot-orca-dev-175',
    'Orca-Dev',
    dispatchId,
    'antigravity',
    options.title
  )
  const session: WorkerExecution = {
    ...sessionBase,
    kind: 'session',
    homeChat: false,
    chatId,
    title: options.title,
    fullTitle: options.title,
    prompt: options.promptTruncated ?? options.prompt,
    fullPrompt: options.prompt,
    workspaceId: 'ws-handoff-175',
    workspaceLabel: 'Orca-Dev',
    effort: 'HIGH',
    originSessionId: 'origin-session-175'
  }
  delete (session as { worktreeBranch?: string }).worktreeBranch
  const bot = makeBot({
    id: 'bot-orca-dev-175',
    name: 'Orca-Dev',
    agent: 'antigravity',
    rawAgent: 'antigravity/gemini-4-neon',
    liveProvider: 'antigravity',
    modelLabel: 'Antigravity · gemini-4-neon',
    effort: 'HIGH',
    liveState: 'working',
    chatRounds: item145CleanSeries(),
    chatTelemetryAvailable: true,
    hasLocalTelemetry: true,
    modelContextLimit: 1_000_000,
    activeWorkers: [session]
  })
  return {
    generatedAtMs: NOW,
    revision: 175,
    bots: [bot],
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 1,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

async function mountItem175TruncatedHandoff(
  tag: string,
  options: { title: string; prompt: string; promptTruncated?: string }
): Promise<{ dom: ReturnType<typeof createDom>; thread: () => string }> {
  const snapshot = item175TruncatedHandoffSnapshot(options)
  const dom = createDom(snapshot)
  await mountPanelFrameFresh(tag)
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  return {
    dom,
    thread: () => sliceThread(dom.root.innerHTML, 'session:bot-orca-dev-175:chat-handoff-175')
  }
}

function item177OrderSnapshot(): TelemetrySnapshot {
  const snapshot = item175HandoffSnapshot()
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-handoff-175')!
  const session = bot.activeWorkers.find(
    (entry) => entry.kind === 'session' && entry.chatId === 'chat-handoff-175'
  )!
  session.tasks = item151Checklist([
    ['Abrir fixtures', 'done'],
    ['Validar ordem da árvore', 'in_progress'],
    ['Fechar estágio', 'pending']
  ])
  const child: WorkerExecution = {
    ...item145Worker('bot-handoff-175', 'Orca-Dev', 'ctx_child_177', 'opencode', 'Worker filho 177'),
    creatorSessionId: 'chat-handoff-175',
    itemNumber: 177
  }
  bot.activeWorkers.push(child)
  return snapshot
}

function item177WorkerReturnSnapshot(): TelemetrySnapshot {
  const snapshot = item175HandoffSnapshot()
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-handoff-175')!
  const session = bot.activeWorkers.find(
    (entry) => entry.kind === 'session' && entry.chatId === 'chat-handoff-175'
  )!
  const workerUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  session.prompt = `──── From: STRUCTWORKER_${workerUuid.toUpperCase()} (structworker_${workerUuid}) (worker_done) ──── Subject: Item 176 Estágio 3 concluído — PR #72 aberto\nEstágio 3 concluído: atualizei fixtures (sem pill Handoff legada, e mantive o restante curto)`
  session.fullPrompt = session.prompt
  const done: WorkerExecution = {
    ...item145Worker('bot-handoff-175', 'Orca-Dev', 'ctx_done_177', 'opencode', 'Worker concluído 177'),
    chatId: 'chat-handoff-175',
    handle: `structworker_${workerUuid}`,
    terminal: `structworker_${workerUuid}`,
    state: 'working',
    rawState: 'working',
    startedAtMs: NOW - 12_000,
    lastOutputAtMs: NOW - 2_000,
    itemNumber: 176,
    toolName: 'read_file',
    toolInput: 'SKILL.md',
    fullToolText: 'read_file: SKILL.md',
    currentTool: 'Read · SKILL.md'
  }
  const running: WorkerExecution = {
    ...item145Worker('bot-handoff-175', 'Orca-Dev', 'ctx_run_177', 'opencode', 'Worker rodando 177'),
    chatId: 'chat-handoff-175',
    state: 'working',
    rawState: 'working',
    startedAtMs: NOW - 12_000,
    lastOutputAtMs: NOW - 1_000,
    itemNumber: 176
  }
  bot.activeWorkers.push(done, running)
  snapshot.items = [
    {
      number: 176,
      title: 'Estágio 3 concluído — PR #72 aberto',
      ownerBotId: 'bot-handoff-175',
      ownerBotName: 'Orca-Dev',
      currentStage: 'release',
      nextStepLabel: 'Aguardando revisão',
      status: 'waiting',
      progressPct: 100,
      linkedDispatches: ['ctx_done_177', 'ctx_run_177'],
      createdAtMs: NOW - 120_000,
      updatedAtMs: NOW - 1_000
    }
  ]
  return snapshot
}

async function mountItem177Retorno(
  tag: string,
  options: { sessionTitle: string; prompt: string }
): Promise<{ dom: ReturnType<typeof createDom>; html: () => string }> {
  const snapshot = item175HandoffSnapshot()
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-handoff-175')!
  const session = bot.activeWorkers.find(
    (entry) => entry.kind === 'session' && entry.chatId === 'chat-handoff-175'
  )!
  session.title = options.sessionTitle
  session.fullTitle = options.sessionTitle
  session.prompt = options.prompt
  session.fullPrompt = options.prompt
  const dom = createDom(snapshot)
  await mountPanelFrameFresh(tag)
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  return { dom, html: () => sliceCard(dom.root.innerHTML, 'bot-handoff-175') }
}

test('Item 180: header de Handoff roxo sem bloco Detalhes/Retorno/Pedido abaixo da barra-pai', async () => {
  const snapshot = item175HandoffSnapshot()
  const dom = createDom(snapshot)
  await mountPanelFrameFresh('item175-handoff')
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  try {
    let html = dom.root.innerHTML
    const botCard = sliceCard(html, 'bot-handoff-175')
    assert.ok(botCard.includes('data-activity-tone="handoff"'))
    assert.ok(botCard.includes('● Handoff ativo'))
    assert.ok(botCard.includes('bot-activity-pill-handoff'))
    assert.equal(botCard.includes('● Novo chat ativo'), false)
    const directInitial = sliceCard(html, 'bot-direct-175')
    assert.ok(directInitial.includes('data-activity-tone="chat"'))
    assert.ok(directInitial.includes('● Novo chat ativo'))

    let thread = sliceThread(html, 'session:bot-handoff-175:chat-handoff-175')
    assert.ok(thread.includes('class="bot-secondary-chat-row bot-chat-parent bot-chat-parent-handoff'))
    assert.ok(thread.includes('Revisar entrega do item 175'))
    assert.ok(thread.includes('bot-secondary-chat-origin'))
    assert.equal(thread.includes('thread-session-toggle'), false)
    assert.equal(thread.includes('thread-session-details'), false)
    assert.equal(thread.includes('thread-session-extra'), false)
    assert.equal(thread.includes('class="thread-body"'), false)
    assert.equal(thread.includes('pedido-mail'), false)
    assert.equal(thread.includes('pedido-text'), false)
    assert.equal(thread.includes('thread-model'), false)
    assert.equal(thread.includes('🌿'), false)
    assert.equal(thread.includes('thread-ws'), false)

    const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    next.revision = 176
    next.generatedAtMs = NOW + 5_000
    const nextBot = next.bots.find((entry) => entry.id === 'bot-handoff-175')!
    const nextSession = nextBot.activeWorkers.find(
      (entry) => entry.dispatchId === 'session:bot-handoff-175:chat-handoff-175'
    )!
    nextSession.worktreeBranch = 'feat/item175-handoff'
    nextSession.modelLabel = 'OpenCode Go · deepseek-v4.1-flash'
    nextSession.effort = 'MAX'
    const nextDirect = next.bots.find((entry) => entry.id === 'bot-direct-175')!
    nextDirect.recentNonHomeChat!.title = 'Team lead: Handoff ativo do item 175'
    dom.emitSnapshot(next)
    html = dom.root.innerHTML
    const directPatched = sliceCard(html, 'bot-direct-175')
    assert.ok(directPatched.includes('data-activity-tone="handoff"'))
    assert.ok(directPatched.includes('● Handoff ativo'))
    assert.ok(directPatched.includes('bot-activity-pill-handoff'))
    assert.equal(directPatched.includes('● Novo chat ativo'), false)
    thread = sliceThread(html, 'session:bot-handoff-175:chat-handoff-175')
    assert.equal(thread.includes('thread-session-toggle'), false)
    assert.equal(thread.includes('thread-body'), false)
    assert.equal(thread.includes('pedido-mail'), false)
    assert.equal(thread.includes('thread-model'), false)
    assert.equal(thread.includes('feat/item175-handoff'), false)

    const fallbackThread = sliceThread(html, 'session:bot-handoff-175:chat-direct-175')
    assert.ok(fallbackThread.includes('chat-origin-avatar-fallback'))
    assert.equal(fallbackThread.includes('pedido-mail'), false)
    assert.equal(fallbackThread.includes('thread-session-toggle'), false)
    assert.equal(fallbackThread.includes('thread-body'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 180: chat de Handoff com prompt/assunto longo mantém a barra-pai sem bloco Pedido/Detalhes', async () => {
  const { dom, thread } = await mountItem175TruncatedHandoff('item175-truncated-live', {
    title: 'Orca-Dev: Item 175: Validacao PR #71 (Team Flow Cockpit — Handoff ativo…',
    prompt:
      '──── From: ORCA_SESSION_ID:3EAA4CEA-12B1-48AC-B99D-DF14E626B650 (orca_session_id:3eaa4cea-12b1-48ac-b99d-df14e626b650) (handoff) ──── Subject: Item 175: Validacao PR #71 (Team Flow Cockpit — Handoff a'
  })
  try {
    const html = thread()
    assert.ok(html.includes('class="bot-secondary-chat-row bot-chat-parent bot-chat-parent-handoff'))
    assert.ok(html.includes('Validacao PR #71'))
    assert.equal(html.includes('pedido-mail'), false)
    assert.equal(html.includes('pedido-text'), false)
    assert.equal(html.includes('thread-pedido'), false)
    assert.equal(html.includes('thread-session-toggle'), false)
    assert.equal(html.includes('thread-session-details'), false)
    assert.equal(html.includes('thread-body'), false)
    assert.equal(html.includes('▸ Detalhes'), false)
    assert.equal(html.includes('▸ Retorno'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 180: chat de Handoff com acentos no assunto não renderiza Pedido/Detalhes', async () => {
  const { dom, thread } = await mountItem175TruncatedHandoff('item175-accented-prefix', {
    title: 'Orca-Dev: Ação  com   acentos',
    prompt: 'Ação com acentos Complemento real'
  })
  try {
    const html = thread()
    assert.ok(html.includes('bot-chat-parent-handoff'))
    assert.equal(html.includes('class="pedido-text"'), false)
    assert.equal(html.includes('Complemento real'), false)
    assert.equal(html.includes('thread-body'), false)
    assert.equal(html.includes('thread-session-toggle'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 176: barra-pai de Handoff sem pill textual, avatar de origem clicável e sem caret órfão', async () => {
  const snapshot = item175HandoffSnapshot()
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-handoff-175')!
  const session = bot.activeWorkers.find(
    (entry) => entry.kind === 'session' && entry.chatId === 'chat-handoff-175'
  )!
  delete (session as { prompt?: string }).prompt
  delete (session as { fullPrompt?: string }).fullPrompt
  delete (session as { worktreeBranch?: string }).worktreeBranch
  session.originSessionId = '44444444-4444-4444-8444-444444444444'
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item176-handoff-clean')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    const card = sliceCard(html, 'bot-handoff-175')
    const thread = sliceThread(html, session.dispatchId)
    assert.ok(thread.includes('data-chat-kind="handoff"'))
    assert.ok(thread.includes('class="bot-secondary-chat-origin bot-secondary-chat-origin-link"'))
    assert.ok(thread.includes('data-open-origin-chat="1"'))
    assert.ok(thread.includes('title="Abrir chat de origem: Team lead"'))
    assert.ok(thread.includes('aria-label="Abrir chat de origem: Team lead"'))
    assert.ok(thread.includes('class="bot-secondary-chat-link'))
    assert.equal(thread.includes('bot-secondary-chat-tag'), false)
    assert.equal(thread.includes('Handoff ·'), false)
    assert.ok(thread.includes('bot-secondary-chat-time'))
    assert.equal(card.includes('Handoff ·'), false)
    assert.equal(card.includes('bot-chat-children'), false)
    assert.equal(thread.includes('thread-session-toggle'), false)
    assert.equal(thread.includes('thread-session-extra'), false)
    assert.equal(thread.includes('thread-session-details'), false)
    assert.equal(thread.includes('thread-body'), false)
    assert.equal(thread.includes('pedido-mail'), false)
    assert.equal(thread.includes('▸'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 176: BOTS DO TIME não renderiza faixa redundante Em handoff (N)', async () => {
  const snapshot = item170Snapshot()
  snapshot.edges = [
    {
      id: 'edge-176-active',
      fromBotId: 'bot-team-lead',
      toBotId: 'bot-orca-dev',
      kind: 'handoff',
      active: true,
      label: 'Revisar item 169'
    }
  ]
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item176-no-handoffs-bar')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    assert.ok(html.includes('data-dom-key="bots-grid"'))
    assert.equal(html.includes('handoffs-bar'), false)
    assert.equal(html.includes('Em handoff ('), false)
    assert.equal(html.includes('In handoff ('), false)
    assert.equal(html.includes('handoff-item-badge'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 176: L1 do worker exibe só status do worker, status do item fica na L2 e árvore tem 1 dot por filho', async () => {
  const snapshot = item170Snapshot()
  const orcaDev = snapshot.bots.find((bot) => bot.id === 'bot-orca-dev')!
  const workerA = orcaDev.activeWorkers.find((worker) => worker.dispatchId === 'ctx_h1')!
  workerA.state = 'succeeded'
  workerA.rawState = 'succeeded'
  snapshot.items = [
    {
      number: 169,
      title: 'Validar entrega do item 169',
      ownerBotId: 'bot-orca-dev',
      ownerBotName: 'Orca-Dev',
      currentStage: 'release',
      nextStepLabel: 'Aguardar revisão',
      status: 'waiting',
      progressPct: 100,
      linkedDispatches: ['ctx_h1'],
      createdAtMs: NOW - 10 * 60_000,
      updatedAtMs: NOW - 60_000
    }
  ]
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item176-worker-l1')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    clickDom(dom, { toggleHandoffDone: 'bot-orca-dev:chat-handoff-170' })
    const html = dom.root.innerHTML
    const card = sliceCard(html, 'bot-orca-dev')
    const thread = sliceThread(html, 'ctx_h1')
    const l1Start = thread.indexOf('class="thread-row thread-row-1"')
    const l2Start = thread.indexOf('class="thread-row thread-row-2"')
    const l3Start = thread.indexOf('class="thread-row thread-row-3"')
    assert.ok(l1Start >= 0 && l2Start > l1Start && l3Start > l2Start)
    const row1 = thread.slice(l1Start, l2Start)
    const row2 = thread.slice(l2Start, l3Start)
    assert.ok(row1.includes('thread-state'))
    assert.ok(row1.includes('Concluído'))
    const meta = /<div class="thread-row-meta thread-head-meta">([\s\S]*?)<\/div>/.exec(row1)
    assert.ok(meta)
    assert.ok(meta![1].includes('thread-state'))
    assert.equal(meta![1].includes('thread-review-status'), false)
    assert.equal(meta![1].includes('Aguardando'), false)
    assert.equal(row1.includes('thread-head-badges'), false)
    assert.equal(row2.includes('thread-review-status'), false)
    assert.equal(row2.includes('Aguardando'), false)
    assert.ok(thread.includes('class="thread st-done is-worker-linked"'))
    assert.equal((card.match(/data-dom-key="chat-dot:ctx_h1"/g) ?? []).length, 1)
    assert.equal((card.match(/data-dom-key="chat-dot:ctx_h2"/g) ?? []).length, 1)
    assert.equal((card.match(/class="bot-chat-dot"/g) ?? []).length, 2)
    const css = readPanelCss()
    assert.match(css, /\.bot-chat-children \.thread\.is-worker-linked::before\s*\{[^}]*display:\s*none;/s)
  } finally {
    dom.dispose()
  }
})

test('Item 179: Tarefas do chat-pai recente ficam dentro da barra-pai antes dos workers e sem duplicar abaixo', async () => {
  const snapshot = item170Snapshot()
  const orcaDev = snapshot.bots.find((bot) => bot.id === 'bot-orca-dev')!
  orcaDev.recentNonHomeChat!.tasks = item151Checklist([
    ['Abrir arquivo', 'done'],
    ['Implementar painel', 'in_progress'],
    ['Validar árvore', 'pending'],
    ['Rodar testes', 'pending'],
    ['Reportar entrega', 'pending']
  ])
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item176-tasks-aligned')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const card = sliceCard(dom.root.innerHTML, 'bot-orca-dev')
    assert.ok(card.includes('data-chat-children="recent:bot-orca-dev"'))
    const barPos = card.indexOf('bot-chat-parent-handoff')
    const detailsPos = card.indexOf('data-chat-parent-tasks="chat-handoff-170"')
    const childrenPos = card.indexOf('data-chat-children="recent:bot-orca-dev"')
    const childPos = card.indexOf('data-chat-child="ctx_h1"')
    assert.ok(barPos >= 0 && detailsPos > barPos, 'Tarefas deve ficar dentro da barra-pai')
    assert.ok(detailsPos < childrenPos, 'Tarefas deve vir antes de .bot-chat-children')
    assert.ok(childrenPos < childPos)
    assert.ok(card.includes('data-chat-parent-tasks-kind="handoff"'))
    assert.ok(card.includes('Implementar painel'))
    assert.ok(card.includes('1/5'))
    assert.equal(card.includes('task-checklist-slot bot-chat-tasks-aligned'), false)
    assert.equal((card.match(/data-chat-parent-tasks="/g) ?? []).length, 1)
  } finally {
    dom.dispose()
  }
})

test('Item 179: Tarefas do chat-pai sem worker e da sessão com filho ficam na barra-pai e não duplicam abaixo', async () => {
  const snapshot = item170Snapshot()
  const handoffOnly = snapshot.bots.find((bot) => bot.id === 'bot-handoff-only')!
  handoffOnly.recentNonHomeChat!.tasks = item151Checklist([['Tarefa única', 'pending']])
  const sessionSnapshot = item175HandoffSnapshot()
  const handoffBot = sessionSnapshot.bots.find((bot) => bot.id === 'bot-handoff-175')!
  const session = handoffBot.activeWorkers.find(
    (entry) => entry.kind === 'session' && entry.chatId === 'chat-handoff-175'
  )!
  session.tasks = item151Checklist([['Abrir check', 'done'], ['Validar etapa', 'in_progress']])
  handoffBot.activeWorkers.push({
    ...item145Worker('bot-handoff-175', 'Orca-Dev', 'ctx_child_175', 'opencode', 'Worker filho'),
    creatorSessionId: 'chat-handoff-175'
  })
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item176-tasks-alone')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const alone = sliceCard(dom.root.innerHTML, 'bot-handoff-only')
    assert.ok(alone.includes('data-chat-parent-tasks="chat-handoff-only"'))
    assert.ok(alone.includes('data-chat-parent-tasks-kind="handoff"'))
    assert.ok(alone.includes('Tarefa única'))
    assert.ok(alone.includes('0/1'))
    assert.equal(alone.includes('data-task-checklist-slot="bot-chat:chat-handoff-only"'), false)
    assert.equal(alone.includes('bot-chat-tasks-aligned'), false)
  } finally {
    dom.dispose()
  }
  const sessionDom = createDom(sessionSnapshot)
  try {
    await mountPanelFrameFresh('item176-tasks-session')
    for (let turn = 0; turn < 10 && !sessionDom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = sessionDom.root.innerHTML
    const card = sliceCard(html, 'bot-handoff-175')
    const barPos = card.indexOf('bot-chat-parent-handoff')
    const detailsPos = card.indexOf('data-chat-parent-tasks="chat-handoff-175"')
    const childrenPos = card.indexOf(`data-chat-children="${session.dispatchId}"`)
    const childIndex = card.indexOf('data-chat-child="ctx_child_175"')
    assert.ok(barPos >= 0 && detailsPos > barPos)
    assert.ok(detailsPos < childrenPos)
    assert.ok(childrenPos < childIndex)
    assert.ok(card.includes('Validar etapa'))
    assert.ok(card.includes('1/2'))
    assert.equal(
      card.includes('data-task-checklist-slot="worker:session:bot-handoff-175:chat-handoff-175"'),
      false
    )
    assert.equal(card.includes('bot-chat-tasks-aligned'), false)
    assert.equal(card.includes('thread-tasks-toggle'), false)
    const childThread = sliceThread(html, 'ctx_child_175')
    assert.ok(childThread.includes('is-worker-linked'))
  } finally {
    sessionDom.dispose()
  }
})

test('Item 177/179/180: chat-pai mantém Tarefas na barra → workers e patch preserva ordem sem bloco Detalhes/Retorno', async () => {
  const snapshot = item177OrderSnapshot()
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-handoff-175')!
  const session = bot.activeWorkers.find(
    (entry) => entry.kind === 'session' && entry.chatId === 'chat-handoff-175'
  )!
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item177-tree-order')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const assertOrder = (html: string): void => {
      const card = sliceCard(html, 'bot-handoff-175')
      const barPos = card.indexOf('bot-chat-parent-handoff')
      const detailsPos = card.indexOf('data-chat-parent-tasks="chat-handoff-175"')
      const childrenPos = card.indexOf(`data-chat-children="${session.dispatchId}"`)
      const childPos = card.indexOf('data-chat-child="ctx_child_177"')
      assert.ok(barPos >= 0, 'barra-pai presente')
      assert.ok(detailsPos > barPos, 'Tarefas do chat-pai dentro da barra-pai')
      assert.ok(childrenPos > detailsPos, '.bot-chat-children depois da barra-pai com Tarefas')
      assert.ok(childPos > childrenPos, 'worker filho dentro de .bot-chat-children')
      const between = card.slice(barPos, childrenPos)
      assert.ok(between.includes('bot-chat-parent-tasks'))
      assert.equal(between.includes('task-checklist-slot'), false)
      assert.equal(between.includes('thread-body'), false)
      assert.equal(between.includes('pedido-mail'), false)
      assert.equal(card.includes(`data-dom-key="thread-body:${session.dispatchId}"`), false)
      assert.equal(card.includes('thread-session-toggle'), false)
      assert.equal(card.includes('thread-session-details'), false)
      assert.equal(card.includes('thread-session-extra'), false)
      assert.equal(card.includes('pedido-mail'), false)
      assert.equal(card.includes('pedido-text'), false)
      assert.equal(card.includes('task-checklist-slot bot-chat-tasks-aligned'), false)
      assert.equal((card.match(new RegExp(`data-chat-children="${session.dispatchId}"`, 'g')) ?? []).length, 1)
    }
    assertOrder(dom.root.innerHTML)

    const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    next.revision = 177
    next.generatedAtMs = NOW + 5_000
    const nextBot = next.bots.find((entry) => entry.id === 'bot-handoff-175')!
    const nextSession = nextBot.activeWorkers.find(
      (entry) => entry.kind === 'session' && entry.chatId === 'chat-handoff-175'
    )!
    nextSession.title = 'Team lead: Revisar entrega do item 177'
    nextSession.fullTitle = 'Team lead: Revisar entrega do item 177'
    dom.emitSnapshot(next)
    const patched = dom.root.innerHTML
    assertOrder(patched)
    assert.ok(patched.includes('Worker filho 177'))
  } finally {
    dom.dispose()
  }
})

test('Item 177: worker com worker_done no Retorno não fica ativo, mostra Concluído na L1 e item Aguardando só na L2', async () => {
  const snapshot = item177WorkerReturnSnapshot()
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item177-worker-done')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    clickDom(dom, { toggleHandoffDone: 'bot-handoff-175:chat-handoff-175' })
    const html = dom.root.innerHTML
    const card = sliceCard(html, 'bot-handoff-175')
    assert.ok(card.includes('⚡ 1 worker ativo'))
    assert.equal(card.includes('⚡ 2 workers ativos'), false)

    const doneThread = sliceThread(html, 'ctx_done_177')
    const doneRow1 = doneThread.slice(
      doneThread.indexOf('class="thread-row thread-row-1"'),
      doneThread.indexOf('class="thread-row thread-row-2"')
    )
    const doneRow2 = doneThread.slice(
      doneThread.indexOf('class="thread-row thread-row-2"'),
      doneThread.indexOf('class="thread-row thread-row-3"')
    )
    assert.ok(doneRow1.includes('thread-state'))
    assert.ok(doneRow1.includes('Concluído'))
    const doneStatePill = /<span class="pill thread-state[^>]*>([\s\S]*?)<\/span>/.exec(doneRow1)?.[1] ?? ''
    assert.ok(doneStatePill.includes('Concluído'))
    assert.equal(doneStatePill.includes('Aguardando'), false)
    assert.equal(doneStatePill.includes('⏳'), false)
    assert.equal(doneStatePill.includes('rodando'), false)
    assert.equal(doneStatePill.includes('Executando'), false)
    assert.equal(doneStatePill.includes('data-relative-kind="elapsed"'), false)
    const doneMeta = /<div class="thread-row-meta thread-head-meta">([\s\S]*?)<\/div>/.exec(doneRow1)?.[1] ?? ''
    assert.ok(doneMeta.includes('thread-state'))
    assert.equal(doneMeta.includes('thread-review-status'), false)
    assert.ok(doneThread.includes('class="thread st-done is-worker-linked"'))
    assert.equal(doneRow2.includes('thread-review-status'), false)
    assert.equal(doneRow2.includes('⏳ Aguardando'), false)
    assert.equal(doneThread.includes('tool-pill'), false)
    assert.equal(doneThread.includes('thread-head-tool'), false)
    assert.equal(doneThread.includes('Lendo'), false)
    assert.equal(doneThread.includes('SKILL.md'), false)

    const runThread = sliceThread(html, 'ctx_run_177')
    const runRow1 = runThread.slice(
      runThread.indexOf('class="thread-row thread-row-1"'),
      runThread.indexOf('class="thread-row thread-row-2"')
    )
    assert.ok(runRow1.includes('● rodando'))
    assert.ok(runRow1.includes('data-relative-kind="elapsed"'))
    assert.equal(runRow1.includes('Concluído'), false)
    assert.ok(runThread.includes('st-worker-active'))
  } finally {
    dom.dispose()
  }
})

test('Item 180: Retorno worker_done no chat de Handoff não renderiza botão Retorno/Detalhes nem bloco Pedido/Retorno', async () => {
  const { dom, html } = await mountItem177Retorno('item177-retorno-distinct', {
    sessionTitle: 'Team lead: Revisar entrega do item 175',
    prompt:
      '──── From: STRUCTWORKER_BBBBBBBB-BBBB-4BBB-8BBB-BBBBBBBBBBBB (structworker_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb) (worker_done) ──── Subject: Item 176 Estágio 3 concluído — PR #72 aberto\nEstágio 3 concluído: atualizei fixtures (sem pill Handoff legada, e mantive o restante curto)'
  })
  try {
    const card = html()
    assert.ok(card.includes('bot-chat-parent-handoff'))
    assert.ok(card.includes('Revisar entrega do item 175'))
    assert.equal(card.includes('>Retorno</span>'), false)
    assert.equal(card.includes('>worker_done</span>'), false)
    assert.equal(card.includes('thread-session-toggle'), false)
    assert.equal(card.includes('thread-session-toggle-label'), false)
    assert.equal(card.includes('thread-session-details'), false)
    assert.equal(card.includes('thread-session-extra'), false)
    assert.equal(card.includes('class="thread-body"'), false)
    assert.equal(card.includes('pedido-mail'), false)
    assert.equal(card.includes('pedido-text'), false)
    assert.equal(card.includes('PR #72 aberto'), false)
    assert.equal(card.includes('atualizei fixtures'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 180: Retorno longo no chat de Handoff também não renderiza bloco expansível', async () => {
  const longBody = `Estágio 3 concluído: ${'a'.repeat(118)}, resto final longo`
  const truncated = await mountItem177Retorno('item177-retorno-truncate', {
    sessionTitle: 'Team lead: Revisar entrega do item 175',
    prompt:
      `──── From: STRUCTWORKER_CCCCCCCC-CCCC-4CCC-8CCC-CCCCCCCCCCCC (structworker_cccccccc-cccc-4ccc-8ccc-cccccccccccc) (worker_done) ──── Subject: Item 176 Estágio 3 concluído — PR #72 aberto\n${longBody}`
  })
  try {
    const card = truncated.html()
    assert.ok(card.includes('bot-chat-parent-handoff'))
    assert.equal(card.includes('pedido-mail'), false)
    assert.equal(card.includes('pedido-text'), false)
    assert.equal(card.includes('thread-body'), false)
    assert.equal(card.includes('thread-session-toggle'), false)
    assert.equal(card.includes('▸ Retorno'), false)
  } finally {
    truncated.dom.dispose()
  }
})
