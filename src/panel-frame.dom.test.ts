import { assert, test } from 'orca/testing'
import type { BotNode, TelemetrySnapshot } from './types'
import { NOW, FOCUS_KEY, SOUL_FULL_ROLE, SOUL_CLI_TRUNCATED_ROLE, brt, attributeMapOf, MockElement, tokens, rounds, makeBot, stage2Snapshot, sliceCard, createDom } from './panel-frame-dom-test-helpers'

function item141EdgeSnapshot(): TelemetrySnapshot {
  const recentRef = {
    sessionId: 'chat-edge',
    title: 'Home',
    isHome: true,
    lastActivityAt: brt(NOW - 60_000),
    lastActivityAtMs: NOW - 60_000,
    hasLocalTelemetry: true
  }
  const bots: BotNode[] = [
    makeBot({
      id: 'bot-edge-active',
      name: 'Bot Edge Ativo',
      liveState: 'working',
      telemetryChat: recentRef,
      latestChat: recentRef,
      hasLocalTelemetry: true,
      chatTokens: tokens({ input: 1_000, output: 300, cacheRead: 9_000 }),
      chatRounds: { ...rounds([20_000, 22_000], NOW - 30_000), missCount: 2 },
      modelContextLimit: 200_000,
      lastActivityAtMs: NOW - 30_000,
      lastActivityAt: brt(NOW - 30_000)
    }),
    makeBot({
      id: 'bot-edge-one-round',
      name: 'Bot Edge 1 Rodada',
      telemetryChat: recentRef,
      latestChat: recentRef,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatTokens: tokens({ input: 1_000, output: 100, cacheRead: 5_000 }),
      chatRounds: rounds([12_000], NOW - 60_000),
      modelContextLimit: 200_000,
      lastActivityAtMs: NOW - 60_000,
      lastActivityAt: brt(NOW - 60_000)
    }),
    makeBot({
      id: 'bot-edge-no-tokens',
      name: 'Bot Edge Sem Tokens',
      telemetryChat: recentRef,
      latestChat: recentRef,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: rounds([14_000, 16_000], NOW - 60_000),
      modelContextLimit: 200_000,
      lastActivityAtMs: NOW - 60_000,
      lastActivityAt: brt(NOW - 60_000)
    }),
    makeBot({
      id: 'bot-edge-tokens-only',
      name: 'Bot Edge Só Tokens',
      telemetryChat: recentRef,
      latestChat: recentRef,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatTokens: tokens({ input: 500, output: 50, cacheRead: 0 }),
      lastActivityAtMs: NOW - 60_000,
      lastActivityAt: brt(NOW - 60_000)
    })
  ]
  return {
    generatedAtMs: NOW,
    revision: 2,
    bots,
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 1,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: [],
    systemMetrics: {
      atMs: NOW,
      worker: { rssBytes: 1024, cpuPercent: 0 },
      host: {
        totalMemBytes: 2048,
        freeMemBytes: 1024,
        usedMemBytes: 1024,
        memoryUsagePercent: 50,
        cpuPercent: 0,
        cpuCount: 2
      }
    }
  }
}

function assertItem141EdgeCases(dom: ReturnType<typeof createDom>): void {
  const click = (dataset: Record<string, string>): void => {
    dom.root.dispatch('click', { target: new MockElement({ dataset }) })
  }
  let html = dom.root.innerHTML
  assert.ok(sliceCard(html, 'bot-edge-active').includes('▸ Home (ociosa) · 11% · 22,0k / 200k · 2 rodadas'))
  assert.equal(sliceCard(html, 'bot-edge-active').includes('bot-ctx-ring'), false)
  assert.ok(sliceCard(html, 'bot-edge-one-round').includes('▸ Home (ociosa) · 6,0% · 12,0k / 200k · 1 rodada'))

  click({ botHomeCollapseToggle: 'bot-edge-active' })
  click({ botChartToggle: 'bot-edge-active' })
  html = dom.root.innerHTML
  const activeCard = sliceCard(html, 'bot-edge-active')
  assert.ok(activeCard.includes('bot-ctx-ring'))
  assert.ok(activeCard.includes('ctx-tone-green'))
  assert.ok(activeCard.includes('data-ctx-tier="green"'))
  assert.ok(activeCard.includes('ctx 22,0k / 200k'))
  assert.ok(activeCard.includes('bot-chart-telemetry'))
  assert.ok(activeCard.includes('cache-hit-pill is-ok'))
  assert.ok(activeCard.includes('bot-tokens'))
  assert.ok(activeCard.includes('↑ 1,0k'))
  assert.ok(activeCard.includes('↻ 9,0k'))
  assert.ok(activeCard.includes('↓ 300'))
  assert.ok(activeCard.indexOf('cache-hit-pill') < activeCard.indexOf('bot-chart-area'))
  assert.ok(activeCard.indexOf('bot-tokens') < activeCard.indexOf('bot-chart-area'))
  assert.ok(activeCard.includes('miss-alert'))

  click({ botHomeCollapseToggle: 'bot-edge-one-round' })
  html = dom.root.innerHTML
  const oneRound = sliceCard(html, 'bot-edge-one-round')
  assert.ok(oneRound.includes('bot-ctx-ring'))
  assert.ok(oneRound.includes('ctx 12,0k / 200k'))
  assert.equal(oneRound.includes('cache-hit-pill'), false)
  assert.equal(oneRound.includes('bot-tokens'), false)
  assert.equal(oneRound.includes('bot-chart-telemetry'), false)
  click({ botChartToggle: 'bot-edge-one-round' })
  html = dom.root.innerHTML
  const oneRoundOpen = sliceCard(html, 'bot-edge-one-round')
  assert.ok(oneRoundOpen.includes('bot-chart-area'))
  assert.ok(oneRoundOpen.includes('bot-chart-telemetry'))
  assert.equal(oneRoundOpen.includes('cache-hit-pill'), false)
  assert.ok(oneRoundOpen.includes('bot-tokens'))
  assert.ok(oneRoundOpen.includes('↑ 1,0k'))
  assert.ok(oneRoundOpen.includes('Tokens acumulados da sessão Home atual · 1 rodada'))
  const oneRoundTelemetry = oneRoundOpen.slice(
    oneRoundOpen.indexOf('bot-chart-telemetry'),
    oneRoundOpen.indexOf('bot-chart-area')
  )
  assert.equal(oneRoundTelemetry.includes('cache-hit-pill'), false)
  assert.ok(oneRoundTelemetry.includes('<span class="bot-tokens"'))

  click({ botHomeCollapseToggle: 'bot-edge-no-tokens' })
  html = dom.root.innerHTML
  const noTokens = sliceCard(html, 'bot-edge-no-tokens')
  assert.ok(noTokens.includes('bot-ctx-ring'))
  assert.ok(noTokens.includes('ctx 16,0k / 200k'))
  assert.equal(noTokens.includes('cache-hit-pill'), false)
  assert.equal(noTokens.includes('bot-tokens'), false)
  assert.equal(noTokens.includes('bot-chart-telemetry'), false)
  click({ botChartToggle: 'bot-edge-no-tokens' })
  html = dom.root.innerHTML
  const noTokensOpen = sliceCard(html, 'bot-edge-no-tokens')
  assert.ok(noTokensOpen.includes('bot-chart-area'))
  assert.equal(noTokensOpen.includes('bot-chart-telemetry'), false)
  assert.equal(noTokensOpen.includes('cache-hit-pill'), false)
  assert.equal(noTokensOpen.includes('bot-tokens'), false)

  click({ botHomeCollapseToggle: 'bot-edge-tokens-only' })
  html = dom.root.innerHTML
  const tokensOnly = sliceCard(html, 'bot-edge-tokens-only')
  assert.equal(tokensOnly.includes('bot-tokens'), false)
  assert.equal(tokensOnly.includes('cache-hit-pill'), false)
  assert.equal(tokensOnly.includes('bot-chart-block'), false)
  assert.ok(tokensOnly.includes('ctx-tone-neutral'))
  assert.ok(tokensOnly.includes('is-neutral'))
  assert.ok(tokensOnly.includes('is-empty'))
  assert.ok(tokensOnly.includes('data-ctx-has-data="0"'))
  assert.ok(tokensOnly.includes('ctx —'))

  for (const modeClick of [{ botOrderMode: 'activity' }, { botOrderMode: 'manual' }]) {
    click(modeClick)
    html = dom.root.innerHTML
    const modeActive = sliceCard(html, 'bot-edge-active')
    assert.ok(modeActive.includes('cache-hit-pill is-ok'))
    assert.ok(modeActive.includes('bot-tokens'))
    assert.ok(modeActive.indexOf('cache-hit-pill') < modeActive.indexOf('bot-chart-area'))
    const modeNoTokens = sliceCard(html, 'bot-edge-no-tokens')
    assert.ok(modeNoTokens.includes('bot-ctx-ring'))
    assert.equal(modeNoTokens.includes('cache-hit-pill'), false)
    assert.equal(modeNoTokens.includes('bot-tokens'), false)
  }
  click({ toggleFocusMode: '1' })
  html = dom.root.innerHTML
  const focusActive = sliceCard(html, 'bot-edge-active')
  assert.ok(focusActive.includes('cache-hit-pill is-ok'))
  assert.ok(focusActive.includes('bot-tokens'))
  assert.equal(html.includes('data-bot-card="bot-edge-no-tokens"'), false)
  assert.ok(html.includes('data-focus-rest-drawer="1"'))
  click({ toggleFocusMode: '1' })
}

test('Estágio 2: cards de bot com chat mais recente, gráfico recolhido, Mapa Vivo, SSH/Foco e estado único', async () => {
  const snapshot = stage2Snapshot()
  const dom = createDom(snapshot)
  const click = (dataset: Record<string, string>): void => {
    const target = new MockElement({ dataset })
    if (dataset.botChartToggle) {
      const id = dataset.botChartToggle
      const expanded = new RegExp(
        `data-bot-chart-toggle="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*aria-expanded="true"`
      ).test(dom.root.innerHTML)
      target.setAttribute('aria-expanded', expanded ? 'true' : 'false')
    }
    dom.root.dispatch('click', { target })
  }
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    assert.ok(html.includes('cockpit'))

    // 1) Home limpa (pós-/clear e virgem) + --chat new separado (OpenCode e Antigravity):
    // anel 0% + ctx 0 sem texto Home limpa, ícone verde ou tooltip pós-/clear; secundário discreto com título real e contexto/rodadas, sem fallback.
    assert.ok(sliceCard(html, 'bot-chat-new').includes('▸ Home (ociosa) · 0% · 0 / 200k'))
    assert.equal(sliceCard(html, 'bot-chat-new').includes('bot-ctx-ring'), false)
    click({ botHomeCollapseToggle: 'bot-chat-new' })
    html = dom.root.innerHTML
    const chatNewCard = sliceCard(html, 'bot-chat-new')
    assert.ok(chatNewCard.includes('bot-ctx-ring'))
    assert.ok(chatNewCard.includes('data-ctx-ring="bot-chat-new"'))
    assert.ok(chatNewCard.includes('ctx-tone-green'))
    assert.ok(chatNewCard.includes('data-ctx-clean="1"'))
    assert.ok(chatNewCard.includes('>0%</span>'))
    assert.ok(chatNewCard.includes('ctx 0 / 200k'))
    assert.equal(chatNewCard.includes('Home limpa'), false)
    assert.equal(chatNewCard.includes('Clean Home'), false)
    assert.equal(chatNewCard.includes('bot-chart-clean-state'), false)
    assert.equal(chatNewCard.includes('bot-clean-home'), false)
    assert.equal(chatNewCard.includes('bot-chart-scope'), false)
    assert.ok(chatNewCard.includes('data-bot-row-foot="bot-chat-new"></div>'))
    assert.equal(chatNewCard.includes('pós-/clear'), false)
    assert.equal(chatNewCard.includes('Último chat'), false)
    assert.equal(chatNewCard.includes('cache-hit-pill'), false)
    assert.equal(chatNewCard.includes('bot-tokens'), false)
    assert.equal(chatNewCard.includes('cache miss'), false)
    assert.equal(chatNewCard.includes('↑ '), false)
    assert.equal(chatNewCard.includes('bot-chart-area'), false)
    assert.equal(chatNewCard.includes('bot-chart-block'), false)
    assert.ok(chatNewCard.includes('data-recent-chat-slot="bot-chat-new"></div>'))
    // Item 160: chat encerrado recolhe em 1 linha `▸ Recente:` e expande mantendo o link real.
    assert.ok(chatNewCard.includes('▸ Recente: Nova sessão · Há 2m'))
    assert.equal(chatNewCard.includes('bot-secondary-chat-row'), false)
    click({ botRecentCollapseToggle: 'bot-chat-new' })
    html = dom.root.innerHTML
    const chatNewExpanded = sliceCard(html, 'bot-chat-new')
    assert.ok(chatNewExpanded.includes('▾ Recente: Nova sessão · Há 2m'))
    assert.ok(chatNewExpanded.includes('bot-recent-collapse-body'))
    assert.ok(chatNewExpanded.includes('bot-secondary-chat-row'))
    assert.equal(chatNewExpanded.includes('Chat ativo'), false)
    assert.ok(chatNewExpanded.includes('data-open-bot="bot-chat-new"'))
    assert.ok(chatNewExpanded.includes('data-chat-id="chat-new"'))
    assert.ok(chatNewExpanded.includes('data-host-id="local"'))
    assert.ok(chatNewExpanded.includes('Nova sessão'))
    assert.ok(chatNewExpanded.includes('ctx 9% · 3r'))
    assert.ok(chatNewExpanded.includes('· há 2m'))
    assert.ok(chatNewExpanded.includes('bot-secondary-chat-tag'))
    assert.equal(chatNewExpanded.includes('○ '), false)
    assert.ok(chatNewExpanded.includes('pa-ctx-readout'))
    assert.ok(chatNewExpanded.includes('↗'))
    click({ botRecentCollapseToggle: 'bot-chat-new' })
    html = dom.root.innerHTML
    assert.ok(sliceCard(html, 'bot-ag-chat-new').includes('▸ Home (ociosa) · 0% · 0 / 1,05M'))
    click({ botHomeCollapseToggle: 'bot-ag-chat-new' })
    html = dom.root.innerHTML
    const agChatNewCard = sliceCard(html, 'bot-ag-chat-new')
    assert.ok(agChatNewCard.includes('data-ctx-ring="bot-ag-chat-new"'))
    assert.ok(agChatNewCard.includes('ctx-tone-green'))
    assert.ok(agChatNewCard.includes('data-ctx-clean="1"'))
    assert.ok(agChatNewCard.includes('ctx 0 / 1,05M'))
    assert.equal(agChatNewCard.includes('Home limpa'), false)
    assert.equal(agChatNewCard.includes('bot-clean-home'), false)
    assert.equal(agChatNewCard.includes('pós-/clear'), false)
    assert.equal(agChatNewCard.includes('Último chat'), false)
    assert.equal(agChatNewCard.includes('cache-hit-pill'), false)
    assert.equal(agChatNewCard.includes('bot-tokens'), false)
    assert.equal(agChatNewCard.includes('↑ '), false)
    assert.ok(agChatNewCard.includes('data-recent-chat-slot="bot-ag-chat-new"></div>'))
    assert.ok(agChatNewCard.includes('▸ Recente: Nova sessão AG · Há 5m'))
    assert.equal(agChatNewCard.includes('Nova sessão AG</span>'), false)
    click({ botRecentCollapseToggle: 'bot-ag-chat-new' })
    html = dom.root.innerHTML
    const agChatNewExpanded = sliceCard(html, 'bot-ag-chat-new')
    assert.ok(agChatNewExpanded.includes('Nova sessão AG'))
    assert.ok(agChatNewExpanded.includes('ctx 32,0k · 2r'))
    assert.ok(agChatNewExpanded.includes('· há 5m'))
    assert.ok(agChatNewExpanded.includes('bot-secondary-chat-row'))
    click({ botRecentCollapseToggle: 'bot-ag-chat-new' })
    click({ botHomeCollapseToggle: 'bot-home-only' })
    html = dom.root.innerHTML

    // 3) Home como único chat/mais recente: Home · N rodadas; todos os gráficos nascem recolhidos.
    const homeOnly = sliceCard(html, 'bot-home-only')
    const agNewCard = sliceCard(html, 'bot-ag-chat-new')
    assert.ok(homeOnly.includes('bot-ctx-ring'))
    assert.ok(homeOnly.includes('data-ctx-ring="bot-home-only"'))
    assert.ok(homeOnly.includes('ctx 22,0k / 200k'))
    assert.equal(homeOnly.includes('cache-hit-pill'), false)
    assert.equal(homeOnly.includes('bot-tokens'), false)
    assert.equal(homeOnly.includes('↑ '), false)
    assert.equal(agNewCard.includes('cache-hit-pill'), false)
    assert.equal(agNewCard.includes('bot-tokens'), false)
    assert.equal(agNewCard.includes('↑ '), false)
    assert.ok(homeOnly.includes('Home · 2 rodadas'))
    assert.ok(homeOnly.includes('▸ Gráfico'))
    assert.ok(homeOnly.includes('data-bot-chart-toggle="bot-home-only"'))
    assert.equal(homeOnly.includes('bot-chart-area'), false)
    let homeActive = sliceCard(html, 'bot-home-active')
    assert.ok(homeActive.includes('Home · 2 rodadas'))
    assert.equal(homeActive.includes('bot-chart-area'), false)
    assert.ok(homeActive.includes('data-bot-chart-toggle="bot-home-active"'))
    assert.ok(homeActive.includes('aria-expanded="false"'))
    assert.ok(homeActive.includes('▸ Gráfico'))
    click({ botChartToggle: 'bot-home-active' })
    html = dom.root.innerHTML
    homeActive = sliceCard(html, 'bot-home-active')
    assert.ok(homeActive.includes('bot-chart-area'))
    assert.ok(homeActive.includes('data-bot-chart-toggle="bot-home-active"'))
    assert.ok(homeActive.includes('aria-expanded="true"'))
    assert.ok(homeActive.includes('▾ Ocultar gráfico'))
    // Item 160: Home ativa exige sessão Home real em execução; cabeçalho combina pílula + estado executando.
    assert.ok(homeActive.includes('● Home ativa'))
    assert.ok(homeActive.includes('bot-home-live'))
    assert.ok(homeActive.includes('● Executando'))
    assert.ok(homeActive.includes('bot-chart-telemetry'))
    assert.ok(homeActive.includes('cache-hit-pill is-warn'))
    assert.ok(homeActive.includes('bot-tokens'))
    assert.ok(homeActive.indexOf('bot-chart-telemetry') < homeActive.indexOf('cache-hit-pill'))
    assert.ok(homeActive.indexOf('cache-hit-pill') < homeActive.indexOf('bot-chart-area'))

    // 2) Gráfico recolhido de bot ocioso: toggle expande, patchTelemetryDom preserva, 2º clique recolhe.
    click({ botChartToggle: 'bot-home-only' })
    html = dom.root.innerHTML
    let toggled = sliceCard(html, 'bot-home-only')
    assert.ok(toggled.includes('▾ Ocultar gráfico'))
    assert.ok(toggled.includes('aria-expanded="true"'))
    assert.ok(toggled.includes('bot-chart-area'))
    assert.ok(toggled.includes('Home · 2 rodadas'))
    assert.ok(toggled.includes('bot-chart-telemetry'))
    assert.ok(toggled.includes('cache-hit-pill is-warn'))
    assert.ok(toggled.includes('Cache hit da sessão Home: 75% = cache lido'))
    assert.ok(toggled.includes('bot-tokens'))
    assert.ok(toggled.includes('Tokens acumulados da sessão Home atual · 2 rodadas'))
    assert.equal(toggled.includes('cache-hit-pill is-partial'), false)
    assert.ok(toggled.indexOf('bot-chart-telemetry') < toggled.indexOf('cache-hit-pill'))
    assert.ok(toggled.indexOf('cache-hit-pill') < toggled.indexOf('bot-chart-area'))
    assert.ok(toggled.indexOf('bot-tokens') < toggled.indexOf('bot-chart-area'))
    const patched = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    patched.revision = snapshot.revision
    patched.generatedAtMs = NOW + 5_000
    patched.systemMetrics = {
      ...patched.systemMetrics!,
      atMs: NOW + 5_000,
      host: { ...patched.systemMetrics!.host, memoryUsagePercent: 61, cpuPercent: 3 }
    }
    dom.root.queryLog = []
    dom.emitSnapshot(patched)
    assert.ok(
      dom.root.queryLog.includes('[data-toggle-sys]'),
      'snapshot só de métricas do sistema deve passar por patchTelemetryDom'
    )
    html = dom.root.innerHTML
    toggled = sliceCard(html, 'bot-home-only')
    assert.ok(toggled.includes('▾ Ocultar gráfico'))
    assert.ok(toggled.includes('bot-chart-area'))
    assert.ok(toggled.includes('cache-hit-pill is-warn'))
    assert.ok(toggled.includes('bot-tokens'))
    assert.ok(toggled.indexOf('bot-chart-telemetry') < toggled.indexOf('cache-hit-pill'))
    click({ botChartToggle: 'bot-home-only' })
    html = dom.root.innerHTML
    toggled = sliceCard(html, 'bot-home-only')
    assert.ok(toggled.includes('▸ Gráfico'))
    assert.equal(toggled.includes('bot-chart-area'), false)
    assert.equal(toggled.includes('cache-hit-pill'), false)
    assert.equal(toggled.includes('bot-tokens'), false)
    assert.equal(toggled.includes('↑ '), false)

    // 4) Bot local não exibe badge Local, GitHub nem Home ↗ no topo direito; SSH preserva host.
    assert.equal(homeOnly.includes('host-meta local'), false)
    assert.equal(homeOnly.includes('>🖥 Local<'), false)
    assert.equal(homeOnly.includes('bot-linked'), false)
    assert.equal(homeOnly.includes('GitHub'), false)
    assert.equal(homeOnly.includes('Home ↗'), false)
    assert.equal(homeOnly.includes('mini-btn bot-home'), false)
    const metaRowStart = homeOnly.indexOf('<div class="bot-chips bot-meta-row">')
    const collapseStart = homeOnly.indexOf('<div class="bot-home-collapse"')
    assert.ok(metaRowStart > 0 && collapseStart > metaRowStart)
    const headPart = homeOnly.slice(0, metaRowStart)
    const metaRowPart = homeOnly.slice(metaRowStart, collapseStart)
    const collapsePart = homeOnly.slice(collapseStart)
    assert.ok(headPart.includes('<div class="bot-head pa-row-main">'))
    assert.ok(headPart.includes('class="bot-name pa-name bot-home-name"'))
    assert.ok(headPart.includes('data-open-bot="bot-home-only"'))
    assert.ok(headPart.includes('title="Abrir Home de Bot Home"'))
    assert.ok(headPart.includes('aria-label="Abrir Home de Bot Home"'))
    assert.ok(collapsePart.includes('bot-ctx-ring'))
    assert.ok(collapsePart.includes('pa-ctx-readout'))
    assert.ok(collapsePart.includes('bot-home-collapse-miss'))
    assert.ok(collapsePart.includes('5× cache miss'))
    assert.equal(metaRowPart.includes('bot-ctx-ring'), false)
    assert.equal(metaRowPart.includes('miss-alert'), false)
    assert.equal(metaRowPart.includes('cache-hit-pill'), false)
    assert.equal(metaRowPart.includes('bot-tokens'), false)
    assert.equal(metaRowPart.includes('↑ '), false)
    assert.equal(metaRowPart.includes('bot-linked'), false)
    assert.equal(metaRowPart.includes('GitHub'), false)
    const sshCard = sliceCard(html, 'bot-ssh')
    assert.ok(sshCard.includes('host-meta ssh'))
    assert.ok(sshCard.includes('SSH'))
    assert.ok(sshCard.includes('paired-env'))
    assert.equal(sshCard.includes('host-meta local'), false)

    // 4) Modo Foco: bot selecionado permanece em card completo e some a descrição do corpo;
    //    o texto completo do SOUL.md vai para o title do nome/cabeçalho.
    assert.ok(homeOnly.includes('class="bot-role bot-desc pa-role"'))
    click({ selectBot: 'bot-home-only' })
    click({ toggleFocusMode: '1' })
    html = dom.root.innerHTML
    assert.equal(dom.storage.get(FOCUS_KEY), '1')
    const focusCard = sliceCard(html, 'bot-home-only')
    assert.equal(focusCard.includes('class="bot-role bot-desc'), false)
    assert.equal(focusCard.includes(`>${SOUL_FULL_ROLE}<`), false)
    assert.equal(focusCard.includes(SOUL_CLI_TRUNCATED_ROLE), false)
    assert.ok(
      focusCard.includes(`title="${SOUL_FULL_ROLE}"`),
      'Modo Foco deve usar o 1º parágrafo completo do SOUL.md no title do nome do bot, sem o corte do CLI'
    )
    click({ toggleFocusMode: '1' })
    html = dom.root.innerHTML
    const normalCard = sliceCard(html, 'bot-home-only')
    assert.ok(normalCard.includes('class="bot-role bot-desc pa-role"'))
    assert.ok(normalCard.includes(SOUL_CLI_TRUNCATED_ROLE))
    click({ selectBot: 'bot-home-only' })

    // 5) Sem nenhuma telemetria local: aviso factual de ausência.
    const noTelemetry = sliceCard(html, 'bot-no-telemetry')
    assert.ok(noTelemetry.includes('OpenCode Go · sem telemetria local'))
    assert.equal(noTelemetry.includes('Home limpo · 0 rodadas'), false)

    // 6) Consistência visual: inativo/ocioso nunca combina visual azul/ativo com rótulo inativa.
    const inactiveCard = sliceCard(html, 'bot-inactive')
    assert.ok(inactiveCard.includes('bot-state-idle'))
    assert.ok(inactiveCard.includes('bot-status-dot st-idle'))
    assert.ok(inactiveCard.includes('(inativa)'))
    assert.equal(inactiveCard.includes('bot-state-wait'), false)
    assert.equal(inactiveCard.includes('bot-status-dot st-wait'), false)
    assert.equal(inactiveCard.includes('bot-status-dot st-work'), false)
    assert.equal(inactiveCard.includes('bot-state-work'), false)
    const activeWorkerCard = sliceCard(html, 'bot-active-worker')
    assert.ok(activeWorkerCard.includes('bot-state-work'))
    assert.ok(activeWorkerCard.includes('bot-status-dot st-work'))
    assert.ok(activeWorkerCard.includes('Estado: Ativo'))
    assert.ok(activeWorkerCard.includes('⚡ 1 worker ativo'))
    assert.equal(activeWorkerCard.includes('ativo agora'), false)
    assert.equal(activeWorkerCard.includes('bot-scope-count'), false)
    assert.equal(activeWorkerCard.includes('inativa'), false)

    dom.emitSnapshot(item141EdgeSnapshot())
    assertItem141EdgeCases(dom)

    // Item 150: nome do bot abre a Home em card normal e compacto, sem efeito colateral no card.
    const item150Snapshot = stage2Snapshot()
    item150Snapshot.revision += 10
    item150Snapshot.items = [
      {
        number: 1501,
        title: 'Item 150 A',
        ownerBotId: 'bot-home-only',
        ownerBotName: 'Bot Home',
        currentStage: 'autor',
        nextStepLabel: 'Seguir fluxo',
        status: 'waiting',
        progressPct: 40,
        linkedDispatches: [],
        updatedAtMs: NOW - 2_000,
        createdAtMs: NOW - 2_000
      },
      {
        number: 1502,
        title: 'Item 150 B',
        ownerBotId: 'bot-home-only',
        ownerBotName: 'Bot Home',
        currentStage: 'autor',
        nextStepLabel: 'Seguir fluxo',
        status: 'waiting',
        progressPct: 20,
        linkedDispatches: [],
        updatedAtMs: NOW - 1_000,
        createdAtMs: NOW - 1_000
      }
    ]
    item150Snapshot.bots = [
      ...item150Snapshot.bots,
      makeBot({
        id: 'bot-item150-compact',
        name: 'Bot Compacto',
        liveState: 'idle',
        linked: ['GitHub'],
        chatScopeLabel: 'Home',
        hasLocalTelemetry: true,
        chatTelemetryAvailable: true,
        chatRounds: {
          rounds: [],
          total: 0,
          medianContext: 0,
          peakContext: 0,
          peakRound: 0,
          lastContext: 0,
          missCount: 0,
          clean: true
        },
        modelContextLimit: 200_000,
        lastActivityAtMs: NOW - 60_000,
        lastActivityAt: brt(NOW - 60_000)
      })
    ]
    dom.emitSnapshot(item150Snapshot)
    html = dom.root.innerHTML

    const headerCard = sliceCard(html, 'bot-home-only')
    assert.ok(headerCard.includes('2 itens'))
    assert.ok(headerCard.includes('bot-items'))
    assert.ok(headerCard.includes('bot-recency'))
    assert.match(headerCard, /Home · há \d+m \(inativa\)/)
    assert.ok(headerCard.includes('data-ctx-ring="bot-home-only"'))
    const headerNameMatch =
      /<button type="button" class="bot-name pa-name bot-home-name"[^>]*data-open-bot="bot-home-only"[^>]*>Bot Home<\/button>/.exec(
        headerCard
      )
    assert.ok(headerNameMatch, 'nome do bot deve ser botão clicável para a Home')
    assert.ok(headerNameMatch[0].includes('title="Abrir Home de Bot Home"'))
    assert.ok(headerNameMatch[0].includes('aria-label="Abrir Home de Bot Home"'))
    assert.equal(headerNameMatch[0].includes('data-select-bot'), false)
    const headerNameAttrs = attributeMapOf(headerNameMatch[0])
    const headerNameDataset: Record<string, string> = {
      openBot: headerNameAttrs.get('data-open-bot') ?? '',
      botName: headerNameAttrs.get('data-bot-name') ?? '',
      botFolder: headerNameAttrs.get('data-bot-folder') ?? ''
    }
    if (headerNameAttrs.get('data-chat-id')) headerNameDataset.chatId = headerNameAttrs.get('data-chat-id') ?? ''
    if (headerNameAttrs.get('data-host-id')) headerNameDataset.hostId = headerNameAttrs.get('data-host-id') ?? ''
    const beforeHeaderClick = dom.requests.length
    const htmlBeforeHeaderClick = html
    click(headerNameDataset)
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const headerOpenRequest = dom.requests.slice(beforeHeaderClick).find((entry) => entry.name === 'action:open-bot')
    assert.ok(headerOpenRequest, 'clique no nome deve disparar action:open-bot')
    assert.deepEqual(headerOpenRequest.input, {
      botId: 'bot-home-only',
      botName: 'Bot Home',
      folder: 'bot-home-only',
      chatId: headerNameAttrs.get('data-chat-id') ?? null,
      hostId: headerNameAttrs.get('data-host-id') ?? null
    })
    assert.equal(dom.root.innerHTML, htmlBeforeHeaderClick)
    assert.equal(sliceCard(dom.root.innerHTML, 'bot-home-only').includes('filtro ativo'), false)

    const compactCard = sliceCard(html, 'bot-item150-compact')
    assert.ok(compactCard.includes('data-idle-compact="1"'))
    assert.ok(compactCard.includes('data-toggle-idle-bot="bot-item150-compact"'))
    assert.ok(compactCard.includes('class="bot-compact-toggle"'))
    assert.ok(compactCard.includes('class="bot-name pa-name bot-home-name"'))
    assert.equal(compactCard.includes('GitHub'), false)
    assert.equal(compactCard.includes('bot-linked'), false)
    assert.equal(compactCard.includes('Home ↗'), false)
    assert.equal(compactCard.includes('mini-btn bot-home'), false)
    const compactNameMatch =
      /<button type="button" class="bot-name pa-name bot-home-name"[^>]*data-open-bot="bot-item150-compact"[^>]*>Bot Compacto<\/button>/.exec(
        compactCard
      )
    assert.ok(compactNameMatch, 'nome no card compacto deve abrir a Home')
    assert.ok(compactNameMatch[0].includes('title="Abrir Home de Bot Compacto"'))
    assert.ok(compactNameMatch[0].includes('aria-label="Abrir Home de Bot Compacto"'))
    assert.equal(compactNameMatch[0].includes('data-select-bot'), false)
    const compactNameAttrs = attributeMapOf(compactNameMatch[0])
    const compactNameDataset: Record<string, string> = {
      openBot: compactNameAttrs.get('data-open-bot') ?? '',
      botName: compactNameAttrs.get('data-bot-name') ?? '',
      botFolder: compactNameAttrs.get('data-bot-folder') ?? ''
    }
    if (compactNameAttrs.get('data-chat-id')) compactNameDataset.chatId = compactNameAttrs.get('data-chat-id') ?? ''
    if (compactNameAttrs.get('data-host-id')) compactNameDataset.hostId = compactNameAttrs.get('data-host-id') ?? ''
    const beforeCompactClick = dom.requests.length
    click(compactNameDataset)
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const compactOpenRequest = dom.requests.slice(beforeCompactClick).find((entry) => entry.name === 'action:open-bot')
    assert.ok(compactOpenRequest, 'clique no nome do card compacto deve disparar action:open-bot')
    assert.deepEqual(compactOpenRequest.input, {
      botId: 'bot-item150-compact',
      botName: 'Bot Compacto',
      folder: 'bot-item150-compact',
      chatId: compactNameAttrs.get('data-chat-id') ?? null,
      hostId: compactNameAttrs.get('data-host-id') ?? null
    })
    assert.ok(
      sliceCard(dom.root.innerHTML, 'bot-item150-compact').includes('data-idle-compact="1"'),
      'clique no nome do card compacto não deve expandir o card'
    )

    const chatNewCollapsed = sliceCard(html, 'bot-chat-new')
    assert.ok(chatNewCollapsed.includes('▸ Recente: Nova sessão · Há 2m'))
    click({ botRecentCollapseToggle: 'bot-chat-new' })
    const chatNewAfter = sliceCard(dom.root.innerHTML, 'bot-chat-new')
    assert.equal(chatNewAfter.includes('bot-clean-home'), false)
    assert.equal(chatNewAfter.includes('Home limpa'), false)
    assert.equal(chatNewAfter.includes('pós-/clear'), false)
    assert.ok(chatNewAfter.includes('bot-ctx-ring'))
    assert.ok(chatNewAfter.includes('bot-secondary-chat-row'))
    assert.ok(chatNewAfter.includes('data-open-recent-chat="chat-new"'))
  } finally {
    dom.dispose()
  }
})
