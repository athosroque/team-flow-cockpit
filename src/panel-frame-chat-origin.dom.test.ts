import { assert, test } from 'orca/testing'
import { resolve } from 'node:path'
import { deterministicMascotFor } from './data/bot-registry'
import { translateUiTextToEnglish } from './data/i18n'
import type { RecentNonHomeChat, TelemetrySnapshot, WorkerExecution } from './types'
import { NOW, brt, MockElement, tokens, rounds, makeBot, sliceCard, createDom, clickDom, mountPanelFrameFresh, item145HomeRef, item145Worker, parsedSlot, sliceThread } from './panel-frame-dom-test-helpers'

function item158RecentChat(
  overrides: Partial<RecentNonHomeChat> & Pick<RecentNonHomeChat, 'sessionId' | 'chatId' | 'title'>
): RecentNonHomeChat {
  return {
    hostId: 'local',
    contextTokens: 20_000,
    contextLimit: 200_000,
    contextPct: 10,
    roundsCount: 2,
    activityAtMs: NOW - 60_000,
    lastActivityAtMs: NOW - 60_000,
    activityAt: brt(NOW - 60_000),
    isActive: false,
    status: 'recent',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    ...overrides
  }
}

function item158Snapshot(language: 'pt-BR' | 'en' = 'pt-BR'): TelemetrySnapshot {
  const home = item145HomeRef('chat-home-158', NOW - 30_000)
  const senderData = makeBot({
    id: 'bot-dev',
    name: 'Dev',
    avatar: { kind: 'data', src: 'data:image/png;base64,QUJD' },
    accentHex: '#0f766e'
  })
  const senderMascot = makeBot({
    id: 'bot-lia',
    name: 'Lia QA',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0284c7'
  })
  const staticWorker: WorkerExecution = {
    ...item145Worker('bot-owner', 'Orca-Dev', 'ctx_w_158', 'opencode', 'Executar subcard estático'),
    itemNumber: 158,
    workspaceId: 'ws-w-158',
    workspaceLabel: 'ws-w-158',
    worktreeBranch: 'feat/item158',
    agentIconSrc: 'assets/agent-icons/opencode.png'
  }
  const runningSession: WorkerExecution = {
    ...item145Worker('bot-owner', 'Orca-Dev', 'session:bot-owner:chat-run', 'opencode', 'Dev: Revisar PR em execução'),
    kind: 'session',
    chatId: 'chat-run',
    state: 'working',
    rawState: 'working',
    startedAtMs: NOW - 120_000,
    stateStartedAtMs: NOW - 120_000
  }
  const owner = makeBot({
    id: 'bot-owner',
    name: 'Orca-Dev',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: home,
    latestChat: home,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatTokens: tokens({ input: 3_000, output: 600, cacheRead: 8_000 }),
    chatRounds: rounds([20_000, 30_000], NOW - 30_000),
    modelContextLimit: 200_000,
    activeWorkers: [staticWorker, runningSession],
    recentNonHomeChat: item158RecentChat({
      sessionId: 'chat-sender',
      chatId: 'chat-sender',
      title: 'Dev: Ajustar layout do painel'
    }),
    lastActivityAtMs: NOW - 30_000,
    lastActivityAt: brt(NOW - 30_000)
  })
  const noId = makeBot({
    id: 'bot-noid',
    name: 'Bot Sem Id',
    liveState: 'working',
    recentNonHomeChat: item158RecentChat({
      sessionId: '',
      chatId: '',
      title: 'Dev: Sem identificador'
    })
  })
  return {
    generatedAtMs: NOW,
    revision: 158,
    language,
    bots: [owner, senderData, senderMascot, noId],
    sessionBots: {},
    items: [
      {
        number: 158,
        title: 'Item 158 subcard estático e avatar de origem',
        ownerBotId: 'bot-owner',
        ownerBotName: 'Orca-Dev',
        currentStage: 'autor',
        nextStepLabel: 'Validar item 158',
        status: 'in-progress',
        progressPct: 50,
        linkedDispatches: ['ctx_w_158'],
        createdAtMs: NOW,
        updatedAtMs: NOW,
        repoName: 'team-flow-cockpit'
      }
    ],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 1,
      waiting: 0,
      activeWorkersLocal: 1,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function item158RowHtml(slotHtml: string): string {
  const match = /<div class="bot-secondary-chat-row[^"]*"[^>]*>[\s\S]*?bot-secondary-chat-time[\s\S]*?<\/span><\/div>/.exec(slotHtml)
  assert.ok(match, 'linha do chat de origem deveria existir')
  return match![0]
}

function item158OpenTarget(chatId: string): MockElement {
  return new MockElement({
    dataset: {
      openBot: 'bot-owner',
      botName: 'Orca-Dev',
      botFolder: 'bot-owner',
      chatId,
      hostId: 'local',
      openRecentChat: chatId
    }
  })
}

test('Item 158: ícone OpenCode e Worker #N estáticos preservando título, Item #158 e copiar', async () => {
  const dom = createDom(item158Snapshot())
  try {
    await mountPanelFrameFresh('item158-static')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    const worker = sliceThread(html, 'ctx_w_158')
    assert.equal(worker.includes('worker-icon-btn'), false)
    assert.equal(worker.includes('<button type="button" class="thread-worker-name"'), false)
    assert.equal(worker.includes('data-open-workspace', worker.indexOf('thread-worker-name')), false)
    assert.ok(worker.includes('<span class="thread-worker-name bot-worker-sub-tag" title="Worker #1">⚡ WORKER #1</span>'))
    assert.equal(worker.includes('⚙ Worker #1'), false)
    const iconTag = /<img class="worker-icon"[^>]*>/.exec(worker)?.[0] ?? ''
    assert.ok(iconTag.includes('src="../assets/agent-icons/opencode.png"'))
    assert.ok(iconTag.includes('title="OpenCode Go · deepseek-v4.1-flash"'))
    assert.equal(iconTag.includes('data-open-workspace'), false)
    assert.equal(iconTag.includes('<button'), false)
    assert.ok(worker.includes('class="thread-title thread-title-link" data-open-workspace="ws-w-158"'))
    assert.ok(worker.includes('class="mini-btn thread-item-link" data-open-item="'))
    assert.ok(worker.includes('Item #158</button>'))
    assert.ok(worker.includes('class="thread-copy-id" data-copy-dispatch-id="ctx_w_158"'))
    const session = sliceThread(html, 'session:bot-owner:chat-run')
    assert.equal(session.includes('worker-icon-btn'), false)
    assert.equal(session.includes('thread-chat-open'), false)
    assert.equal(session.includes('Abrir chat ↗</button>'), false)
    assert.ok(session.includes('<div class="bot-secondary-chat-main bot-secondary-chat-main-split">'))
    assert.ok(session.includes('class="bot-secondary-chat-origin bot-secondary-chat-origin-static"'))
    assert.ok(session.includes('class="avatar chat-origin-avatar"'))
    assert.ok(session.includes('data-chat-origin-bot="bot-dev"'))
    assert.ok(session.includes('src="data:image/png;base64,QUJD"'))
    const sessionTitle = /<button type="button" class="bot-secondary-chat-link thread-title-link thread-chat-title"[^>]*>([\s\S]*?)<\/button>/.exec(session)
    assert.ok(sessionTitle)
    assert.ok(sessionTitle![1].includes('Revisar PR em execução'))
    assert.equal(sessionTitle![1].includes('chat-origin-avatar'), false)
    assert.equal(sessionTitle![1].includes('Dev:'), false)
    assert.equal(sessionTitle![1].includes('💬'), false)
    assert.ok(session.includes('title="Abrir chat do bot"'))
    assert.ok(session.includes('aria-label="Abrir chat do bot"'))
    assert.equal(session.includes('Passado por Dev ·'), false)
    assert.ok(session.includes('data-chat-id="chat-run"'))
  } finally {
    dom.dispose()
  }
})

test('Item 158: chat de origem resolve avatar, limpa prefixo, linha inteira clicável e sem Abrir chat', async () => {
  const dom = createDom(item158Snapshot())
  try {
    await mountPanelFrameFresh('item158-origin')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    const slot = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML
    const row = item158RowHtml(slot)
    assert.ok(row.includes('<div class="bot-secondary-chat-main bot-secondary-chat-main-split">'))
    assert.ok(row.includes('class="bot-secondary-chat-origin bot-secondary-chat-origin-static"'))
    assert.ok(row.includes('<button type="button" class="bot-secondary-chat-link"'))
    assert.ok(row.includes('data-open-bot="bot-owner"'))
    assert.ok(row.includes('data-bot-name="Orca-Dev"'))
    assert.ok(row.includes('data-bot-folder="bot-owner"'))
    assert.ok(row.includes('data-chat-id="chat-sender"'))
    assert.ok(row.includes('data-host-id="local"'))
    assert.ok(row.includes('data-open-recent-chat="chat-sender"'))
    assert.ok(row.includes('class="avatar chat-origin-avatar" style="background:#0f766e" title="Passado por Dev"'))
    assert.ok(row.includes('data-chat-origin-bot="bot-dev"'))
    assert.ok(row.includes('src="data:image/png;base64,QUJD"'))
    assert.ok(row.includes('title="Ajustar layout do painel">Ajustar layout do painel</span>'))
    assert.equal(row.includes('>Dev:'), false)
    assert.equal(row.includes('💬'), false)
    assert.ok(row.includes('title="Abrir chat do bot"'))
    assert.ok(row.includes('aria-label="Abrir chat do bot"'))
    const buttonInner = /<button[^>]*class="bot-secondary-chat-link"[^>]*>([\s\S]*?)<\/button>/.exec(row)
    assert.ok(buttonInner)
    assert.equal(buttonInner![1].includes('chat-origin-avatar'), false)
    assert.ok(buttonInner![1].includes('class="bot-secondary-chat-title"'))
    assert.ok(buttonInner![1].includes('class="bot-secondary-chat-arrow"'))
    assert.ok(buttonInner![1].includes('class="bot-secondary-chat-meta" title="ctx 10% · 2r">ctx 10% · 2r</span>'))
    const afterButton = row.slice(row.indexOf('</button>') + '</button>'.length)
    assert.ok(afterButton.includes('bot-secondary-chat-state'))
    assert.ok(afterButton.includes('· há 1m'))
    assert.equal(afterButton.includes('○ '), false)
    assert.equal(afterButton.includes('Abrir chat'), false)
    assert.equal(row.includes('Abrir chat ↗'), false)
    assert.equal(row.includes('bot-secondary-chat-open'), false)
    assert.equal(sliceCard(html, 'bot-owner').includes('bot-secondary-chat-open'), false)

    // Sem originSessionId o avatar/pílula fica estático (não dispara clique indevido).
    dom.requests.length = 0
    const staticAvatar = new MockElement({ className: 'avatar chat-origin-avatar' })
    staticAvatar.parentElement = new MockElement({
      className: 'bot-secondary-chat-origin bot-secondary-chat-origin-static'
    })
    dom.root.dispatch('click', { target: staticAvatar })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    assert.equal(dom.requests.some((request) => request.name === 'action:open-bot'), false)

    const clickCases = [
      new MockElement({ className: 'bot-secondary-chat-title' }),
      new MockElement({ className: 'bot-secondary-chat-meta' })
    ]
    for (const child of clickCases) {
      const button = item158OpenTarget('chat-sender')
      child.parentElement = button
      dom.requests.length = 0
      dom.root.dispatch('click', { target: child })
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
      const openRequest = dom.requests.find((request) => request.name === 'action:open-bot')
      assert.ok(openRequest, `clique em ${child.className} deveria abrir o chat`)
      assert.deepEqual(openRequest!.input, {
        botId: 'bot-owner',
        botName: 'Orca-Dev',
        folder: 'bot-owner',
        chatId: 'chat-sender',
        hostId: 'local'
      })
    }

    // Item 160: chat inativo sem id recolhe em `▸ Recente:`; expandir restaura a linha estática escapada.
    const noIdCollapsed = sliceCard(html, 'bot-noid')
    assert.ok(noIdCollapsed.includes('▸ Recente: Sem identificador · Há 1m'))
    assert.equal(noIdCollapsed.includes('bot-secondary-chat-row'), false)
    clickDom(dom, { botRecentCollapseToggle: 'bot-noid' })
    const noIdCard = sliceCard(dom.root.innerHTML, 'bot-noid')
    const noIdRow = item158RowHtml(noIdCard)
    assert.ok(noIdRow.includes('bot-secondary-chat-row-static'))
    assert.equal(noIdRow.includes('<button'), false)
    assert.equal(noIdRow.includes('data-open-bot'), false)
    assert.equal(noIdRow.includes('bot-secondary-chat-arrow'), false)
    assert.ok(noIdRow.includes('class="avatar chat-origin-avatar"'))
    assert.ok(noIdRow.includes('data-chat-origin-bot="bot-dev"'))
    assert.ok(noIdRow.includes('Sem identificador'))
    assert.equal(noIdRow.includes('>Dev:'), false)
    assert.ok(noIdRow.includes('ctx 10% · 2r'))
  } finally {
    dom.dispose()
  }
})

test('Item 158: edge cases negativos, fallback discreto e patchTelemetryDom in-place preservando clique/avatar/gráfico', async () => {
  const initial = item158Snapshot()
  const dom = createDom(initial)
  try {
    await mountPanelFrameFresh('item158-patch')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    // Item 160: Home ociosa com worker/chat ativo nasce recolhida; expandir restaura gráfico/anel.
    assert.ok(dom.root.innerHTML.includes('▸ Home (ociosa)'))
    clickDom(dom, { botHomeCollapseToggle: 'bot-owner' })
    clickDom(dom, { botChartToggle: 'bot-owner' })
    const htmlInitial = dom.root.innerHTML
    const chartBefore = parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-owner').innerHTML
    assert.ok(chartBefore.includes('bot-chart-area'))
    assert.ok(htmlInitial.includes('data-bot-chart-toggle="bot-owner" aria-expanded="true"'))

    const updateChat = (title: string, chatId: string, mutate?: (snap: TelemetrySnapshot) => void): string => {
      const next = JSON.parse(JSON.stringify(initial)) as TelemetrySnapshot
      next.generatedAtMs = NOW + 1_000
      next.bots[0].recentNonHomeChat = item158RecentChat({ sessionId: chatId, chatId, title })
      mutate?.(next)
      dom.emitSnapshot(next)
      return parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML
    }

    const updatedAvatar = updateChat('Dev: Ajustar layout do painel', 'chat-sender', (snap) => {
      snap.bots.find((bot) => bot.id === 'bot-dev')!.avatar = {
        kind: 'data',
        src: 'data:image/png;base64,REVG'
      }
    })
    assert.ok(updatedAvatar.includes('src="data:image/png;base64,REVG"'))
    assert.ok(updatedAvatar.includes('Ajustar layout do painel'))
    assert.ok(updatedAvatar.includes('title="Abrir chat do bot"'))
    assert.ok(updatedAvatar.includes('class="avatar chat-origin-avatar" style="background:#0f766e" title="Passado por Dev"'))
    assert.equal(updatedAvatar.includes('Abrir chat ↗'), false)
    assert.equal(dom.root.innerHTML, htmlInitial)
    assert.ok(dom.root.innerHTML.includes('data-bot-chart-toggle="bot-owner" aria-expanded="true"'))

    const ci = updateChat('CI: falha no build', 'chat-ci')
    assert.ok(ci.includes('chat-origin-avatar-fallback'))
    assert.ok(ci.includes('>CI: falha no build</span>'))
    assert.equal(ci.includes('Passado por'), false)
    assert.equal(ci.includes('data-chat-origin-bot'), false)
    assert.equal(ci.includes('Abrir chat ↗'), false)
    assert.ok(ci.includes('data-chat-id="chat-ci"'))

    const devops = updateChat('DevOps: deploy', 'chat-devops')
    assert.ok(devops.includes('chat-origin-avatar-fallback'))
    assert.ok(devops.includes('>DevOps: deploy</span>'))
    assert.equal(devops.includes('Passado por'), false)
    assert.equal(devops.includes('data-chat-origin-bot'), false)

    const emptySubject = updateChat('Dev:', 'chat-empty-subject')
    assert.ok(emptySubject.includes('data-chat-origin-bot="bot-dev"'))
    assert.ok(emptySubject.includes('title="Chat sem título">Chat sem título</span>'))
    assert.equal(emptySubject.includes('>Dev:</span>'), false)
    assert.ok(emptySubject.includes('Passado por Dev'))
    assert.ok(emptySubject.includes('data-chat-id="chat-empty-subject"'))
    assert.equal(emptySubject.includes('Abrir chat ↗'), false)

    const mascot = updateChat('Lia QA: Assunto com mascote', 'chat-mascot')
    const mascotAsset = `../assets/bot-mascots/${deterministicMascotFor('bot-lia')}.svg`
    assert.ok(mascot.includes('data-chat-origin-bot="bot-lia"'))
    assert.ok(mascot.includes(`src="${mascotAsset}"`))
    assert.ok(mascot.includes('title="Assunto com mascote">Assunto com mascote</span>'))
    assert.equal(mascot.includes('Lia QA:'), false)
    assert.ok(mascot.includes('title="Passado por Lia QA"'))
    assert.ok(mascot.includes('title="Abrir chat do bot"'))
    assert.equal(mascot.includes('Abrir chat ↗'), false)
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-owner').innerHTML,
      chartBefore
    )
    assert.ok(dom.root.innerHTML.includes('data-bot-chart-toggle="bot-owner" aria-expanded="true"'))

    dom.requests.length = 0
    const button = item158OpenTarget('chat-mascot')
    const pill = new MockElement({ className: 'bot-secondary-chat-meta' })
    pill.parentElement = button
    dom.root.dispatch('click', { target: pill })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const openRequest = dom.requests.find((request) => request.name === 'action:open-bot')
    assert.ok(openRequest)
    assert.deepEqual(openRequest!.input, {
      botId: 'bot-owner',
      botName: 'Orca-Dev',
      folder: 'bot-owner',
      chatId: 'chat-mascot',
      hostId: 'local'
    })
  } finally {
    dom.dispose()
  }
})

test('Item 158: i18n EN traduz tooltip do remetente e mantém fallback sem remetente', async () => {
  assert.equal(
    translateUiTextToEnglish(
      'Passado por Dev · Abrir chat de Orca-Dev: Ajustar layout · 10% · 2r · última atividade 23/12/2026 14:59 BRT · modelo OpenCode Go · sessão chat-sender'
    ),
    'Sent by Dev · Open chat of Orca-Dev: Ajustar layout · 10% · 2r · last activity 23/12/2026 14:59 BRT · model OpenCode Go · session chat-sender'
  )
  assert.equal(translateUiTextToEnglish('Passado por Lia QA'), 'Sent by Lia QA')

  const dom = createDom(item158Snapshot('en'))
  try {
    await mountPanelFrameFresh('item158-en')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const slot = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML
    const row = item158RowHtml(slot)
    assert.ok(row.includes('title="Open bot chat"'))
    assert.ok(row.includes('aria-label="Open bot chat"'))
    assert.ok(row.includes('title="Sent by Dev"'))
    assert.equal(row.includes('Passado por'), false)
    assert.ok(row.includes('title="Ajustar layout do painel">Ajustar layout do painel</span>'))
    assert.equal(row.includes('>Dev:'), false)
    assert.equal(translateUiTextToEnglish('Abrir chat de origem: Dev'), 'Open origin chat: Dev')
    assert.equal(translateUiTextToEnglish('Abrir chat do bot'), 'Open bot chat')
  } finally {
    dom.dispose()
  }
})
