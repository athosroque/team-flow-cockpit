import { assert, test } from 'orca/testing'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  combineSeverityClass,
  cpuSeverityClass,
  formatBrasiliaClock,
  formatBrasiliaFooterStamps,
  formatBrasiliaHourMinute,
  formatBrasiliaShortDateTime,
  formatCpuNumber,
  formatCpuPercent,
  formatLoadAverage,
  formatRelativeAgoMinute,
  formatSystemBytes,
  formatSystemPercent,
  hostDisplayOfBot,
  isRedundantWorkspaceBranch,
  memorySeverityClass,
  shortProviderModelLabel,
  titlesEquivalentForUi
} from './data/view-helpers'
import {
  doneHistoryItemToDrawerItem,
  filterDoneHistoryItems
} from './data/done-history'
import {
  buildPrCiContext,
  classifyItemPrCi,
  countPrCiFilters,
  matchesPrCiFilter,
  prChecksUrlFor
} from './data/pr-ci-filters'
import {
  getPanelStrings,
  translatePanelDomToEnglish,
  translateUiTextToEnglish
} from './data/i18n'
import { resolveBotVisualState } from './data/bot-view'
import { BOT_CARD_DRAG_SELECTOR, BOT_DRAG_GRIP_SELECTOR } from './data/bot-drag'
import { agentIconFor } from './data/agent-icons'
import type {
  BotNode,
  DoneHistoryItem,
  PrCiFilter,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerExecution
} from './types'
import { readPanelSource } from './panel-source-helper'
import { readPanelCss } from './panel-css-helper'

const frame = readPanelSource()
const css = readPanelCss()

function readModuleSource(base: string): string {
  const dir = resolve(import.meta.dirname, base)
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.ts'))
    .sort()
  return [
    readFileSync(resolve(import.meta.dirname, `${base}.ts`), 'utf8'),
    ...files.map((name) => readFileSync(resolve(dir, name), 'utf8'))
  ].join('\n')
}

test('Bots do time: controle segmentado ⚡ Por atividade / ⋮⋮ Manual persiste modo e mostra ↺ Resetar só em Manual alterado', () => {
  const botsBlock = frame.slice(frame.indexOf('function botsSection'), frame.indexOf('function render'))
  assert.ok(botsBlock.includes('data-bot-order-mode="activity"'))
  assert.ok(botsBlock.includes('data-bot-order-mode="manual"'))
  assert.ok(botsBlock.includes('⚡ Atividade'))
  assert.ok(botsBlock.includes('⋮⋮ Manual'))
  assert.ok(botsBlock.includes("aria-pressed=\"${botOrderMode === 'activity' ? 'true' : 'false'}\""))
  assert.ok(botsBlock.includes("aria-pressed=\"${botOrderMode === 'manual' ? 'true' : 'false'}\""))
  assert.ok(botsBlock.includes('shouldShowResetBotOrder(botOrderMode, snap.bots, customBotOrder)'))
  assert.ok(botsBlock.includes('resetOrderVisible'))
  assert.ok(botsBlock.includes('↺ Resetar'))
  assert.ok(botsBlock.includes('botCard('))
  assert.ok(botsBlock.includes('ownerDisplayName(snap)'))
  assert.equal(botsBlock.includes('chartScale'), false)
  assert.ok(frame.includes('botOrderMode: loadSavedBotMode()'))
  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"))
  assert.ok(clickBlock.includes('[data-bot-order-mode]'))
  assert.ok(clickBlock.includes('saveBotOrderMode(next)'))
  assert.match(css, /\.bot-order-mode\s*\{[^}]*display:\s*inline-flex;[^}]*border-radius:\s*999px;/s)
  assert.match(css, /\.bot-order-mode-btn\s*\{[^}]*padding:\s*2px 7px;[^}]*font-size:\s*10px;/s)
  assert.match(css, /\.bot-order-mode-btn\.active\s*\{/)
  assert.match(css, /\.bots-grid-mode-activity \.bot-drag-handle\s*\{\s*display:\s*none;\s*\}/s)
  for (const prefix of ['@container cockpit']) {
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    assert.match(
      css,
      new RegExp(
        `${escaped}\\s*\\(max-width:\\s*440px\\)\\s*\\{[\\s\\S]*?\\.bot-order-mode-btn\\s*\\{[^}]*padding:\\s*2px 5px;[^}]*font-size:\\s*9\\.5px;`,
        's'
      )
    )
  }
})

test('Drag: grip ⋮⋮ só é renderizado e armado no modo Manual; Por atividade bloqueia arm e dragstart', () => {
  const cardBlock = frame.slice(frame.indexOf('function botCard'), frame.indexOf('function orderedBotsForDisplay'))
  assert.ok(cardBlock.includes('allowDrag ?'))
  assert.ok(cardBlock.includes('class="bot-drag-handle"'))
  assert.ok(cardBlock.includes(": ''"))
  const dragArmBlock = frame.slice(frame.indexOf('function updateDragOriginAndArm'), frame.indexOf('function clearDragClasses'))
  assert.ok(dragArmBlock.includes("botOrderMode !== 'manual'"))
  assert.ok(dragArmBlock.includes("armBotCardFromTarget(event.target, botOrderMode !== 'manual')"))
  const dragStartBlock = frame.slice(frame.indexOf("root.addEventListener('dragstart'"), frame.indexOf("root.addEventListener('dragover'"))
  assert.ok(dragStartBlock.includes("botOrderMode !== 'manual'"))
  assert.ok(dragStartBlock.includes('event.preventDefault()'))
  const dropBlock = frame.slice(frame.indexOf("root.addEventListener('drop'"), frame.indexOf("root.addEventListener('dragend'"))
  assert.ok(dropBlock.includes("if (botOrderMode !== 'manual')"))
  assert.ok(dropBlock.includes('resetBotCardDraggable()'))
  const dragSource = readFileSync(resolve(import.meta.dirname, 'data/bot-drag.ts'), 'utf8')
  assert.ok(dragSource.includes('armBotCardFromTarget(target: unknown, blocked = false)'))
})

test('Anti-pulo: hover no grid pausa reordenação no modo Por atividade e saída aplica ordem acumulada', () => {
  assert.ok(frame.includes('botsGridHovered: false'))
  assert.ok(frame.includes('frozenBotOrderIds: string[] | null'))
  const helpers = frame.slice(frame.indexOf('function orderedBotsForDisplay'), frame.indexOf('function botsSection')) + '\n' + frame.slice(frame.indexOf('function handleBotsGridEnter'), frame.indexOf('function render(): void'))
  assert.ok(helpers.includes("botOrderMode === 'activity' && botsGridHovered ? frozenBotOrderIds : null"))
  assert.ok(helpers.includes('resolveDisplayedBots(snap.bots, snap.items, customBotOrder, botOrderMode, frozen)'))
  assert.ok(helpers.includes('botsGridHovered = true'))
  assert.ok(helpers.includes('botsGridHovered = false'))
  assert.ok(helpers.includes('frozenBotOrderIds = currentDisplayedBotIds()'))
  assert.ok(helpers.includes('frozenBotOrderIds = null'))
  assert.ok(helpers.includes("grid.addEventListener('mouseenter', handleBotsGridEnter)"))
  assert.ok(helpers.includes("grid.addEventListener('pointerenter', handleBotsGridEnter)"))
  assert.ok(helpers.includes("grid.addEventListener('mouseleave', handleBotsGridLeave)"))
  assert.ok(helpers.includes("grid.addEventListener('pointerleave', handleBotsGridLeave)"))
  assert.ok(helpers.includes("if (botOrderMode === 'activity' && hadFrozen) render()"))
  const renderBlock = frame.slice(frame.indexOf('function render()'), frame.indexOf('type InspectorIconName'))
  assert.ok(renderBlock.includes('bindBotsGridHover()'))
})

test('Barra superior .tac-bar pa-top-wrap sem botão 🏠 Bots nem ↻, preservando Team Flow, HUD Local/SSH, chip RAM e gavetas', () => {
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  const barStart = topBlock.indexOf('<div class="tac-bar pa-top-wrap">')
  assert.ok(barStart >= 0)
  const barBlock = topBlock.slice(barStart)
  assert.equal(barBlock.includes('data-home-bots'), false)
  assert.equal(barBlock.includes('🏠 Bots'), false)
  assert.equal(barBlock.includes('home-back'), false)
  assert.equal(barBlock.includes('data-refresh="1"'), false)
  assert.equal(barBlock.includes('>↻</button>'), false)
  assert.ok(barBlock.includes('<span class="live-dot pa-live-dot"></span>'))
  assert.ok(barBlock.includes('<span class="tac-title">Team Flow</span>'))
  assert.ok(barBlock.includes('class="tac-row tac-row-1 pa-top"'))
  assert.ok(barBlock.includes('class="tac-row tac-row-2 open pa-filterbar"'))
  for (const key of ['needs', 'working', 'waiting', 'local', 'ssh']) {
    assert.ok(barBlock.includes(`chip('${key}'`))
  }
  assert.ok(barBlock.includes('${sysChip(snap)}'))
  assert.ok(barBlock.includes('${filtersDrawerButton}'))
  assert.ok(barBlock.includes('${esteiraDrawerButton}'))
  assert.ok(topBlock.includes('data-toggle-filters="1"'))
  assert.ok(topBlock.includes('data-toggle-esteira="1"'))
  assert.ok(topBlock.includes('str.filtersDrawerLabel'))
  assert.ok(topBlock.includes('str.esteiraDrawerLabel'))
  assert.ok(barBlock.includes('data-header-needs-slot'))
  assert.equal(barBlock.includes('class="tac-chips"'), false)
})

test('Polimento 1: nome do worker não encolhe e só o título truncado usa ellipsis', () => {
  assert.match(css, /\.thread-worker-name\s*\{[^}]*white-space:\s*nowrap;[^}]*flex:\s*0 0 auto;/s)
  assert.match(css, /\.thread-title\s*\{[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;/s)
  assert.match(css, /\.thread-copy-id\s*\{[^}]*flex:\s*0 0 auto;/s)
  assert.equal(/\.thread-item-(task|open|ref|title)\b/.test(css), false)
  assert.equal(/\.thread-exec-(meta|id)\b/.test(css), false)
})

test('Bots do time e Dono: modelo real só aparece quando confirmado e motor real vem de rawAgent', () => {
  const realStart = frame.indexOf('function realBotModelText')
  const realEnd = frame.indexOf('function botEngineTitle')
  const realBlock = frame.slice(realStart, realEnd)
  assert.ok(realBlock.includes("bot.modelStatus === 'unspecified'"))
  assert.ok(realBlock.includes('return null'))
  assert.ok(realBlock.includes('modelo\\s+n[ãa]o\\s+especificad'))
  const botModelStart = frame.indexOf('function botModelPill')
  const botModelEnd = frame.indexOf('function statusPill')
  const botModelBlock = frame.slice(botModelStart, botModelEnd)
  assert.ok(botModelBlock.includes('const model = realBotModelText(bot)'))
  assert.ok(botModelBlock.includes("if (!model) return ''"))
  assert.ok(botModelBlock.includes('class="pill bot-model model'))
  assert.ok(botModelBlock.includes('is-default'))
  assert.equal(botModelBlock.includes('model-nonstandard'), false)
  assert.ok(botModelBlock.includes('bot.effort'))
  assert.equal(botModelBlock.includes('launchEffort'), false)
  const cardStart = frame.indexOf('function botCard(')
  const cardEnd = frame.indexOf('function orderedBotsForDisplay')
  const cardBlock = frame.slice(cardStart, cardEnd)
  assert.ok(cardBlock.includes('const providerBadge = botProviderBadgeHtml(bot)'))
  assert.ok(cardBlock.includes('const effortPill = botEffortPill(bot)'))
  assert.ok(cardBlock.includes('${providerBadge}${effortPill}'))
  assert.ok(cardBlock.indexOf('${providerBadge}') < cardBlock.indexOf('${effortPill}'))
  assert.ok(cardBlock.indexOf('${hostBadge}') > 0)
  assert.ok(cardBlock.indexOf('${hostBadge}') < cardBlock.indexOf('<div class="bot-chips bot-meta-row">'))
  assert.equal(cardBlock.includes('engineShortPill(bot)'), false)
  assert.equal(cardBlock.includes('botModelPill(bot)'), false)
  const ownerStart = frame.indexOf('function ownerDisplayHtml')
  const ownerEnd = frame.indexOf('function sessionValueHtml')
  const ownerBlock = frame.slice(ownerStart, ownerEnd)
  assert.ok(ownerBlock.includes('const modelText = realBotModelText(bot)'))
  assert.ok(ownerBlock.includes('class="owner-model is-default"'))
  assert.equal(ownerBlock.includes("bot.modelStatus === 'nonstandard'"), false)
  assert.equal(ownerBlock.includes('model-nonstandard'), false)
  assert.ok(ownerBlock.includes('${modelHtml}'))
  assert.ok(ownerBlock.includes('bot.effort'))
  assert.equal(ownerBlock.includes('launchEffort'), false)
  assert.ok(ownerBlock.includes('rawEngine'))
  assert.ok(ownerBlock.includes('${engineIconTag(bot.agent)}${esc(engineLabel(bot.agent))}'))
  const helpers = readModuleSource('data/view-helpers')
  const agentIcons = readFileSync(resolve(import.meta.dirname, 'data/agent-icons.ts'), 'utf8')
  assert.ok(helpers.includes("if (!value || value === 'other' || value === 'motor') return 'Motor'"))
  assert.ok(helpers.includes("value.startsWith('claude')"))
  assert.ok(helpers.includes("value.startsWith('codex')"))
  assert.ok(agentIcons.includes('openclaude.png'))
  assert.ok(agentIcons.includes('copilot.png'))
  assert.ok(agentIcons.includes('cursor.png'))
  assert.ok(agentIcons.includes('gemini.png'))
  assert.ok(css.includes('.owner-model'))
  assert.equal(css.includes('model-nonstandard'), false)
  assert.ok(css.includes('--tf-needs'))
  const shortStart = frame.indexOf('function engineShortPill')
  const shortEnd = frame.indexOf('function statusPill')
  const shortBlock = frame.slice(shortStart, shortEnd)
  assert.equal(shortBlock.includes('modelo não especificado'), false)
  assert.equal(shortBlock.includes('gemini-4-hydrogen'), false)
})

test('Polimento 2: worker (!isSession) exibe título legível, modelo curto sem provider, ferramenta no cabeçalho e worker amigável copiável', () => {
  const threadBlock = frame.slice(frame.indexOf('function workerThread'), frame.indexOf('function botCountSummary'))
  assert.ok(threadBlock.includes("const isSession = worker.kind === 'session'"))
  assert.ok(threadBlock.includes('const workerFallbackTitle = workerReadableTitle(worker)'))
  assert.ok(threadBlock.includes('stripRedundantItemTitlePrefix(workerFallbackTitle, workerTitleItemNumber)'))
  assert.ok(threadBlock.includes('esc(workerTitle)'))
  assert.ok(threadBlock.includes('workerTitleFullRaw'))
  assert.ok(threadBlock.includes('· ${worker.dispatchId}'))
  assert.equal(threadBlock.includes('💬 ${esc(worker.title ?? \'Sessão viva\')}'), false)
  assert.ok(threadBlock.includes('resolveChatOrigin('))
  assert.ok(threadBlock.includes("const sessionTitleRaw = worker.title ?? worker.fullTitle ?? 'Sessão viva'"))
  assert.ok(threadBlock.includes('thread-row-3'))
  assert.ok(threadBlock.includes('thread-head-tool'))
  assert.ok(threadBlock.includes('const headToolHtml ='))
  assert.ok(threadBlock.includes('!isSession && hasTool'))
  assert.ok(threadBlock.includes('toolPillHtml(worker.toolName, worker.toolInput, worker.fullToolText)'))
  assert.ok(threadBlock.includes('isSession && hasTool'))
  assert.ok(threadBlock.includes('friendlyWorkerLabel(worker, ordinals'))
  assert.ok(threadBlock.includes('copyableWorkerDispatchId(worker.dispatchId)'))
  assert.ok(threadBlock.includes('data-copy-dispatch-id="${esc(copyableDispatchId)}"'))
  assert.ok(threadBlock.includes('title="${esc(technicalCopyTitle)}"'))
  assert.equal(threadBlock.includes('const execMetaLine = !isSession'), false)
  assert.equal(threadBlock.includes('<span class="k">Execução</span>'), false)
  assert.equal(threadBlock.includes('class="thread-exec-id"'), false)
  assert.equal(threadBlock.includes('data-toggle-thread="${esc(worker.dispatchId)}"'), false)
  assert.ok(threadBlock.includes('${chatChildrenHtml}'))
  assert.ok(frame.includes('data-toggle-thread-chart="${esc(worker.dispatchId)}"'))
  const displayBlock = frame.slice(frame.indexOf('function workerModelDisplay'), frame.indexOf('function workerModelHtml'))
  assert.ok(displayBlock.includes('isHomeSession(worker) ? compact : shortModelName(compact) || compact'))
  assert.ok(displayBlock.includes('shortModelName(fallbackCompact)'))
  assert.equal(displayBlock.includes('⚠'), false)
  assert.equal(displayBlock.includes("status === 'nonstandard'"), false)
  assert.ok(displayBlock.includes("className: 'is-default'"))
  assert.ok(displayBlock.includes('worker.modelLabel'))
  assert.equal(css.includes('.thread-subline'), false)
  assert.match(
    css,
    /\.thread-row-3 \.thread-model-group\s*\{[^}]*flex:\s*0 1 auto;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;/s
  )
  assert.match(
    css,
    /\.thread-head-tool\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/s
  )
  assert.ok(css.includes('.thread-copy-id'))
  assert.ok(css.includes('.thread-worker-name'))
})

test('Polimento 3: título fica só no topo do subcard (linha Tarefa removida em todos os casos)', () => {
  const threadBlock = frame.slice(frame.indexOf('function workerThread'), frame.indexOf('function botCountSummary'))
  assert.equal(threadBlock.includes('Tarefa</span>'), false)
  assert.equal(threadBlock.includes('taskLine'), false)
  assert.equal(threadBlock.includes('taskIsDistinct'), false)
  const linked = 'Team Flow Cockpit: ler avatares reais dos bots remotos do Remote via SSH'
  const task = 'Team Flow Cockpit: avatares reais de bots remotos via SSH'
  assert.equal(titlesEquivalentForUi(linked, task), true)
  assert.equal(titlesEquivalentForUi(linked, 'Corrigir upload de imagens no Drawer'), false)
})

test('Polimento 4: badge .thread-state compacto do worker mantém ● + tempo relativo, verbo responsivo e title completo', () => {
  const threadBlock = frame.slice(frame.indexOf('function workerThread'), frame.indexOf('function botCountSummary'))
  assert.ok(threadBlock.includes('● <span class="thread-state-verb">${esc(threadStatusLabel(worker))} · </span>'))
  assert.ok(threadBlock.includes('title="${esc(stateTitle)}"'))
  assert.ok(threadBlock.includes('data-relative-kind="elapsed"'))
  assert.ok(threadBlock.includes('`● ${esc(threadStatusLabel(worker))}`'))
  assert.match(css, /\.thread-state\s*\{[^}]*white-space:\s*nowrap;[^}]*flex:\s*0 0 auto;/s)
  assert.match(css, /\.thread-state-verb\s*\{\s*display:\s*none;\s*\}/s)
  assert.match(css, /\.bot-card\s*\{[^}]*container-type:\s*inline-size;[^}]*container-name:\s*botcard;/s)
  assert.match(
    css,
    /@container\s+botcard\s+\(min-width:\s*520px\)\s*\{\s*\.thread-state-verb\s*\{\s*display:\s*inline;\s*\}\s*\}/s
  )
  assert.equal(
    /@container\s+cockpit\s+\(min-width:\s*720px\)\s*\{\s*\.thread-state-verb/s.test(css),
    false
  )
})

test('UI genérica pt-BR: pendências/pedido/pergunta e medição remota condicional sem dados fixos', () => {
  assert.ok(frame.includes("return snap.ownerName?.trim() || 'você'"))
  assert.equal(frame.includes('function humanGate'), false)
  assert.equal(frame.includes('Pendências que dependem de'), false)
  assert.equal(frame.includes('class="human-gate"'), false)
  assert.equal(frame.includes('class="gate-card"'), false)
  assert.ok(frame.includes('function headerNeedsButtonHtml'))
  assert.ok(frame.includes("return 'Descrição · Pedido direto'"))
  assert.ok(frame.includes('Pergunta para você'))
  assert.ok(frame.includes('Medir Orca & ${remoteName}'))
  assert.ok(frame.includes("'Sem ambiente remoto configurado — somente host local'"))
  assert.ok(css.includes('--tf-host-remote'))
  assert.ok(css.includes('.tac-chip.host-remote'))
})

test('Fase 3 B4B: Silenciar 30m/Reativar alertas só aparece com opt-in ativo e chama action:alerts-snooze', () => {
  assert.ok(frame.includes('const alertsState = snap.alertsState'))
  assert.ok(
    frame.includes("if (!alertsState || (!alertsState.failureOptIn && !alertsState.staleOptIn)) return ''")
  )
  assert.ok(frame.includes('alertsState.snoozedUntilMs != null && alertsState.snoozedUntilMs > Date.now()'))
  assert.ok(frame.includes('data-alerts-snooze="30"'))
  assert.ok(frame.includes('data-alerts-snooze="0"'))
  assert.ok(frame.includes('str.alertsSnooze30m'))
  assert.ok(frame.includes('str.alertsResume'))
  const snoozeBlock = frame.slice(
    frame.indexOf('async function snoozeAlerts'),
    frame.indexOf('function closeTerminalPeek')
  )
  assert.ok(snoozeBlock.includes("orca.plugin.request('action:alerts-snooze', { minutes })"))
  assert.ok(snoozeBlock.includes('snapshot.alertsState.snoozedUntilMs = result?.snoozedUntilMs ?? null'))
  assert.ok(snoozeBlock.includes('render()'))
  const clickBlock = frame.slice(
    frame.indexOf("root.addEventListener('click'"),
    frame.indexOf('function emptyMemorySide')
  )
  assert.ok(clickBlock.includes('target.dataset.alertsSnooze !== undefined'))
  assert.ok(clickBlock.includes('void snoozeAlerts('))
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  const actionsStart = topBlock.indexOf('<div class="pa-hud tac-actions">')
  assert.ok(actionsStart >= 0)
  const actionsEnd = topBlock.indexOf("${sysPopoverOpen ? sysPopoverHtml(snap) : ''}", actionsStart)
  const actionsBlock = topBlock.slice(actionsStart, actionsEnd)
  assert.equal(actionsBlock.includes('alerts-snooze'), false)
  assert.equal(actionsBlock.includes('data-alerts-snooze'), false)
  assert.ok(topBlock.includes('${alertsSnoozeControlHtml(snap, str)}'))
})

test('Fase 3 B4B regressão: zero alertas de modelo, zero Exportar MD e drawer de finalizado sem exportação', () => {
  assert.equal(frame.includes('model-nonstandard'), false)
  assert.equal(frame.includes('model-unspecified'), false)
  assert.equal(frame.includes('botHasModelAttention'), false)
  assert.equal(frame.includes('engineModelStatusClass'), false)
  assert.equal(frame.includes("status === 'nonstandard'"), false)
  assert.equal(frame.includes('is-warn'), false)
  const displayBlock = frame.slice(
    frame.indexOf('function workerModelDisplay'),
    frame.indexOf('function workerModelHtml')
  )
  assert.equal(displayBlock.includes('⚠'), false)
  assert.equal(displayBlock.includes('is-warn'), false)
  assert.ok(displayBlock.includes("className: 'is-default'"))
  assert.equal(css.includes('model-nonstandard'), false)
  assert.equal(css.includes('.thread-model.is-warn'), false)
  assert.equal(frame.includes('Exportar MD'), false)
  assert.equal(frame.includes('data-export-item'), false)
  assert.equal(frame.includes('buildItemDossierMarkdown'), false)
  assert.equal(frame.includes('exportItemDossier'), false)
  const renderDrawerBlock = frame.slice(
    frame.indexOf('function renderDrawer'),
    frame.indexOf('function closeDrawer')
  )
  assert.equal(renderDrawerBlock.includes('Exportar MD'), false)
  assert.equal(renderDrawerBlock.includes('exportMd'), false)
  const historyBlock = frame.slice(
    frame.indexOf('function doneHistoryPanelHtml'),
    frame.indexOf('function relativeAgo')
  )
  assert.equal(historyBlock.includes('Exportar MD'), false)
  assert.equal(historyBlock.includes('exportMd'), false)
  assert.ok(historyBlock.includes('doneHistoryRowHtml'))
})

test('Finalizados: botão Atualizar gira apenas o glifo ↻ dentro de .refresh-glyph', () => {
  const panelBlock = frame.slice(
    frame.indexOf('function doneHistoryPanelHtml'),
    frame.indexOf('function pipeline(')
  )
  assert.ok(
    panelBlock.includes(
      "class=\"fbtn history-refresh${doneHistoryLoading ? ' spinning' : ''}\""
    )
  )
  assert.ok(
    panelBlock.includes('<span class="refresh-glyph" aria-hidden="true">↻</span> ${esc(str.refreshButton)}')
  )
  assert.match(css, /\.fbtn\.history-refresh \.refresh-glyph\s*\{\s*display:\s*inline-block;\s*\}/s)
  assert.match(
    css,
    /\.fbtn\.history-refresh\.spinning \.refresh-glyph\s*\{[^}]*animation:\s*tf-spin 1s linear infinite;/s
  )
  assert.equal(/\.fbtn\.history-refresh\.spinning\s*\{/.test(css), false)
})

test('Drawer de Finalizados exibe todas as seções reais sem bloqueios doneItem e com sessão real', () => {
  const drawerBlock = frame.slice(
    frame.indexOf('function renderDrawer'),
    frame.indexOf('function closeDrawer')
  )
  assert.equal(drawerBlock.includes("doneItem ? '' :"), false)
  assert.equal(/doneItem\s*\?\s*''\s*:/.test(drawerBlock), false)
  assert.ok(drawerBlock.includes('drawerDoneBlockHtml('))
  assert.ok(drawerBlock.includes('descriptionBlock('))
  assert.ok(drawerBlock.includes('descriptionHeading(item)'))
  assert.ok(drawerBlock.includes('${drawerExecutions(item, bot, freshInsights)}'))
  assert.ok(drawerBlock.includes('doneItem && doneCloseNote'))
  assert.ok(drawerBlock.includes('drawerParticipantsHtml(item, bot, str, ownerValue, sessionValue, freshInsights)'))
  assert.ok(drawerBlock.includes('drawerFooter(item, str)'))
  for (const piece of [
    'drawerStageStepperHtml(item, str)',
    'drawerMetaCell(',
    'str.drawerMetaLabel',
    'str.drawerTimeLabel',
    'str.drawerTokensLabel',
    'str.drawerPrLabel',
    'str.drawerParticipantsLabel',
    'drawerStageStepperHtml',
    'itemTimeValueHtml(item)',
    'itemTokensValueHtml(item)'
  ]) {
    assert.ok(drawerBlock.includes(piece), `drawer deveria incluir ${piece}`)
  }
  assert.ok(drawerBlock.includes('drawerDoneBlockHtml('));
  assert.ok(drawerBlock.includes('str.closeNoteLabel'))
  assert.ok(drawerBlock.includes('descriptionHeading(item)'))

  const sessionHelper = frame.slice(
    frame.indexOf('function sessionValueHtml'),
    frame.indexOf('/** Ícone do nó do Grafo')
  )
  assert.ok(sessionHelper.includes("item.chatIsHome !== false ? 'Home Chat' : 'Chat dedicado'"))
  assert.ok(sessionHelper.includes("const title = (item.chatTitle ?? '').trim()"))
  assert.ok(sessionHelper.includes('const friendly = title || fallbackLabel'))

  const execBlock = frame.slice(
    frame.indexOf('function drawerExecutionRow'),
    frame.indexOf('function dispatchNodeFor')
  )
  assert.ok(execBlock.includes('function executionCountsLabel'))
  assert.ok(execBlock.includes('function executionHeadHtml'))
  assert.ok(execBlock.includes('executionHeadHtml({ workers: executionCount, principal: principalCount, handoffs: handoffCount })'))
  assert.ok(execBlock.includes('const executionCount = visibleFallbackIds.length + nestedWorkerCount'))
  const footerBlock = frame.slice(
    frame.indexOf('function drawerFooter'),
    frame.indexOf('function dispatchNodeFor')
  )
  assert.ok(footerBlock.includes('formatDrawerFooterStamps(item.createdAtMs, stampAtMs, relativeNow())'))
  assert.ok(footerBlock.includes('item.lastActivityAtMs ?? item.updatedAtMs'))
  assert.ok(footerBlock.includes('orca orchestration worker-show --dispatch ${dispatchId}'))
  assert.ok(footerBlock.includes('strings.drawerCopySummary'))
  assert.ok(footerBlock.includes('strings.drawerFooterDone'))
  assert.ok(footerBlock.includes('strings.drawerFooterClosed'))
  assert.equal(footerBlock.includes('Copiar worker-show'), false)
  const rowBlock = frame.slice(
    frame.indexOf('function doneHistoryRowHtml'),
    frame.indexOf('function doneHistoryPanelHtml')
  )
  assert.ok(rowBlock.includes('done-row-repo'))
  assert.ok(rowBlock.includes('pr-pill'))
  assert.ok(rowBlock.includes('done-outcome'))
  assert.ok(rowBlock.includes('done-row-note'))
  assert.ok(rowBlock.includes('formatBrasiliaShortDateTime(timestampMs)'))
  assert.ok(rowBlock.includes('formatBrasiliaDateTime(timestampMs)'))
  assert.ok(rowBlock.includes('doneHistoryItemToDrawerItem(item, snap.bots)'))
})

test('Drawer de Finalizados evita duplicar closeNote em Descrição quando não há descrição real', () => {
  const drawerBlock = frame.slice(
    frame.indexOf('function renderDrawer'),
    frame.indexOf('function closeDrawer')
  )
  assert.match(
    drawerBlock,
    /const hasRealDoneDescription = Boolean\(\s*\(doneItem\?\.fullDescription \?\? doneItem\?\.description \?\? ''\)\.trim\(\)\s*\)/
  )
  assert.match(
    drawerBlock,
    /descriptionBlock\(\s*doneItem && !hasRealDoneDescription && doneCloseNote\s*\?\s*undefined\s*:\s*item\.fullDescription \?\? item\.description/s
  )
  assert.ok(drawerBlock.includes('doneItem && doneCloseNote'))
  assert.ok(drawerBlock.includes('done-close-note'))
  assert.ok(drawerBlock.includes('str.closeNoteLabel'))
  assert.ok(drawerBlock.includes(': item.fullDescription ?? item.description'))
  assert.ok(drawerBlock.includes('? undefined'))
})

test('Modelo no card/linha: estado nulo fica neutro/oculto e só exibe model confirmado', () => {
  const realBlock = frame.slice(
    frame.indexOf('function realBotModelText'),
    frame.indexOf('function botEngineTitle')
  )
  assert.ok(realBlock.includes("bot.modelStatus === 'unspecified'"))
  assert.ok(realBlock.includes('return null'))
  const botPill = frame.slice(
    frame.indexOf('function botModelPill'),
    frame.indexOf('function statusPill')
  )
  assert.ok(botPill.includes("if (!model) return ''"))
  const displayBlock = frame.slice(
    frame.indexOf('function workerModelDisplay'),
    frame.indexOf('function workerModelHtml')
  )
  assert.ok(
    displayBlock.includes(
      "const compact = status === 'unspecified' ? '' : compactModelLabel(worker.modelLabel)"
    )
  )
  assert.ok(displayBlock.includes('if (!compact)'))
  assert.ok(displayBlock.includes("text: 'opencode · padrão'"))
  assert.ok(displayBlock.includes("text: 'antigravity · padrão'"))
  assert.equal(displayBlock.includes('worker.modelLabel ||'), false)
})

test('Finalizados: barra de filtros mantém apenas janelas 12h, 24h e 7d sem 30d/Todos', () => {
  const panelBlock = frame.slice(
    frame.indexOf('function doneHistoryPanelHtml'),
    frame.indexOf('function pipeline(')
  )
  const toolbarBlock = panelBlock.slice(
    panelBlock.indexOf('<div class="history-toolbar"'),
    panelBlock.indexOf('${refreshButton}')
  )
  assert.ok(panelBlock.includes('str.historyWindow12h'))
  assert.ok(panelBlock.includes('str.historyWindow24h'))
  assert.ok(panelBlock.includes('str.historyWindow7d'))
  assert.ok(panelBlock.includes('data-history-window="${option.key}"'))
  assert.ok(toolbarBlock.includes('${windowButtons}'))
  assert.equal(toolbarBlock.includes('historyWindow30d'), false)
  assert.equal(toolbarBlock.includes('historyWindowAll'), false)
  assert.equal(toolbarBlock.includes('data-history-window="30d"'), false)
  assert.equal(toolbarBlock.includes('data-history-window="all"'), false)
  assert.equal(toolbarBlock.includes('data-history-outcome="all"'), false)
  const clickBlock = frame.slice(
    frame.indexOf("root.addEventListener('click'"),
    frame.indexOf('function emptyMemorySide')
  )
  assert.ok(clickBlock.includes('normalizeDoneHistoryWindow(target.dataset.historyWindow)'))
  assert.ok(clickBlock.includes('const nextOutcome = target.dataset.historyOutcome as DoneHistoryOutcome'))
  assert.ok(clickBlock.includes("doneHistoryOutcome = doneHistoryOutcome === nextOutcome ? 'all' : nextOutcome"))
})
