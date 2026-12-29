import { assert, test } from 'orca/testing'
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import {
  clearAvatarCache,
  loadBotRecords
} from './data/bot-fs-reader'
import {
  clearOpencodeConfigCache,
  opencodeConfigPaths,
  readOpencodeGlobalModel
} from './data/opencode-config'
import { buildSnapshot } from './data/graph-builder'
import { createBridge } from './data/orca-cli-bridge'
import { itemCompositeKey } from './data/view-helpers'
import activate, {
  deactivate,
  gather,
  getWorkerLifecycleState,
  type Settings
} from './worker'
import type {
  BotFsRecord,
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
} from './types'

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0)

import { MockElement, createPanelDom, dispatchDocumentEvent, panelSnapshot } from './lote-c-panel-test-helpers'

test('Lote C painel: item Needs you acessível na Esteira, keydown em data-open-item e fechamento do popover', async () => {
  const snapshot = panelSnapshot()
  const agBase = snapshot.bots.find((entry) => entry.id === 'bot-antigravity')
  if (agBase) {
    snapshot.bots.push(
      {
        ...agBase,
        id: 'bot-ag-metrics',
        folder: 'bot-ag-metrics',
        name: 'Team lead-Anti',
        modelLabel: 'Antigravity · gemini-4-neon',
        modelStatus: 'standard',
        modelContextLimit: 1_048_576,
        chatTelemetryAvailable: true,
        chatTokens: {
          input: 33_000,
          output: 300,
          cacheRead: 30_000,
          cacheWrite: 0,
          reasoning: 0
        },
        chatRounds: {
          rounds: [
            {
              atMs: NOW - 60_000,
              input: 30_000,
              cacheRead: 0,
              cacheWrite: 0,
              context: 30_000,
              output: 100
            },
            {
              atMs: NOW - 30_000,
              input: 3_000,
              cacheRead: 30_000,
              cacheWrite: 0,
              context: 33_000,
              output: 200
            }
          ],
          total: 2,
          medianContext: 31_500,
          peakContext: 33_000,
          peakRound: 2,
          lastContext: 33_000,
          missCount: 0
        }
      },
      {
        ...agBase,
        id: 'bot-ag-clean',
        folder: 'bot-ag-clean',
        name: 'Team lead-Limpo',
        chatTelemetryAvailable: true,
        chatTokens: undefined,
        chatRounds: undefined
      },
      {
        ...agBase,
        id: 'bot-ag-missing',
        folder: 'bot-ag-missing',
        name: 'Team lead-Sem',
        chatTelemetryAvailable: false,
        chatTokens: undefined,
        chatRounds: undefined
      }
    )
  }
  const dom = createPanelDom(snapshot)
  try {
    await import('./panel-frame.ts')
    dom.drawer.dispatch('click', {
      target: new MockElement({ dataset: { execView: 'list' } }),
      stopPropagation: () => undefined
    })
    for (let turn = 0; turn < 5 && !dom.root.innerHTML.includes('pipe-row'); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.equal(dom.root.innerHTML.includes('human-gate'), false)
    assert.equal(dom.root.innerHTML.includes('gate-card'), false)
    assert.match(
      dom.root.innerHTML,
      /<div class="pipe-row needs"[^>]*data-open-item="[^"]+"[^>]*role="button" tabindex="0"[^>]*>/
    )
    assert.ok(dom.root.innerHTML.includes('Precisa de você'))
    assert.ok(dom.root.innerHTML.includes('Decisão humana'))
    assert.match(
      dom.root.innerHTML,
      /<div class="pipe-row[^"]*" data-open-item="[^"]+" role="button" tabindex="0"/
    )
    // Item 160: Home ociosa com workers ativos nasce recolhida; expandir restaura tokens/gráfico/anel.
    assert.ok(dom.root.innerHTML.includes('▸ Home (ociosa)'))
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { botHomeCollapseToggle: 'bot-teste' } })
    })
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { botChartToggle: 'bot-teste' } })
    })
    // Card Opção B: pílula de tokens com separadores, ctx por % do teto real, barra fina e mini barras.
    assert.ok(dom.root.innerHTML.includes('↑ 1,30M'))
    assert.ok(dom.root.innerHTML.includes('↻ 43,96M'))
    assert.ok(dom.root.innerHTML.includes('↓ 62,2k'))
    assert.ok(dom.root.innerHTML.includes('Tokens acumulados da sessão Home atual · 184 rodadas'))
    assert.ok(dom.root.innerHTML.includes('372,2k / 1M · 37%'))
    assert.ok(dom.root.innerHTML.includes('ctx-pill ctx-tone-green'))
    assert.equal(dom.root.innerHTML.includes('bot-hbar'), false)
    assert.equal(dom.root.innerHTML.includes('>última rodada<'), false)
    assert.equal(dom.root.innerHTML.includes('data-lbl='), false)
    assert.ok(dom.root.innerHTML.includes('bot-chart-area'))
    assert.equal(dom.root.innerHTML.includes('escala comum'), false)
    assert.equal(dom.root.innerHTML.includes('bot-ref-line'), false)
    assert.ok(dom.root.innerHTML.includes('bot-seg-base'))
    assert.ok(dom.root.innerHTML.includes('bot-seg-delta'))
    assert.ok(dom.root.innerHTML.includes('Home · 184 rodadas'))
    assert.equal(dom.root.innerHTML.includes('sessão #184'), false)
    assert.ok(dom.root.innerHTML.includes('med 264,6k'))
    assert.ok(dom.root.innerHTML.includes('pico 376,1k (38%)'))
    assert.ok(dom.root.innerHTML.includes('últimas 2 rodadas'))
    assert.ok(dom.root.innerHTML.includes('>base<'))
    assert.ok(dom.root.innerHTML.includes('+Δ novo'))
    assert.equal(dom.root.innerHTML.includes('alerta 250k'), false)
    assert.equal(dom.root.innerHTML.includes('250k'), false)
    assert.equal(dom.root.innerHTML.includes('CTX PADRÃO'), false)
    assert.equal(dom.root.innerHTML.includes('data-context-limit'), false)
    assert.equal(dom.root.innerHTML.includes('ctx-recycle'), false)
    assert.equal(dom.root.innerHTML.includes('reciclar'), false)
    assert.ok(dom.root.innerHTML.includes('2 itens'))

    // Item 187: Home ociosa de bot inativo nasce recolhida; expandir restaura anel/ctx e o toggle do gráfico.
    assert.ok(dom.root.innerHTML.includes('▸ Home (ociosa) · 69% · 138,0k / 200k · 24 rodadas'))
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { botHomeCollapseToggle: 'bot-200k' } })
    })
    // Modelo com teto real 200k: teto exibido no ctx, sem pílula duplicada "janela real".
    assert.ok(dom.root.innerHTML.includes('138,0k / 200k · 69%'))
    assert.ok(dom.root.innerHTML.includes('ctx-pill ctx-tone-orange'))
    assert.equal(dom.root.innerHTML.includes('bot-hbar'), false)
    assert.equal(dom.root.innerHTML.includes('69% de 200k</span>'), false)
    assert.equal(dom.root.innerHTML.includes('janela real'), false)
    assert.equal(dom.root.innerHTML.includes('model-cap'), false)
    assert.equal(dom.root.innerHTML.includes('data-lbl="150k"'), false)
    assert.equal(dom.root.innerHTML.includes('style="left:75.0%"'), false)
    assert.equal(dom.root.innerHTML.includes('width:69.0%'), false)
    // Bot ocioso: gráfico recolhido por padrão; clique no toggle expande e preserva o estado.
    assert.equal(dom.root.innerHTML.includes('data-bot-chart-toggle="bot-200k"'), true)
    assert.equal(dom.root.innerHTML.includes('↑ 184,2k'), false)
    assert.equal(dom.root.innerHTML.includes('↻ 2,04M'), false)
    assert.equal(dom.root.innerHTML.includes('↓ 19,8k'), false)
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { botChartToggle: 'bot-200k' } })
    })
    assert.ok(dom.root.innerHTML.includes('Home · 24 rodadas'))
    assert.ok(dom.root.innerHTML.includes('↑ 184,2k'))
    assert.ok(dom.root.innerHTML.includes('↻ 2,04M'))
    assert.ok(dom.root.innerHTML.includes('↓ 19,8k'))
    assert.ok(dom.root.innerHTML.includes('med 92,4k'))
    assert.ok(dom.root.innerHTML.includes('pico 138,0k (69%)'))
    assert.ok(dom.root.innerHTML.includes('últimas 2 rodadas'))
    // Markdown cru da descrição do bot é limpo na linha exibida.
    assert.ok(dom.root.innerHTML.includes('Protótipos em C:/tmp e testes de janela menor'))
    assert.equal(dom.root.innerHTML.includes('`C:/tmp`'), false)
    assert.equal(dom.root.innerHTML.includes('**testes**'), false)
    // Sem telemetria local: estado explícito em vez de card vazio.
    assert.ok(dom.root.innerHTML.includes('Antigravity · sem telemetria local'))
    assert.ok(dom.root.innerHTML.includes('Home limpo · 0 rodadas'))
    // Pós-/clear (PR #11): Home limpo no topo mesmo com worker ativo abaixo, que mantém sua pílula isolada.
    assert.ok(dom.root.innerHTML.includes('ctx 100,0k · 10% · 5r'))
    assert.ok(dom.root.innerHTML.includes('Home · há 30m (inativa)'))
    assert.equal(dom.root.innerHTML.includes('há 30 min'), false)
    assert.ok(dom.root.innerHTML.includes('⚡ 6 workers ativos'))
    assert.equal(dom.root.innerHTML.includes('bot-recency-live'), false)
    assert.equal(dom.root.innerHTML.includes('ativo agora'), false)
    assert.ok(dom.root.innerHTML.includes('BRT'))

    // Antigravity com transcript local: mesmo visual/métricas do OpenCode (teto real e faixas de cor).
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { botHomeCollapseToggle: 'bot-ag-metrics' } })
    })
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { botChartToggle: 'bot-ag-metrics' } })
    })
    assert.ok(dom.root.innerHTML.includes('↑ 33,0k'))
    assert.ok(dom.root.innerHTML.includes('↻ 30,0k'))
    assert.ok(dom.root.innerHTML.includes('↓ 300'))
    assert.ok(dom.root.innerHTML.includes('33,0k / 1,05M · 3,1%'))
    assert.ok(dom.root.innerHTML.includes('Home · 2 rodadas'))
    assert.ok(dom.root.innerHTML.includes('med 31,5k'))
    assert.ok(dom.root.innerHTML.includes('pico 33,0k (3,1%)'))
    const agMetricsCard = dom.root.innerHTML.slice(
      dom.root.innerHTML.indexOf('data-bot-card="bot-ag-metrics"'),
      dom.root.innerHTML.indexOf('data-bot-card="bot-ag-clean"')
    )
    assert.ok(agMetricsCard.includes('ctx-pill ctx-tone-green'))
    assert.equal(agMetricsCard.includes('bot-hbar'), false)
    assert.ok(agMetricsCard.includes('bot-chart-area'))
    const agCleanCard = dom.root.innerHTML.slice(
      dom.root.innerHTML.indexOf('data-bot-card="bot-ag-clean"'),
      dom.root.innerHTML.indexOf('data-bot-card="bot-ag-missing"')
    )
    assert.ok(agCleanCard.includes('data-idle-compact="1"'))
    assert.ok(agCleanCard.includes('Team lead-Limpo'))
    assert.equal(agCleanCard.includes('Home ↗'), false)
    assert.ok(agCleanCard.includes('class="bot-name pa-name bot-home-name"'))
    assert.ok(agCleanCard.includes('data-open-bot="bot-ag-clean"'))
    const agMissingCard = dom.root.innerHTML.slice(
      dom.root.innerHTML.indexOf('data-bot-card="bot-ag-missing"')
    )
    assert.ok(agMissingCard.includes('Antigravity · sem telemetria local'))

    // Item 113/121: topo fixo no Home + subcards com métricas isoladas e dropdown integrado (Opção A).
    const botTesteCard = dom.root.innerHTML.slice(
      dom.root.innerHTML.indexOf('data-bot-card="bot-teste"'),
      dom.root.innerHTML.indexOf('data-bot-card="bot-200k"')
    )
    assert.equal(botTesteCard.includes('Somente Home'), false, 'com workers/chats paralelos não exibe Somente Home')
    assert.ok(botTesteCard.includes('⚡ 6 workers ativos'))
    assert.equal(botTesteCard.includes('bot-scope-count'), false)
    assert.equal(botTesteCard.includes('ativo agora'), false)
    assert.ok(botTesteCard.includes('data-thread-key="session:bot-teste:chat-handoff"'))
    const bot200kCard = dom.root.innerHTML.slice(
      dom.root.innerHTML.indexOf('data-bot-card="bot-200k"'),
      dom.root.innerHTML.indexOf('data-bot-card="bot-antigravity"')
    )
    assert.equal(bot200kCard.includes('Somente Home'), false, 'sem subcards paralelos não exibe Somente Home')
    // Opção B (item 132): pílula do bot mostra só o modelo; provedor · modelo completo fica no tooltip.
    assert.ok(botTesteCard.includes('<span class="bot-provider-label">modelo-ficticio</span>'))
    assert.ok(botTesteCard.includes('Provedor e modelo selecionados agora no chat Home: OpenCode Go · modelo-ficticio'))
    assert.equal(botTesteCard.includes('<span class="bot-provider-label">OpenCode Go · modelo-ficticio</span>'), false)
    assert.equal(botTesteCard.includes('class="pill eff-'), false, 'bot sem esforço não exibe pílula de esforço')
    assert.ok(bot200kCard.includes('<span class="bot-provider-label">claude-haiku-4-5</span>'))
    assert.ok(bot200kCard.includes('Provedor e modelo selecionados agora no chat Home: OpenCode · claude-haiku-4-5'))
    const agCardStart = dom.root.innerHTML.indexOf('data-bot-card="bot-antigravity"')
    const agCardNext = dom.root.innerHTML.indexOf('data-bot-card="', agCardStart + 10)
    const botAntigravityCard = dom.root.innerHTML.slice(
      agCardStart,
      agCardNext > agCardStart ? agCardNext : dom.root.innerHTML.length
    )
    assert.ok(botAntigravityCard.includes('<span class="bot-provider-label">gemini-4-neon</span>'))
    assert.ok(botAntigravityCard.includes('Provedor e modelo selecionados agora no chat Home: Antigravity · gemini-4-neon'))
    // Esforço permanece em pílula separada e compacta na linha do worker, ao lado do rótulo do modelo.
    assert.ok(
      dom.root.innerHTML.includes(
        '<span class="thread-model is-default" title="Modelo real: OpenCode Go · deepseek-v4.1-flash">v4.1 Flash</span><span class="mini-neutral" title="Esforço: MAX">MAX</span>'
      )
    )
    assert.equal(dom.root.innerHTML.includes('title="Esforço: HIGH">HIGH</span>'), false)
    assert.ok(dom.root.innerHTML.includes('Chat de handoff do item 112'))
    assert.ok(dom.root.innerHTML.includes('class="pill metrics-dd-btn ctx-pill ctx-tone-green" data-toggle-thread-chart="ctx_iso_worker" aria-expanded="false"'))
    assert.ok(dom.root.innerHTML.includes('ctx 275,0k · 28% · 64r'))
    assert.ok(dom.root.innerHTML.includes('⚠ 2×'))
    assert.ok(dom.root.innerHTML.includes('ctx 5% · 3r'))
    assert.ok(dom.root.innerHTML.includes('ctx-tone-green" data-toggle-thread-chart="ctx_iso_green_edge"'))
    assert.ok(dom.root.innerHTML.includes('ctx 450,0k · 45% · 12r'))
    assert.ok(dom.root.innerHTML.includes('ctx-tone-yellow" data-toggle-thread-chart="ctx_iso_yellow"'))
    assert.ok(dom.root.innerHTML.includes('ctx 600,0k · 60% · 12r'))
    assert.ok(dom.root.innerHTML.includes('ctx-tone-orange" data-toggle-thread-chart="ctx_iso_orange"'))
    assert.ok(dom.root.innerHTML.includes('ctx 900,0k · 90% · 12r'))
    assert.ok(dom.root.innerHTML.includes('ctx-tone-red" data-toggle-thread-chart="ctx_iso_red"'))
    assert.ok(dom.root.innerHTML.includes('ctx 950,0k · 95% · 12r'))
    assert.equal(dom.root.innerHTML.includes('worker-telemetry'), false)
    assert.equal(
      /metrics-dd-btn[^>]*data-toggle-thread-chart="ctx_iso_remote"/.test(dom.root.innerHTML),
      false,
      'worker remoto SSH sem telemetria local não pode exibir pílula ctx falsa'
    )
    assert.equal(dom.root.innerHTML.includes('data-thread-chart-toggle'), false)
    assert.equal(dom.root.innerHTML.includes('▸ Gráfico'), false)

    // Subcard de worker sem caret órfão na L1 e sem container vazio inferior.
    let html = dom.root.innerHTML
    assert.equal(html.includes('data-toggle-thread="ctx_iso_worker"'), false)
    assert.equal(html.includes('thread-body:ctx_iso_worker'), false)
    assert.equal(html.includes('worker-telemetry'), false)
    assert.equal(html.includes('thread-chart-panel'), false)
    assert.equal(html.includes('data-thread-chart-panel'), false)
    assert.equal(html.includes('Gráfico</button>'), false)

    // Pílula ctx é o gatilho único do Gráfico + faixa completa de telemetria no cabeçalho interno.
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { toggleThreadChart: 'ctx_iso_worker' } })
    })
    html = dom.root.innerHTML
    assert.ok(html.includes('thread-chart-panel'))
    assert.ok(html.includes('data-thread-chart-panel="ctx_iso_worker"'))
    assert.ok(html.includes('data-toggle-thread-chart="ctx_iso_worker" aria-expanded="true"'))
    assert.ok(html.includes('275,0k / 1M · 28%'))
    assert.ok(html.includes('↑ 275,0k'))
    assert.ok(html.includes('↻ 6,34M'))
    assert.ok(html.includes('↓ 16,1k'))
    assert.ok(html.includes('⚠ 2× cache miss'))
    const panelStart = html.indexOf('data-thread-chart-panel="ctx_iso_worker"')
    const panelEnd = html.indexOf('thread-body:ctx_iso_worker', panelStart)
    const panel = html.slice(panelStart, panelEnd > panelStart ? panelEnd : undefined)
    assert.ok(panel.includes('275,0k / 1M · 28%'))
    assert.ok(panel.includes('thread-chart-telemetry'))
    assert.ok(panel.indexOf('thread-chart-telemetry') < panel.indexOf('bot-chart-area'))
    assert.equal(html.includes('worker-telemetry'), false)
    assert.ok(html.includes('bot-chart-area'))
    assert.equal(html.includes('Worker #4 · 64 rodadas'), false)
    assert.ok(html.includes('64 rodadas</strong> · med '))
    assert.ok(html.includes('últimas 3 rodadas'))
    assert.equal(html.includes('bot-hbar'), false)
    assert.equal(html.includes('>última rodada<'), false)
    assert.ok(html.includes('bot-seg-miss'))
    assert.ok(html.includes('bot-seg-base'))
    assert.ok(html.includes('title="Worker #4 · R64'))
    assert.ok(html.includes('data-copy-dispatch-id="ctx_iso_worker"'))
    assert.ok(html.includes('title="Copiar ID técnico: ctx_iso_worker"'))
    assert.ok(html.includes('class="thread-worker-name bot-worker-sub-tag"'))
    assert.ok(html.includes('class="thread-legend"'))
    assert.ok(html.includes('🌿 <span class="thread-ws-name">'))
    assert.equal(html.includes('Workspace:'), false)
    assert.ok(html.includes('thread-open-arrow'))
    assert.equal(html.includes('<span class="k">Tarefa</span>'), false)
    assert.equal(html.includes('>ctx_iso_worker</code>'), false)
    assert.equal(html.includes('<span class="k">Execução</span>'), false)
    assert.equal(html.includes('worker-miss-badge'), false)

    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { toggleThreadChart: 'ctx_iso_worker' } })
    })
    html = dom.root.innerHTML
    assert.equal(html.includes('worker-telemetry'), false)
    assert.equal(html.includes('thread-chart-panel'), false)
    assert.equal(html.includes('Worker #4 · 64 rodadas'), false)
    assert.ok(html.includes('aria-expanded="false"'))
    assert.ok(html.includes('worker-miss-badge'))

    // Chat de handoff: métricas isoladas do chat (nunca do Home/worker), sem Detalhes/Retorno.
    dom.root.dispatch('click', {
      target: new MockElement({
        dataset: { toggleThreadChart: 'session:bot-teste:chat-handoff' }
      })
    })
    html = dom.root.innerHTML
    assert.ok(html.includes('thread-chart-panel'))
    assert.ok(
      html.includes(
        'data-toggle-thread-chart="session:bot-teste:chat-handoff" aria-expanded="true"'
      )
    )
    assert.ok(html.includes('bot-chart-area'))
    assert.equal(html.includes('worker-telemetry'), false)
    assert.equal(html.includes('Chat · 3 rodadas'), false)
    assert.ok(html.includes('3 rodadas</strong> · med '))
    assert.equal(html.includes('últimas 3 rodadas'), false, 'total 3 <= 16 não repete últimas N')
    assert.ok(html.includes('50,9k / 1M · 5,1%'))
    assert.ok(html.includes('↑ 49,2k'))
    assert.ok(html.includes('↻ 76,8k'))
    assert.ok(html.includes('↓ 456'))
    assert.ok(html.includes('Chat de handoff do item 112'))
    assert.equal(html.includes('thread-session-toggle'), false)
    assert.equal(html.includes('thread-session-details'), false)
    assert.equal(html.includes('thread-session-extra'), false)
    assert.equal(html.includes('thread-body:session:bot-teste:chat-handoff'), false)
    assert.equal(html.includes('<span class="k">Pedido</span>'), false)
    assert.equal(html.includes('pedido-mail'), false)
    assert.equal(html.includes('pedido-text'), false)
    assert.equal(html.includes('▸ Detalhes'), false)
    assert.equal(html.includes('▸ Retorno'), false)
    assert.equal(html.includes('Workspace:'), false)
    assert.equal(html.includes('Worker #4 · 64 rodadas'), false)
    dom.root.dispatch('click', {
      target: new MockElement({
        dataset: { toggleThreadChart: 'session:bot-teste:chat-handoff' }
      })
    })
    assert.equal(dom.root.innerHTML.includes('worker-telemetry'), false)

    // Worker remoto SSH sem telemetria local: chevron abre só os detalhes operacionais.
    const toggleRemote = new MockElement({ dataset: { toggleThread: 'ctx_iso_remote' } })
    dom.root.dispatch('click', { target: toggleRemote })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-copy-dispatch-id="ctx_iso_remote"'))
    assert.ok(html.includes('Worker remoto SSH sem telemetria local'))
    assert.equal(html.includes('worker-telemetry'), false)
    assert.equal(html.includes('ctx 950,0k'), true)
    dom.root.dispatch('click', { target: toggleRemote })
    assert.equal(dom.root.innerHTML.includes('data-copy-dispatch-id="ctx_iso_remote"'), true)
    assert.ok(dom.root.innerHTML.includes('thread-legend:ctx_iso_remote'))

    const gateKey = itemCompositeKey(snapshot.items[0], snapshot.bots)
    const gateTarget = new MockElement({ dataset: { openItem: gateKey } })
    let enterPrevented = false
    dom.root.dispatch('keydown', {
      key: 'Enter',
      target: gateTarget,
      preventDefault: () => {
        enterPrevented = true
      }
    })
    assert.equal(enterPrevented, false)
    assert.equal(dom.drawer.hidden, false)
    assert.match(dom.drawer.innerHTML, /Item pendente fictício/)

    const pipeKey = itemCompositeKey(snapshot.items[1], snapshot.bots)
    const pipeTarget = new MockElement({ dataset: { openItem: pipeKey } })
    let spacePrevented = false
    dom.root.dispatch('keydown', {
      key: ' ',
      target: pipeTarget,
      preventDefault: () => {
        spacePrevented = true
      }
    })
    assert.equal(spacePrevented, true)
    assert.match(dom.drawer.innerHTML, /Item da esteira fictício/)
    // Linha do worker no Drawer: ♻ + contagem de rodadas, barras e mediana/pico coloridos (teto padrão 1M).
    assert.ok(dom.drawer.innerHTML.includes('↑362,2k ♻43,29M ↓78,5k · 114 rodadas'))
    assert.ok(dom.drawer.innerHTML.includes('exec-rounds'))
    assert.ok(dom.drawer.innerHTML.includes('rounds-bars worker'))
    assert.ok(dom.drawer.innerHTML.includes('mediana'))
    assert.ok(dom.drawer.innerHTML.includes('421,4k'))
    assert.ok(dom.drawer.innerHTML.includes('532,9k · 53%'))
    assert.ok(dom.drawer.innerHTML.includes('atenção'))
    // Worker stop_unknown sem completed_at só em usage.dispatches (fora de timelineNodes):
    // aparece na lista sem duplicar o worker que está nos dois, com tempo "—" e parciais.
    assert.ok(dom.drawer.innerHTML.includes('<span class="k">Execuções</span>'))
    assert.ok(dom.drawer.innerHTML.includes('Workers (2)'))
    assert.ok(dom.drawer.innerHTML.includes('2 worker(s)'))
    assert.ok(dom.drawer.innerHTML.includes('1 sem fim registrado (não soma tempo)'))
    assert.ok(dom.drawer.innerHTML.includes('data-copy-dispatch-id="ctx_sem_fim"'))
    assert.ok(dom.drawer.innerHTML.includes('title="Copiar ID técnico: ctx_sem_fim"'))
    assert.equal((dom.drawer.innerHTML.match(/data-copy-dispatch-id="ctx_ficticio"/g) ?? []).length, 1)
    assert.equal((dom.drawer.innerHTML.match(/data-copy-dispatch-id="ctx_sem_fim"/g) ?? []).length, 1)
    assert.ok(dom.drawer.innerHTML.includes('Worker #1'))
    assert.ok(dom.drawer.innerHTML.includes('Worker #2'))
    assert.equal(dom.drawer.innerHTML.includes('>ctx_sem_fim<'), false)
    assert.equal(dom.drawer.innerHTML.includes('>ctx_ficticio<'), false)
    assert.ok(dom.drawer.innerHTML.includes('class="exec-time is-dim"'))
    assert.equal(dom.drawer.innerHTML.includes('tokens-warn'), false)
    assert.ok(dom.drawer.innerHTML.includes('class="exec-tokens"'))
    const itemTokensRowStart = dom.drawer.innerHTML.indexOf('data-dom-key="prop:tokens:Tokens do item"')
    assert.ok(itemTokensRowStart >= 0)
    const itemTokensRowEnd = dom.drawer.innerHTML.indexOf('class="drawer-meta-cell', itemTokensRowStart + 1)
    const itemTokensRow = dom.drawer.innerHTML.slice(
      itemTokensRowStart,
      itemTokensRowEnd > itemTokensRowStart ? itemTokensRowEnd : undefined
    )
    assert.ok(itemTokensRow.includes('class="exec-tokens"'))
    assert.ok(itemTokensRow.includes('class="exec-token-seg"'))
    assert.ok(itemTokensRow.includes('↑ 362,2k'))
    assert.ok(itemTokensRow.includes('↓ 78,5k'))
    assert.ok(itemTokensRow.includes('class="exec-token-sep"'))
    assert.ok(itemTokensRow.replace(/<[^>]*>/g, '').includes('↑ 362,2k · ↓ 78,5k'))
    assert.equal(/(\d|k|M)[↓↻]/.test(itemTokensRow.replace(/<[^>]*>/g, '')), false)
    assert.ok(itemTokensRow.includes('class="pill usage-partial"'))
    assert.ok(itemTokensRow.includes('>parcial<'))
    assert.equal(itemTokensRow.includes('usage-tokens'), false)
    assert.equal(itemTokensRow.includes('is-partial'), false)
    assert.equal(itemTokensRow.includes('tokens-warn'), false)
    assert.ok(dom.drawer.innerHTML.includes('↑946,0k ♻14,26M ↓19,0k · 34 rodadas'))
    assert.ok(dom.drawer.innerHTML.includes('451,2k'))
    assert.ok(dom.drawer.innerHTML.includes('495,0k · 50%'))

    const sysTarget = new MockElement({ dataset: { toggleSys: '1' } })
    dom.root.dispatch('click', { target: sysTarget })
    assert.ok(dom.root.innerHTML.includes('id="tac-sys-popover"'))

    const insidePopover = new MockElement({ id: 'tac-sys-popover' })
    dispatchDocumentEvent(dom.documentListeners, 'click', { target: insidePopover })
    assert.ok(dom.root.innerHTML.includes('id="tac-sys-popover"'))

    const outsideTarget = new MockElement()
    dispatchDocumentEvent(dom.documentListeners, 'click', { target: outsideTarget })
    assert.equal(dom.root.innerHTML.includes('id="tac-sys-popover"'), false)

    dom.root.dispatch('click', { target: sysTarget })
    assert.ok(dom.root.innerHTML.includes('id="tac-sys-popover"'))
    dispatchDocumentEvent(dom.documentListeners, 'keydown', {
      key: 'Escape',
      target: outsideTarget,
      preventDefault: () => undefined
    })
    assert.equal(dom.root.innerHTML.includes('id="tac-sys-popover"'), false)

    // Sem item vinculado nos workers ativos deste fixture: nenhum título clicável/pílula inventado.
    assert.equal(dom.root.innerHTML.includes('thread-item-badge'), false)
    assert.equal(dom.root.innerHTML.includes('thread-item-link'), false)
    assert.equal(dom.root.innerHTML.includes('thread-review-status'), false)

    // Preservação de UI aberta em ciclos de snapshot:refresh (drawer + dropdown + badges).
    const openPipe = new MockElement({ dataset: { openItem: pipeKey } })
    dom.root.dispatch('click', { target: openPipe })
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { toggleThreadChart: 'ctx_iso_worker' } })
    })
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.root.innerHTML.includes('class="thread-chart-panel"'))
    assert.equal(dom.root.innerHTML.includes('class="worker-telemetry"'), false)
    assert.ok(
      dom.root.innerHTML.includes('data-toggle-thread-chart="ctx_iso_worker" aria-expanded="true"')
    )

    const refreshed = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    refreshed.revision = (refreshed.revision ?? 0) + 1
    const refreshedItem = refreshed.items.find((entry) => entry.number === 2)
    assert.ok(refreshedItem)
    refreshedItem.title = 'Item atualizado ao vivo'
    refreshedItem.status = 'reviewing'
    refreshedItem.currentStage = 'auditor'
    const refreshedWorker = refreshed.bots
      .find((entry) => entry.id === 'bot-teste')
      ?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_iso_worker')
    assert.ok(refreshedWorker)
    refreshedWorker.itemNumber = 2
    refreshedWorker.itemTitle = refreshedItem.title
    dom.emitPluginEvent('snapshot', refreshed)

    assert.equal(dom.drawer.hidden, false, 'drawer precisa continuar aberto após snapshot:refresh')
    assert.ok(dom.drawer.innerHTML.includes('Item atualizado ao vivo'))
    assert.ok(dom.drawer.innerHTML.includes('Revisando'))
    assert.ok(dom.root.innerHTML.includes('class="thread-chart-panel"'))
    assert.equal(dom.root.innerHTML.includes('class="worker-telemetry"'), false)
    assert.ok(
      dom.root.innerHTML.includes('data-toggle-thread-chart="ctx_iso_worker" aria-expanded="true"'),
      'painel do gráfico aberto precisa sobreviver ao refresh'
    )
    assert.ok(dom.root.innerHTML.includes('class="mini-btn thread-item-link" data-open-item="'))
    assert.ok(dom.root.innerHTML.includes('class="thread-title thread-title-link"'))
    assert.equal(dom.root.innerHTML.includes('thread-item-badge'), false)
    assert.ok(dom.root.innerHTML.includes('Item #2 · Revisando'))
    assert.equal(
      dom.root.innerHTML.includes('thread-review-status'),
      false,
      'worker executando ativamente não mostra pílula de status do item no título'
    )
    assert.ok(dom.root.innerHTML.includes('Worker #3'))
    assert.ok(dom.root.innerHTML.includes('data-copy-dispatch-id="ctx_iso_worker"'))
    assert.ok(dom.root.innerHTML.includes('title="Copiar ID técnico: ctx_iso_worker"'))
    assert.equal(dom.root.innerHTML.includes('>ctx_iso_worker</code>'), false)
    assert.equal(dom.root.innerHTML.includes('id="tac-sys-popover"'), false)

    const refreshed2 = JSON.parse(JSON.stringify(refreshed)) as TelemetrySnapshot
    refreshed2.revision = refreshed.revision + 1
    const refreshedItem2 = refreshed2.items.find((entry) => entry.number === 2)
    assert.ok(refreshedItem2)
    refreshedItem2.title = 'Item atualizado 2'
    refreshedItem2.status = 'done'
    refreshedItem2.linkedPrState = 'merged'
    dom.emitPluginEvent('snapshot', refreshed2)
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.innerHTML.includes('Item atualizado 2'))
    assert.equal(dom.root.innerHTML.includes('data-toggle-thread="ctx_iso_worker"'), false)
    assert.ok(dom.root.innerHTML.includes('Item #2 · Concluído'))
    assert.equal(
      dom.root.innerHTML.includes('✓ Aprovado'),
      false,
      'worker executando ativamente mantém o status do item só no tooltip do título clicável'
    )
  } finally {
    dom.dispose()
  }
})
