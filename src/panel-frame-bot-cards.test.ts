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

test('modelo real aparece visível no subtítulo mono da thread e no card do bot em tom neutro, sem alerta de modelo', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('${workerModelHtml(worker)}'))
  const displayStart = frame.indexOf('function workerModelDisplay')
  const displayEnd = frame.indexOf('function workerModelHtml')
  const displayBlock = frame.slice(displayStart, displayEnd)
  assert.ok(displayBlock.includes('antigravity · padrão'))
  assert.ok(displayBlock.includes('opencode · padrão'))
  assert.equal(displayBlock.includes('⚠'), false)
  assert.equal(displayBlock.includes('is-warn'), false)
  assert.equal(displayBlock.includes("status === 'nonstandard'"), false)
  assert.ok(displayBlock.includes("className: 'is-default'"))
  assert.ok(frame.includes('function compactModelLabel'))
  assert.equal(frame.includes('function modelPill('), false)
  assert.equal(frame.includes('model-nonstandard'), false)
  assert.equal(frame.includes('model-unspecified'), false)
  const shortPillStart = frame.indexOf('function engineShortPill')
  const shortPillEnd = frame.indexOf('function botModelPill')
  const shortPillBlock = frame.slice(shortPillStart, shortPillEnd)
  assert.ok(shortPillBlock.includes('class="pill sym"'))
  assert.ok(shortPillBlock.includes('agentIconFor(raw || bot.agent)'))
  assert.ok(shortPillBlock.includes('sym-fallback'))
  assert.equal(shortPillBlock.includes('esc(engineLabel(bot.agent))'), false)
  assert.equal(shortPillBlock.includes('modelo não especificado'), false)
  assert.equal(css.includes('.pill.model-nonstandard'), false)
  assert.equal(css.includes('.pill.model-unspecified'), false)
  const reader = readFileSync(resolve(import.meta.dirname, 'data/bot-fs-reader.ts'), 'utf8')
  assert.equal(reader.includes('DeepSeek V4.1 Flash'), false)
  assert.equal(frame.includes('OpenCode · DeepSeek'), false)
  assert.ok(frame.includes('bot.modelLabel'))
  assert.ok(frame.includes('worker.modelStatus'))
  assert.ok(frame.includes('bot.modelStatus'))
})

test('Proposta 3: borda esquerda colorida de estado no card do bot', () => {
  assert.ok(css.includes('border-left: 3px solid var(--tf-border);'))
  assert.ok(css.includes('.bot-card.bot-state-work { border-left-color: var(--tf-work, #22c55e); }'))
  assert.ok(css.includes('.bot-card.bot-state-wait { border-left-color: var(--tf-wait, #38bdf8); }'))
  assert.ok(css.includes('.bot-card.bot-state-needs { border-left-color: var(--tf-needs, #f59e0b); }'))
  assert.ok(css.includes('.bot-card.bot-state-blocked { border-left-color: var(--tf-error, #ef4444); }'))
  assert.ok(css.includes('--tf-work: #22c55e;'))
  assert.ok(css.includes('--tf-wait: #38bdf8;'))
  assert.ok(css.includes('--tf-needs: #f59e0b;'))
  assert.ok(css.includes('--tf-error: #ef4444;'))
  assert.ok(frame.includes('class="bot-card pa-row bot-row-precision bot-state-${cardTone}'))
  assert.ok(frame.includes('function botVisualStateFor'))
  assert.ok(frame.includes('resolveBotVisualState(bot'))
  assert.equal(frame.includes('function botHasModelAttention'), false)
  assert.equal(frame.includes('botHasModelAttention'), false)
  const botViewSource = readFileSync(resolve(import.meta.dirname, 'data/bot-view.ts'), 'utf8')
  const toneBlock = botViewSource.slice(
    botViewSource.indexOf('export function resolveBotVisualState'),
    botViewSource.indexOf('export function isBotWaitingReview')
  )
  assert.ok(toneBlock.includes('bot.needsYouCount > 0'))
  assert.equal(toneBlock.includes('modelStatus'), false)
  assert.equal(frame.includes("worker.modelStatus === 'nonstandard'"), false)
})

test('Proposta 3: cabeçalho do bot com nome clicável para Home, grip no topo e chips curtos', () => {
  const cardStart = frame.indexOf('function botCard')
  const cardEnd = frame.indexOf('function orderedBotsForDisplay')
  const cardBlock = frame.slice(cardStart, cardEnd)
  assert.ok(cardBlock.includes('<div class="bot-head pa-row-main">'))
  assert.ok(cardBlock.includes('<div class="bot-head-text pa-name-wrap"'))
  assert.ok(cardBlock.includes('const nameButton = botHomeNameButton(bot, session)'))
  assert.ok(cardBlock.includes('${nameButton}'))
  assert.equal(cardBlock.includes('${openButton}'), false)
  assert.equal(cardBlock.includes('Home ↗'), false)
  assert.ok(cardBlock.includes('class="bot-drag-handle"'))
  assert.ok(cardBlock.indexOf('const nameButton = botHomeNameButton') < cardBlock.indexOf('class="bot-drag-handle"'))
  assert.ok(cardBlock.includes('<div class="bot-chips bot-meta-row">'))
  assert.ok(cardBlock.indexOf('botProviderBadgeHtml(bot)') < cardBlock.indexOf('botHostBadgeHtml(bot)'))
  assert.equal(cardBlock.includes('${linked}'), false)
  assert.equal(cardBlock.includes('bot-linked'), false)
  assert.equal(cardBlock.includes('GitHub'), false)
  assert.ok(cardBlock.includes('filtro ativo'))
  assert.equal(cardBlock.includes('● Sessão'), false)
  assert.equal(cardBlock.includes('bot-summary-pill'), false)
  assert.ok(frame.includes('function botSubtitle'))
  assert.ok(frame.includes('return counts ? `${bot.roleLabel} · ${counts}` : bot.roleLabel'))
  assert.ok(css.includes('.bot-chips'))
  assert.equal(css.includes('.bot-home { margin-left: auto;'), false)
  assert.ok(css.includes('.bot-home-name'))
})

test('Item 150: nome do bot abre a Home e topo direito sem GitHub/Home ↗', () => {
  const compactBlock = frame.slice(frame.indexOf('function botCompactCard'), frame.indexOf('function botCard('))
  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('function orderedBotsForDisplay'))
  assert.ok(compactBlock.includes('botHomeNameButton(bot, session)'))
  assert.ok(compactBlock.includes('${nameButton}'))
  assert.ok(compactBlock.includes('data-toggle-idle-bot="${esc(bot.id)}"'))
  assert.equal(compactBlock.includes('Home ↗'), false)
  assert.equal(compactBlock.includes('mini-btn bot-home'), false)
  assert.equal(compactBlock.includes('bot-linked'), false)
  assert.equal(cardBlock.includes('Home ↗'), false)
  assert.equal(cardBlock.includes('bot-linked'), false)
  const helperBlock = frame.slice(frame.indexOf('function botHomeOpenDataAttrs'), frame.indexOf('function botCompactCard'))
  assert.equal(helperBlock.includes('data-select-bot'), false)
  assert.ok(helperBlock.includes('`data-open-bot="${esc(bot.id)}"`'))
  assert.ok(frame.includes('`data-open-bot="${esc(bot.id)}"`'))
  assert.ok(frame.includes('`data-bot-name="${esc(bot.name)}"`'))
  assert.ok(frame.includes('`data-bot-folder="${esc(bot.folder)}"`'))
  assert.equal(translateUiTextToEnglish('Abrir Home de Bot X'), 'Open Bot X Home')
  const enAttrs: Record<string, string> = {
    title: 'Abrir Home de Bot X',
    'aria-label': 'Abrir Home de Bot X'
  }
  let translatedSelector = ''
  translatePanelDomToEnglish({
    querySelectorAll: (selector: string) => {
      translatedSelector = selector
      return [
        {
          getAttribute: (name: string) => enAttrs[name] ?? null,
          setAttribute: (name: string, value: string) => {
            enAttrs[name] = value
          }
        }
      ]
    }
  })
  assert.ok(translatedSelector.includes('.bot-home-name'))
  assert.equal(enAttrs.title, 'Open Bot X Home')
  assert.equal(enAttrs['aria-label'], 'Open Bot X Home')
  const i18nSource = readModuleSource('data/i18n')
  assert.ok(i18nSource.includes('.bot-home-name'))
  assert.ok(css.includes('.bot-home-name:focus-visible'))
  const compactCss = /\.bot-compact-row \.bot-home-name\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(compactCss.includes('font-size: 12px;'))
  const nameCss = /(?:^|\n)\.bot-home-name\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(nameCss.includes('background: transparent;'))
  assert.ok(nameCss.includes('font-family: inherit;'))
  assert.equal(css.includes('.bot-linked'), false)
  assert.equal(/\.bot-home\s*\{/.test(css), false)
})

test('Proposta 3: thread com modelo mono abaixo do título, badge estado+tempo e host só quando difere', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('<div class="thread-row thread-row-1">'))
  assert.ok(threadBlock.includes('<div class="thread-row thread-row-2">'))
  assert.ok(threadBlock.includes('<div class="thread-row thread-row-3">'))
  assert.ok(threadBlock.includes('${workerModelHtml(worker)}'))
  assert.ok(threadBlock.includes("${showHost ? hostPill(worker.host, worker.hostDetail, workerHostKind(worker)) : ''}"))
  assert.ok(frame.includes('function workerHostDiffers'))
  assert.ok(threadBlock.includes('● ${esc(threadStatusLabel(worker))}'))
  assert.ok(threadBlock.includes('data-relative-kind="elapsed"'))
  assert.ok(threadBlock.includes('formatBrasiliaDateTime(startedAt)'))
  assert.equal(threadBlock.includes('avatarHtml(worker.parentBotAvatar'), false)
  assert.equal(threadBlock.includes('modelLine'), false)
  assert.equal(threadBlock.includes('modelPill('), false)
  assert.ok(css.includes('.thread-model'))
  assert.equal(css.includes('.thread-model.is-warn'), false)
  assert.ok(css.includes('font-family: var(--tf-mono)'))
})

test('Proposta 3: legenda compacta com Worker #N copiável, worktree e título/clique direto à direita', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('data-dom-key="thread-legend:${esc(worker.dispatchId)}"'))
  assert.ok(threadBlock.includes('class="thread-legend"'))
  assert.ok(threadBlock.includes('thread-worker-name'))
  assert.ok(threadBlock.includes('copyableWorkerDispatchId(worker.dispatchId)'))
  assert.ok(threadBlock.includes('data-copy-dispatch-id="${esc(copyableDispatchId)}"'))
  assert.ok(threadBlock.includes('title="${esc(technicalCopyTitle)}"'))
  assert.ok(threadBlock.includes('🌿 <span class="thread-ws-name">'))
  assert.equal(threadBlock.includes('Workspace:'), false)
  assert.ok(threadBlock.includes('thread-open-arrow'))
  assert.ok(threadBlock.includes('${workspaceAttrs}'))
  for (const attr of ['data-open-workspace', 'data-workspace-identity', 'data-workspace-branch', 'data-workspace-host']) {
    assert.ok(frame.includes(attr))
  }
  assert.equal(threadBlock.includes('data-dom-key="thread-tool:${esc(worker.dispatchId)}"'), false)
  assert.equal(threadBlock.includes('<span class="k">Ferramenta</span>'), false)
  assert.equal(css.includes('.thread-chat-open'), false)
  assert.equal(css.includes('.bot-secondary-chat-open'), false)
  assert.ok(css.includes('justify-content: space-between'))
})

test('Bloco A: ícones oficiais substituem ✦/⚡ nas pills e filtros de motor com CSS alinhado', () => {
  const pillStart = frame.indexOf('function engineIconTag')
  const pillEnd = frame.indexOf('function statusPill')
  const pillBlock = frame.slice(pillStart, pillEnd)
  const agentIcons = readFileSync(resolve(import.meta.dirname, 'data/agent-icons.ts'), 'utf8')
  assert.ok(agentIcons.includes('antigravity.png'))
  assert.ok(agentIcons.includes('opencode.png'))
  assert.ok(pillBlock.includes('agentIconFor(agent)'))
  assert.ok(pillBlock.includes('class="engine-icon"'))
  assert.ok(pillBlock.includes('class="pill sym"'))
  assert.ok(pillBlock.includes('engineIconTag(bot.agent)'))
  assert.ok(frame.includes('${engineIconTag(\'antigravity\')}Antigravity'))
  assert.ok(frame.includes('${engineIconTag(\'opencode\')}OpenCode Go'))
  assert.ok(frame.includes('engineIconTag(rawAgent)'))
  assert.match(css, /\.engine-icon\s*\{[^}]*width:\s*13px;[^}]*height:\s*13px;[^}]*object-fit:\s*contain;/s)
  assert.match(css, /\.pill\s+\.engine-icon\s*\{[^}]*margin-right:\s*0;/s)
})

test('Item 180: card de bot não renderiza bloco Pedido/Retorno/Detalhes abaixo da barra-pai', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('chatParentBarHtml('))
  assert.ok(threadBlock.includes('${chatChildrenHtml}'))
  assert.ok(threadBlock.includes('${chartSlotHtml}'))
  assert.equal(threadBlock.includes('thread-session-toggle'), false)
  assert.equal(threadBlock.includes('thread-session-details'), false)
  assert.equal(threadBlock.includes('thread-session-extra'), false)
  assert.equal(threadBlock.includes('pedido-mail'), false)
  assert.equal(threadBlock.includes('pedido-text'), false)
  assert.equal(threadBlock.includes('data-toggle-thread="${esc(worker.dispatchId)}"'), false)
  assert.equal(threadBlock.includes('agentMailPedidoHtml'), false)
  assert.equal(frame.includes('agentMailPedidoHtml'), false)
  assert.equal(threadBlock.includes('taskLine'), false)
  assert.equal(css.includes('.pedido-mail'), false)
  assert.equal(css.includes('.pedido-text'), false)
  assert.equal(css.includes('.thread-session-extra'), false)
  assert.equal(css.includes('.thread-session-toggle-label'), false)
  assert.equal(css.includes('.thread-toggle'), false)
  assert.match(css, /\.thread-body\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;/s)
})

test('Bloco A: grade cai para 1 coluna em container <=560px e alinha cards ociosos no topo', () => {
  assert.match(css, /\.bots-grid\s*\{[^}]*align-items:\s*start;/s)
  assert.match(css, /@container\s+cockpit\s+\(max-width:\s*560px\)\s*\{\s*\.bots-grid\s*\{\s*grid-template-columns:\s*1fr;\s*\}\s*\}/s)
})

test('Bloco A: botão 🏠 Bots removido do topo preservando action:home-back em open-actions e worker', () => {
  assert.equal(frame.includes('data-home-bots'), false)
  assert.equal(frame.includes('🏠 Bots'), false)
  assert.equal(frame.includes('async function runHomeBots'), false)
  assert.equal(frame.includes('function homeFallbackBot'), false)
  const actions = readFileSync(resolve(import.meta.dirname, 'data/open-actions.ts'), 'utf8')
  assert.ok(actions.includes("host.call('commands.run'"))
  assert.ok(actions.includes("action: 'worktree.history.back'"))
  assert.ok(actions.includes('return openBot(host, fallback, log)'))
  const workerSource = readModuleSource('worker')
  assert.ok(workerSource.includes("'action:home-back'"))
  assert.ok(workerSource.includes('goHomeBack(host, input, log)'))
  assert.equal(frame.includes('Abrindo workspace no Orca'), false)
})

test('Bloco A: pedido extraído de agent.prompt/chat.lastAsked no graph-builder e TTLs mais rápidos', () => {
  const builder = readModuleSource('data/graph-builder')
  assert.ok(builder.includes('workingAgent?.prompt?.trim() || chat?.lastAsked?.trim()'))
  assert.ok(builder.includes('fullPrompt: promptRaw'))
  const bridge = readModuleSource('data/orca-cli-bridge')
  assert.ok(bridge.includes('worktree: 5_000'))
  assert.ok(bridge.includes('workers: 5_000'))
  const workerSource = readModuleSource('worker')
  assert.ok(workerSource.includes('const EVENT_COALESCE_MS = 4_000'))
})

test('Bloco B: Drawer sem botão duplicado, Abrir Worktree no topo e Abrir Chat só para chat secundário', () => {
  const drawerStart = frame.indexOf('function renderDrawer')
  const drawerEnd = frame.indexOf('function closeDrawer')
  const drawerBlock = frame.slice(drawerStart, drawerEnd)
  assert.ok(drawerBlock.includes('const itemChatIsHome'))
  assert.ok(drawerBlock.includes("botOpenButton('Home ↗', sessionChat)"))
  assert.ok(drawerBlock.includes("botOpenButton('Abrir Chat ↗', item.chatId)"))
  assert.ok(drawerBlock.includes('>Abrir Worktree ↗</button>'))
  assert.ok(drawerBlock.includes('workspaceTarget && itemHasActiveTerminal && item.linkedWorkspaceExists !== false'))
  assert.ok(drawerBlock.includes('Abrir worktree vinculada no Orca'))
  assert.ok(drawerBlock.includes('para o chat do bot use Home ↗'))
  assert.equal(drawerBlock.includes('Abrir Chat do Item ↗'), false)
  assert.equal(drawerBlock.includes('Abrir Home ↗'), false)
})

test('Bloco B: Dono com avatar + badge compacto de motor e sem pill tracejada longa', () => {
  const helperStart = frame.indexOf('function ownerDisplayHtml')
  const helperEnd = frame.indexOf('function sessionValueHtml')
  const helper = frame.slice(helperStart, helperEnd)
  assert.ok(helper.includes('drawerBotAvatar(bot.id, bot.name, bot.avatar)'))
  assert.ok(helper.includes('avatarHtml(avatar, bot.accentHex, bot.name, \'xs\')'))
  assert.ok(helper.includes('owner-engine ${cls}'))
  assert.ok(helper.includes('${engineIconTag(bot.agent)}${esc(engineLabel(bot.agent))}'))
  assert.ok(helper.includes('${bot.modelLabel}'))
  const drawerStart = frame.indexOf('function renderDrawer')
  const drawerEnd = frame.indexOf('function closeDrawer')
  assert.ok(frame.slice(drawerStart, drawerEnd).includes('ownerDisplayHtml(item, bot)'))
  assert.equal(frame.slice(drawerStart, drawerEnd).includes('enginePill(bot)'), false)
})

test('Bloco B: faixa de badges, Sessão amigável copiável e Descrição com origem + preview de 2 linhas', () => {
  const drawerStart = frame.indexOf('function renderDrawer')
  const drawerEnd = frame.indexOf('function closeDrawer')
  const drawerBlock = frame.slice(drawerStart, drawerEnd)
  assert.ok(drawerBlock.includes('drawerBadges'))
  assert.ok(drawerBlock.includes('drawer-badges'))
  assert.ok(drawerBlock.includes('originBadgeHtml(item)'))
  assert.ok(drawerBlock.includes('repoBadge'))
  assert.ok(drawerBlock.includes('drawerParticipantsHtml(item, bot, str, ownerValue, sessionValue, freshInsights)'))
  assert.ok(drawerBlock.includes('sessionValueHtml(item)'))
  assert.ok(drawerBlock.includes('descriptionHeading(item)'))
  const helpers = frame.slice(frame.indexOf('function descriptionHeading'), frame.indexOf('function originBadgeHtml'))
  assert.ok(helpers.includes('Descrição · Pedido de'))
  assert.ok(helpers.includes('↗ Via'))
  assert.ok(helpers.includes('desc-preview'))
  assert.ok(helpers.includes('▸ Ver descrição completa'))
  assert.ok(helpers.includes('▾ Recolher descrição'))
  assert.equal(helpers.includes('Ver descrição completa ▾'), false)
  assert.ok(frame.includes('👤 Pedido de'))
  assert.ok(frame.includes('↗ Via'))
  assert.ok(frame.includes('📦'))
  assert.match(css, /\.drawer-badges\s*\{/)
  assert.match(css, /\.desc-preview\s*\{[^}]*-webkit-line-clamp:\s*2;/s)
  const sessionHelper = frame.slice(frame.indexOf('function sessionValueHtml'), frame.indexOf('/** Ícone do nó do Grafo'))
  assert.ok(sessionHelper.includes('chatId.slice(0, 8)'))
  assert.ok(sessionHelper.includes('data-copy-text="${esc(chatId)}"'))
  assert.ok(sessionHelper.includes('title="Copiar ID completo: ${esc(chatId)}"'))
})

test('tempos relativos usam relógio local com Math.max(Date.now(), generatedAtMs) e ticker sem tráfego', () => {
  assert.ok(frame.includes('Math.max(Date.now(), snap?.generatedAtMs ?? 0)'))
  assert.ok(frame.includes('const now = relativeNow(snap)'))
  assert.ok(frame.includes('const now = relativeNow()'))
  assert.ok(frame.includes('setInterval('))
  assert.ok(frame.includes('clearInterval('))
  assert.ok(frame.includes('document.hidden'))
  assert.ok(frame.includes("'visibilitychange', () =>"))
  assert.ok(frame.includes('refreshRelativeTimes'))
  assert.ok(frame.includes('data-relative-at='))
})

test('ajustes do card: pill de motor sólida, cabeçalho da thread em linha única, subtítulo com contador e filtro ativo compacto', () => {
  const engineStart = frame.indexOf('function enginePill')
  const engineEnd = frame.indexOf('function statusPill')
  const engineBlock = frame.slice(engineStart, engineEnd)
  assert.equal(engineBlock.includes('engineModelStatusClass'), false)
  assert.equal(engineBlock.includes('model-nonstandard'), false)
  assert.equal(engineBlock.includes('modelStatusClass(bot.modelStatus)'), false)
  assert.match(css, /\.pill\.ag\s*\{[^}]*background:\s*#1b1e34;[^}]*color:\s*#c7d2fe;[^}]*border:\s*1px solid #303766;/s)
  assert.match(css, /\.pill\.oc\s*\{[^}]*background:\s*#102a27;[^}]*color:\s*#99f6e4;[^}]*border:\s*1px solid #1f5a50;/s)
  assert.equal(/\.pill\.ag[^{]*\{[^}]*dashed/s.test(css), false)
  assert.equal(/\.pill\.oc[^{]*\{[^}]*dashed/s.test(css), false)
  assert.match(css, /\.thread-head\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s)
  assert.match(css, /\.thread-row\s*\{[^}]*display:\s*flex;[^}]*min-width:\s*0;[^}]*flex-wrap:\s*nowrap;/s)
  assert.match(css, /\.thread-head-meta\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*flex:\s*0 0 auto;/s)
  assert.match(css, /\.thread-state\s*\{[^}]*white-space:\s*nowrap;[^}]*flex:\s*0 0 auto;/s)
  assert.equal(css.includes('.thread-head-main'), false)
  assert.equal(css.includes('.worker-telemetry'), false)
  assert.ok(frame.includes('function botSubtitle'))
  assert.ok(frame.includes('return counts ? `${bot.roleLabel} · ${counts}` : bot.roleLabel'))
  assert.ok(frame.includes('return counts ? `${role} · ${counts}` : role'))
  assert.match(css, /\.bot-chips\s*\{[^}]*gap:\s*3px;/s)
  assert.match(css, /\.selected-pill\s*\{[^}]*padding:\s*1px 5px;[^}]*font-size:\s*9\.5px;/s)
})

test('Drag: card sem draggable fixo no HTML e grip ⋮⋮ controla o arraste preservando reordenação', () => {
  const cardBlock = frame.slice(frame.indexOf('function botCard'), frame.indexOf('function orderedBotsForDisplay'))
  assert.equal(cardBlock.includes('draggable="true"'), false)
  assert.equal(frame.includes('draggable="true"'), false)
  assert.ok(frame.includes('armBotCardFromTarget'))
  assert.ok(frame.includes('canStartBotDrag'))
  assert.ok(frame.includes('resetBotDragArmState'))
  assert.ok(frame.includes('resetBotCardDraggable'))
  assert.ok(frame.includes("root.addEventListener('pointerdown', updateDragOriginAndArm)"))
  assert.ok(frame.includes("root.addEventListener('mousedown', updateDragOriginAndArm)"))
  assert.ok(frame.includes("['mouseup', 'pointerup', 'pointercancel']"))
  assert.ok(frame.includes("document.addEventListener(releaseEvent, resetBotCardDraggable)"))
  assert.ok(frame.includes('dragArmState'))
  assert.ok(frame.includes('canStartBotDrag('))
  assert.ok(frame.includes('resolveDropSide'))
  assert.ok(frame.includes('reorderBotIds'))
  assert.ok(frame.includes('saveBotOrder'))
  assert.ok(frame.includes('resetBotCardDraggable()'))
  const dragStartBlock = frame.slice(frame.indexOf("root.addEventListener('dragstart'"), frame.indexOf("root.addEventListener('dragover'"))
  assert.ok(dragStartBlock.includes('!canStartBotDrag('))
  assert.ok(dragStartBlock.includes('event.preventDefault()'))
  const dragEndBlock = frame.slice(frame.indexOf("root.addEventListener('dragend'"), frame.indexOf("root.addEventListener('click'"))
  assert.ok(dragEndBlock.includes('resetBotCardDraggable()'))
  const dropBlock = frame.slice(frame.indexOf("root.addEventListener('drop'"), frame.indexOf("root.addEventListener('dragend'"))
  assert.ok(dropBlock.includes('resetBotCardDraggable()'))
  assert.match(css, /\.bot-card\s*\{[^}]*user-select:\s*text;[^}]*-webkit-user-select:\s*text;/s)
  assert.match(css, /\.bot-card \.bot-name,[\s\S]*?\.bot-card \.thread-line,[\s\S]*?user-select:\s*text;[^}]*-webkit-user-select:\s*text;/s)
  assert.match(css, /\.bot-drag-handle\s*\{[^}]*cursor:\s*grab;[^}]*user-select:\s*none;[^}]*-webkit-user-select:\s*none;/s)
  assert.match(css, /\.bot-card\.dragging \.bot-drag-handle\s*\{\s*cursor:\s*grabbing;\s*\}/s)
})

test('Modelo Home: sessão/worker opencode sem modelo cai em fallback neutro sem alerta visual de modelo', () => {
  const displayBlock = frame.slice(frame.indexOf('function workerModelDisplay'), frame.indexOf('function workerModelHtml'))
  assert.ok(displayBlock.includes("text: 'opencode · padrão'"))
  assert.ok(displayBlock.includes('isHomeSession(worker)'))
  assert.ok(displayBlock.includes('is-default'))
  assert.equal(displayBlock.includes('⚠'), false)
  assert.equal(displayBlock.includes("className: 'is-warn'"), false)
  assert.ok(frame.includes('function isHomeSession'))
  assert.ok(frame.includes("worker.kind === 'session' || worker.dispatchId.startsWith('session:')"))
  assert.equal(frame.includes('function botHasModelAttention'), false)
  const toneBlock = frame.slice(frame.indexOf('function botCardTone'), frame.indexOf('function botCard('))
  assert.equal(toneBlock.includes('botHasModelAttention'), false)
  assert.equal(toneBlock.includes('modelStatus'), false)
})
