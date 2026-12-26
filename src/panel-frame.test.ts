import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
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

const frame = readPanelSource()
const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')

test('manifesto não declara mais o painel secundário Team Flow — Status', () => {
  const manifest = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '..', 'orca-plugin.json'), 'utf8')
  ) as { contributes: { panels: Array<{ id: string; title: string; entry: string; ui: string }> } }
  assert.deepEqual(
    manifest.contributes.panels.map((panel) => panel.id),
    ['mission-control']
  )
  assert.equal(
    manifest.contributes.panels.some((panel) => panel.title.includes('Team Flow — Status')),
    false
  )
  assert.equal(
    manifest.contributes.panels.some((panel) => panel.entry.includes('panel.tsx')),
    false
  )
})

test('barra unificada no topo em 2 linhas com grupos Estado e Motor e sem barra duplicada em BOTS DO TIME', () => {
  assert.ok(frame.includes('tac-row-1'))
  assert.ok(frame.includes('tac-row-2'))
  assert.ok(frame.includes('data-clear-state="1"'))
  assert.ok(frame.includes('Bloq. ('))
  assert.ok(frame.includes('>Todos ('))
  assert.ok(frame.includes('Ativos ('))
  assert.ok(frame.includes('Revisão ('))
  assert.ok(frame.includes('Não ociosos ('))
  assert.ok(frame.includes("engineIconTag('antigravity')"))
  assert.ok(frame.includes("engineIconTag('opencode')"))
  assert.ok(frame.includes('Antigravity</button>'))
  assert.ok(frame.includes('OpenCode Go</button>'))
  assert.equal(frame.includes('✦'), false)
  // seção BOTS DO TIME não deve renderizar filtros de estado (filtro fica no topo)
  const botsSection = frame.slice(frame.indexOf('function botsSection'))
  assert.equal(botsSection.includes('data-bot-filter="working"'), false)
  assert.equal(botsSection.includes('Aguardando revisão ('), false)
  assert.equal(botsSection.includes('Não ociosos ('), false)
  assert.ok(botsSection.includes('⚡ Atividade'))
  assert.ok(botsSection.includes('⋮⋮ Manual'))
  assert.equal(botsSection.includes('↺ Ordem padrão'), false)
  assert.ok(botsSection.includes('↺ Resetar'))
  assert.equal(css.includes('.tac-sep'), false)
  assert.ok(css.includes('.tac-group-label'))
})

test('hover do subtítulo do bot usa fullRoleLabel no title e não herda title do bot-head', () => {
  assert.ok(frame.includes('bot.fullRoleLabel ?? bot.roleLabel'))
  assert.ok(frame.includes('function botSubtitleTitle'))
  assert.ok(frame.includes('class="bot-role bot-desc pa-role"'))
  // bot-head não deve mais carregar o title de filtro
  assert.equal(/class="bot-head"[^>]*title=/.test(frame), false)
  assert.ok(frame.includes('Clique para filtrar por este bot'))
})

test('handler data-clear-state limpa estado, motor e seleção sem resíduos de busca/PR-CI', () => {
  const clearBlock = frame.slice(frame.indexOf("if (target.hasAttribute('data-clear-state'))"), frame.indexOf("if (target.dataset.filter)"))
  assert.ok(clearBlock.includes("botStateFilter = 'all'"))
  assert.ok(clearBlock.includes("quickFilter = 'all'"))
  assert.ok(clearBlock.includes("engineFilter = 'all'"))
  assert.ok(clearBlock.includes('hostFilter = HOST_FILTER_ALL'))
  assert.ok(clearBlock.includes('selectedBotId = null'))
  assert.ok(clearBlock.includes('render()'))
  assert.equal(clearBlock.includes('searchQuery'), false)
  assert.equal(clearBlock.includes('repoFilter'), false)
  assert.equal(clearBlock.includes('prCiFilter'), false)
})

test('painel não usa toLocale + String e mostra símbolos reais', () => {
  const helpers = readFileSync(resolve(import.meta.dirname, 'data/view-helpers.ts'), 'utf8')
  const agentIcons = readFileSync(resolve(import.meta.dirname, 'data/agent-icons.ts'), 'utf8')
  assert.equal(frame.includes('toLocale' + 'String'), false)
  assert.ok(frame.includes('agentIconFor'))
  assert.ok(agentIcons.includes('assets/agent-icons'))
  assert.ok(agentIcons.includes('antigravity.png'))
  assert.ok(agentIcons.includes('opencode.png'))
  assert.ok(frame.includes('↺ Resetar'))
  assert.ok(frame.includes('⋮⋮'))
  assert.ok(helpers.includes('—'))
})

test('formatBrasiliaDateTime retorna travessão para timestamp inválido', () => {
  const helpers = readFileSync(resolve(import.meta.dirname, 'data/view-helpers.ts'), 'utf8')
  assert.ok(helpers.includes("return '—'"))
})

test('botsInScope em Espera inclui bot dono de item waiting mesmo com outro estado', () => {
  const scopeStart = frame.indexOf('function botsInScope')
  const scopeEnd = frame.indexOf('function botFilterLabel')
  const scopeBlock = frame.slice(scopeStart, scopeEnd)
  assert.ok(scopeBlock.includes("quickFilter === 'waiting'"))
  assert.ok(scopeBlock.includes("bot.liveState !== 'waiting'"))
  assert.ok(scopeBlock.includes("openItemsOf(bot).some((item) => item.status === 'waiting')"))
})

test('topBar separa status de host: contadores e Bloqueados usam escopo, Local/SSH usam conjunto global', () => {
  const topBarStart = frame.indexOf('function topBar')
  const topBarEnd = frame.indexOf('function botFilterBanner')
  const topBarBlock = frame.slice(topBarStart, topBarEnd)
  assert.ok(topBarBlock.includes('const orderedBots = applyBotOrder(snap.bots, customBotOrder)'))
  assert.ok(topBarBlock.includes('const scopedBots = botsInScope(orderedBots)'))
  assert.ok(topBarBlock.includes('const total = scopedBots.length'))
  assert.ok(topBarBlock.includes('countBotStateFilters(scopedBots, snap.items)'))
  assert.ok(topBarBlock.includes('const blockedCount = scopedBots.filter('))
  assert.ok(topBarBlock.includes('const globalHostOptions = buildHostFilterOptions(orderedBots, orderedBots)'))
  assert.ok(topBarBlock.includes('const localCount = globalHostOptions.localCount'))
  assert.ok(topBarBlock.includes('const sshCount = globalHostOptions.sshCount'))
  assert.equal(topBarBlock.includes('buildHostFilterOptions(scopedBots'), false)
  assert.ok(topBarBlock.includes('tac-chip-group tac-chip-group-status'))
  assert.ok(topBarBlock.includes('tac-chip-group tac-chip-group-host'))
  assert.match(css, /\.tac-chip-group-host\s*\{[^}]*border-left:\s*1px solid/s)
})

test('sub-card do worker mantém Item #N clicável separado do título (sem pílula #N separada) e não repete a linha Tarefa', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('resolveLinkedItemForWorker(worker, snapshot)'))
  assert.ok(threadBlock.includes('const reviewStatus = linkedItem ? reviewStatusForItem(linkedItem, worker) : null'))
  assert.ok(threadBlock.includes('const itemButtonHtml = linkedItem'))
  assert.ok(threadBlock.includes('data-open-item="${esc(linkedItemKey)}"'))
  assert.ok(threadBlock.includes('thread-item-link'))
  assert.ok(threadBlock.includes('class="thread-title thread-title-link"'))
  assert.equal(threadBlock.includes('thread-item-badge'), false)
  assert.equal(threadBlock.includes('ITEM_BADGE_SVG'), false)
  assert.equal(threadBlock.includes('<span>#${linkedItem.number}</span>'), false)
  assert.ok(threadBlock.includes('thread-review-status'))
  assert.equal(threadBlock.includes('thread-head-badges'), false)
  assert.equal(threadBlock.includes('<span class="k">Tarefa</span>'), false)
  assert.ok(threadBlock.includes('workerModelHtml(worker)'))
  assert.equal(threadBlock.includes('<span class="k">Modelo</span>'), false)
  const clickStart = frame.indexOf("root.addEventListener('click'")
  const clickBlock = frame.slice(clickStart)
  assert.ok(clickBlock.includes('[data-open-item]'))
  assert.ok(clickBlock.includes('target.dataset.openItem'))
  assert.ok(clickBlock.includes('event.stopPropagation?.()'))
})

test('título do sub-card do worker expõe title completo com número e título do item para hover quando truncado', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('data-open-item="${esc(linkedItemKey)}"'))
  assert.ok(threadBlock.includes('class="thread-title thread-title-link"'))
  assert.ok(threadBlock.includes('Item #${linkedItem.number} · ${taskStatusLabel(linkedItem.status)}'))
  assert.ok(threadBlock.includes('linkedItem.title'))
  assert.ok(threadBlock.includes('class="thread-title" title="${esc(`${worker.parentBotName} · ${titleFull}`)}"'))
})

test('CSS do sub-card de worker contém contenção e truncamento para evitar estouro horizontal', () => {
  assert.match(css, /\.thread\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s)
  assert.match(css, /\.thread-body\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;/s)
  assert.match(css, /\.thread-line\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s)
  assert.match(css, /\.toast-actions[^{]*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s)
  assert.match(
    css,
    /\.thread-body\s+\.mini-btn\s*\{[^}]*max-width:\s*100%;[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;[^}]*flex:\s*0 1 auto;/
  )
  assert.match(css, /\.thread-line\s*>\s*:not\(\.k\)\s*\{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;[^}]*word-break:\s*break-word;/s)
})

test('sub-card do worker exibe Progresso apenas quando distinto do título da Tarefa e delega a deduplicação ao helper', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('resolveWorkerNoteBlocks(worker)'))
  assert.ok(threadBlock.includes('noteBlocks.message'))
  assert.ok(threadBlock.includes('noteBlocks.progress'))
  const noteBlock = frame.slice(frame.indexOf('function resolveWorkerNoteBlocks'), frame.indexOf('function sessionChatIdOf'))
  assert.ok(noteBlock.includes('progressText !== taskShort'))
  assert.ok(noteBlock.includes('progressFull !== taskFull'))
  assert.ok(noteBlock.includes('worker.fullProgressHint || progressText'))
})

test('Workspace remove refs/heads/ visualmente preservando data-workspace-branch e title completos', () => {
  assert.ok(frame.includes("replace(/^refs\\/heads\\//, '')"))
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(frame.includes('branch: worker.worktreeBranch ?? \'\''))
  assert.ok(frame.includes('data-workspace-branch="${esc(target.branch)}"'))
  assert.ok(threadBlock.includes('thread-title-link'))
  assert.equal(threadBlock.includes('<span class="k">Workspace:</span>'), false)
  assert.equal(threadBlock.includes('Workspace:'), false)
  assert.ok(threadBlock.includes('🌿 <span class="thread-ws-name">'))
  assert.ok(threadBlock.includes('<code title="${esc(rawBranch)}">${esc(branch)}</code>'))
})

test('Ferramenta usa pílula visual .tool-pill com ícones semânticos em pt-BR e contenção no CSS', () => {
  const pillStart = frame.indexOf('function toolPillHtml')
  const pillEnd = frame.indexOf('function workerThread')
  const pillBlock = frame.slice(pillStart, pillEnd)
  assert.ok(pillBlock.includes('Terminal'))
  assert.ok(pillBlock.includes('Lendo'))
  assert.ok(pillBlock.includes('Editando'))
  assert.ok(pillBlock.includes('Buscando'))
  assert.ok(pillBlock.includes('Web'))
  assert.ok(pillBlock.includes('Subagente'))
  assert.ok(pillBlock.includes('class="tool-pill"'))
  assert.ok(pillBlock.includes('title="${esc(title)}"'))
  assert.match(
    css,
    /\.tool-pill\s*\{[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*box-sizing:\s*border-box;/s
  )
})

test('bolinha da thread usa threadStatusClass e CSS cobre todos os estados e sessão', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('<div class="thread ${threadClass}"'))
  assert.ok(threadBlock.includes('threadStatusClass(worker, isOwnHomeThread)'))
  assert.ok(threadBlock.includes('class="worker-icon"') && threadBlock.includes('title="${esc(iconTitle)}"'))
  assert.equal(threadBlock.includes('worker-icon-btn'), false)
  assert.ok(threadBlock.includes("const iconTitle = worker.modelLabel || engineLabel(worker.agent)"))
  for (const cls of ['st-work', 'st-wait', 'st-done', 'st-error', 'st-idle', 'st-worker-active']) {
    assert.ok(css.includes(`.thread.${cls}::before`), `CSS deve estilizar .thread.${cls}::before`)
  }
  assert.ok(css.includes('.thread.session::before'))
  assert.ok(css.includes('.bot-secondary-chat-row.bot-chat-parent-chat'))
  assert.ok(css.includes('.bot-secondary-chat-row.bot-chat-parent-handoff'))
  assert.ok(css.includes('.bot-chat-children[data-chat-kind="handoff"]'))
  assert.ok(css.includes('.thread.permission::before'))
})

test('elementos truncados da Esteira, cards de bot e Drawer expõem title completo', () => {
  assert.ok(frame.includes('<span class="pipe-title" title="${esc(item.title)}">'))
  assert.ok(frame.includes('<span class="pipe-owner-name" title="${esc(item.ownerBotName)}">'))
  assert.ok(frame.includes('const stageLabel = stageLongLabel(item.currentStage, snap.stageLabels)'))
  assert.ok(frame.includes('<span class="pipe-empty-link" title="${esc(stageLabel)}">'))
  assert.ok(frame.includes('function botHomeOpenDataAttrs(bot: BotNode, session: WorkerExecution | undefined)'))
  assert.ok(frame.includes('const label = `Abrir Home de ${bot.name}`'))
  assert.ok(frame.includes('class="bot-name pa-name bot-home-name" ${botHomeOpenDataAttrs(bot, session)} title="${esc(label)}" aria-label="${esc(label)}"'))
  assert.ok(frame.includes('class="bot-role bot-desc pa-role" title="${esc(roleTitle)}"'))
  assert.ok(frame.includes('botSubtitleTitle(bot)'))
  assert.ok(frame.includes('class="bot-chips bot-meta-row"'))
  assert.ok(frame.includes('<h2 class="drawer-title" title="${esc(item.title)}">'))
  assert.ok(frame.includes('item.fullDescription ?? item.description'))
  assert.ok(frame.includes('item.fullNextStepLabel ?? item.nextStepLabel'))
  assert.ok(frame.includes('drawer.addEventListener(\'error\', handleImageError, true)'))
})

test('abertura com sucesso não exibe balão "Abrindo workspace no Orca…" nem toast com Fechar', () => {
  assert.equal(frame.includes('Abrindo workspace no Orca'), false)
  assert.equal(frame.includes('Abrindo bot no Orca'), false)
  const openBotStart = frame.indexOf('async function runOpenBot')
  const openBotEnd = frame.indexOf('async function runOpenWorkspace')
  const openBotBlock = frame.slice(openBotStart, openBotEnd)
  assert.ok(openBotBlock.includes('if (!result.ok)'))
  assert.ok(openBotBlock.includes("openFailureFeedback('bot', result)"))
  assert.ok(openBotBlock.includes('finally'))
  assert.ok(openBotBlock.includes('setControlOpening(target, false)'))

  const openWsStart = frame.indexOf('async function runOpenWorkspace')
  const openWsEnd = frame.indexOf('/** Fallback síncrono de cópia')
  const openWsBlock = frame.slice(openWsStart, openWsEnd)
  assert.ok(openWsBlock.includes('if (!result.ok)'))
  assert.ok(openWsBlock.includes("openFailureFeedback('workspace', result)"))
  assert.ok(!/if\s*\(result\.ok\)\s*showToast/.test(openWsBlock))
  assert.ok(!/if\s*\(result\.ok\)\s*showToast/.test(openBotBlock))
  assert.ok(openWsBlock.includes('finally'))
  assert.ok(openWsBlock.includes('setControlOpening(target, false)'))
})

test('chamada assíncrona usa feedback discreto no próprio controle sem popover', () => {
  const helperStart = frame.indexOf('function setControlOpening')
  const helperEnd = frame.indexOf('async function runOpenBot')
  const helperBlock = frame.slice(helperStart, helperEnd)
  assert.ok(helperBlock.includes("control.classList.add('is-opening')"))
  assert.ok(helperBlock.includes("control.textContent = 'Abrindo…'"))
  assert.ok(helperBlock.includes('aria-busy'))
  assert.ok(frame.includes('setControlOpening(target, true)'))
  assert.ok(css.includes('.mini-btn.is-opening'))
})

test('falha na abertura exibe toast claro com mensagem e fallback', () => {
  const openBotStart = frame.indexOf('async function runOpenBot')
  const openWsStart = frame.indexOf('async function runOpenWorkspace')
  const openWsEnd = frame.indexOf('/** Fallback síncrono de cópia')
  const openBotBlock = frame.slice(openBotStart, openWsStart)
  const openWsBlock = frame.slice(openWsStart, openWsEnd)
  assert.ok(openBotBlock.includes("showToast(feedback.message, feedback.command)"))
  assert.ok(openBotBlock.includes("showToast(openErrorFeedback('bot', error).message)"))
  assert.ok(openWsBlock.includes("showToast(feedback.message, feedback.command)"))
  assert.ok(openWsBlock.includes("showToast(openErrorFeedback('workspace', error).message)"))
  assert.ok(frame.includes("showToast('Este item não tem workspace vinculado para abrir.')"))
  assert.ok(frame.includes('data-dismiss-toast="1">Fechar'))
})

test('abertura de worktree de execução encerrada exibe orientação curta com worker-show', () => {
  const openWsStart = frame.indexOf('async function runOpenWorkspace')
  const openWsEnd = frame.indexOf('/** Fallback síncrono de cópia')
  const openWsBlock = frame.slice(openWsStart, openWsEnd)
  assert.ok(openWsBlock.includes('workspaceEndedExecutionNotice(dispatchId)'))
  assert.ok(openWsBlock.includes("target.dataset.openExecState === 'ended'"))
  assert.ok(openWsBlock.includes('target.dataset.openDispatch'))
  assert.ok(frame.includes('workspaceEndedExecutionNotice'))
  assert.ok(frame.includes('data-open-exec-state'))
  const feedbackSource = readFileSync(
    resolve(import.meta.dirname, 'data/open-feedback.ts'),
    'utf8'
  )
  assert.ok(feedbackSource.includes('Worktree aberta no Orca. Execução ${dispatchId} encerrada'))
})

test('hostDisplayOfBot preserva SSH no bot quando bot.hostKind é ssh mesmo com activeWorkers[0] Local', () => {
  const localWorker: WorkerExecution = {
    dispatchId: 'ctx_nb',
    taskId: 'task-nb',
    parentBotId: 'bot-dev-bot',
    parentBotName: 'Dev Bot',
    parentBotAvatar: { kind: 'fallback', src: null },
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceLabel: 'feat/remote',
    state: 'working',
    startedAtMs: 1_700_000_000_000
  }
  const sshBot: BotNode = {
    id: 'bot-dev-bot',
    folder: 'dev-bot',
    name: 'Dev Bot',
    roleLabel: 'Dev',
    agent: 'opencode',
    modelLabel: 'OpenCode Go',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 1,
    activeWorkers: [localWorker],
    openItemsCount: 1,
    needsYouCount: 0,
    hostId: 'runtime:remote-1',
    hostKind: 'ssh',
    hostDetail: 'paired-env'
  }
  assert.deepEqual(hostDisplayOfBot(sshBot), {
    host: 'SSH',
    hostKind: 'ssh',
    hostDetail: 'paired-env'
  })

  const withoutBotHost: BotNode = {
    ...sshBot,
    hostId: undefined,
    hostKind: undefined,
    hostDetail: undefined
  }
  assert.deepEqual(hostDisplayOfBot(withoutBotHost), {
    host: 'Local',
    hostKind: 'local'
  })

  assert.ok(frame.includes('hostDisplayOfBot'))
  assert.ok(frame.includes('bot.hostId ?? homeSession?.hostId'))
})

test('identityKey propaga para botões data-open-workspace e para action:open-workspace', () => {
  assert.ok(frame.includes('data-workspace-identity="${esc(target.identityKey)}"'))
  assert.ok(frame.includes('worker.worktreeIdentityKey ? { identityKey: worker.worktreeIdentityKey }'))
  assert.ok(frame.includes('data-workspace-identity="${esc(identityKey)}"'))
  assert.ok(frame.includes('data-workspace-identity="${esc(workspaceTarget.identityKey)}"'))
  assert.ok(frame.includes('identityKey: target.dataset.workspaceIdentity || null'))
  assert.ok(frame.includes('worker.worktreeIdentityKey'))
  assert.ok(frame.includes('item.linkedWorkspaceIdentityKey'))
})

test('staleHint reserva 3 min para PTY e ignora worker estruturado sem PTY', () => {
  const staleStart = frame.indexOf('function staleHint')
  const staleEnd = frame.indexOf('function childrenHtml')
  const staleBlock = frame.slice(staleStart, staleEnd)
  assert.ok(staleBlock.includes('worker.structuredHostOwned === true'))
  assert.ok(staleBlock.includes('isStaleOutput(worker, now, staleThresholdMs)'))
  assert.ok(staleBlock.includes('resolveThresholds(snapshot?.thresholds)'))
  assert.ok(staleBlock.includes('thresholds.staleOutputSeconds * 1000'))
  assert.ok(staleBlock.includes('data-stale-ms="${staleThresholdMs}"'))
  assert.ok(frame.includes('isStaleOutput'))
  const helpers = readFileSync(resolve(import.meta.dirname, 'data/view-helpers.ts'), 'utf8')
  assert.ok(helpers.includes('thresholdMs = 180_000'))
})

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
  const cardEnd = frame.indexOf('interface LegendState')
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
  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('interface LegendState'))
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
  const i18nSource = readFileSync(resolve(import.meta.dirname, 'data/i18n.ts'), 'utf8')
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
  assert.ok(threadBlock.includes('data-dom-key="thread-tool:${esc(worker.dispatchId)}"'))
  assert.ok(threadBlock.includes('<span class="k">Ferramenta</span>${toolPillHtml(worker.toolName, worker.toolInput, worker.fullToolText)}</div>'))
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
  assert.ok(frame.includes("icon: 'antigravity'") && frame.includes("icon: 'opencode'"))
  assert.match(css, /\.engine-icon\s*\{[^}]*width:\s*13px;[^}]*height:\s*13px;[^}]*object-fit:\s*contain;/s)
  assert.match(css, /\.pill\s+\.engine-icon\s*\{[^}]*margin-right:\s*0;/s)
})

test('Bloco A: sessão Home executando sem Tarefa exibe Pedido acima de Ferramenta com clamp de 2 linhas', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('worker.fullPrompt ?? worker.prompt'))
  assert.ok(threadBlock.includes("isSession && worker.state === 'working'"))
  assert.ok(threadBlock.includes('isSession && worker.state === \'working\' && promptFull'))
  assert.ok(threadBlock.includes('<span class="k">Pedido</span><span class="pedido-text"'))
  assert.equal(threadBlock.includes('taskLine'), false)
  assert.ok(threadBlock.indexOf('${pedidoLine}') < threadBlock.indexOf('${toolLine}'))
  assert.match(css, /\.pedido-text\s*\{[^}]*display:\s*-webkit-box;[^}]*-webkit-line-clamp:\s*2;[^}]*-webkit-box-orient:\s*vertical;[^}]*overflow:\s*hidden;/s)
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
  const workerSource = readFileSync(resolve(import.meta.dirname, 'worker.ts'), 'utf8')
  assert.ok(workerSource.includes("'action:home-back'"))
  assert.ok(workerSource.includes('goHomeBack(host, input, log)'))
  assert.equal(frame.includes('Abrindo workspace no Orca'), false)
})

test('Bloco A: pedido extraído de agent.prompt/chat.lastAsked no graph-builder e TTLs mais rápidos', () => {
  const builder = readFileSync(resolve(import.meta.dirname, 'data/graph-builder.ts'), 'utf8')
  assert.ok(builder.includes('workingAgent?.prompt?.trim() || chat?.lastAsked?.trim()'))
  assert.ok(builder.includes('fullPrompt: promptRaw'))
  const bridge = readFileSync(resolve(import.meta.dirname, 'data/orca-cli-bridge.ts'), 'utf8')
  assert.ok(bridge.includes('worktree: 5_000'))
  assert.ok(bridge.includes('workers: 5_000'))
  const workerSource = readFileSync(resolve(import.meta.dirname, 'worker.ts'), 'utf8')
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
  assert.ok(helpers.includes('Ver descrição completa ▾'))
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

test('Drawer lista sessões/handoffs delegados e trata recusa de terminal:read sem erro de plugin', () => {
  const sessionBlock = frame.slice(
    frame.indexOf('function drawerDelegatedSessionRow'),
    frame.indexOf('function drawerExecutionRow')
  )
  assert.ok(sessionBlock.includes('exec-delegated-session'))
  assert.ok(sessionBlock.includes('data-delegated-session="${esc(sessionId)}"'))
  assert.ok(sessionBlock.includes('data-delegated-msg="${esc(session.messageId)}"'))
  assert.ok(sessionBlock.includes('Handoff'))
  assert.ok(sessionBlock.includes('delegatedSessions'))
  assert.ok(frame.includes('drawerDelegatedSessionRow(session, item, now, ownerBot)'))
  assert.ok(sessionBlock.includes('exec-rounds'))
  assert.ok(sessionBlock.includes('roundBarsHtml(series, sessionCap, DEFAULT_ROUND_BARS, \'worker\')'))
  assert.ok(sessionBlock.includes('formatTokenUsageWithCache(tokens)'))
  assert.ok(frame.includes('handoffHtml'))
  const execBlock = frame.slice(
    frame.indexOf('function drawerExecutions'),
    frame.indexOf('function drawerFooter')
  )
  assert.ok(execBlock.includes('const allDelegated = Array.isArray(item.usage?.delegatedSessions)'))
  const peekCatch = frame.slice(
    frame.indexOf('async function loadTerminalPeek'),
    frame.indexOf('async function focusTerminal')
  )
  assert.ok(peekCatch.includes('isTerminalCapabilityError(error)'))
  assert.ok(peekCatch.includes('capabilityDenied: true'))
})

test('Drawer inclui worker de usage.dispatches ausente de timelineNodes (stop_unknown) sem duplicar', () => {
  const execBlock = frame.slice(
    frame.indexOf('function drawerExecutions'),
    frame.indexOf('function drawerFooter')
  )
  assert.ok(execBlock.includes('const timelineDispatchIds = new Set('))
  assert.ok(execBlock.includes('const usageOnlyDispatches = Object.entries(dispatchUsages)'))
  assert.ok(execBlock.includes('!timelineDispatchIds.has(id)'))
  assert.ok(execBlock.includes('const visibleUsageOnly = usageOnlyDispatches'))
  assert.ok(execBlock.includes('const usageOnlyRows = visibleUsageOnly'))
  assert.ok(execBlock.includes('const executionCount ='))
  assert.ok(execBlock.includes('executionHeadHtml({ workers: executionCount, principal: principalCount, handoffs: handoffCount })'))
  assert.ok(execBlock.includes('<div class="exec-list">${rows}${usageOnlyRows}${insightOnlyRows}${handoffHtml}${principalHtml}</div>'))
  const fallbackBlock = execBlock.slice(
    execBlock.indexOf('if (workerNodes.length === 0)'),
    execBlock.indexOf('const visibleWorkerNodes = workerNodes')
  )
  assert.ok(fallbackBlock.includes('const fallbackSeen = new Set(fallbackIds.map((id) => id.trim().toLowerCase()))'))
  assert.ok(fallbackBlock.includes('if (fallbackSeen.has(key)) continue'))
  assert.ok(fallbackBlock.includes('fallbackIds.push(dispatchId)'))
})

test('Drawer Opção A: lista compacta Execuções (N), destaque de falha e micro-rodapé em BRT', () => {
  const execStart = frame.indexOf('function drawerExecutionRow')
  const execEnd = frame.indexOf('function dispatchNodeFor')
  const execBlock = frame.slice(execStart, execEnd)
  assert.ok(execBlock.includes('executionHeadHtml({ workers: executionCount, principal: principalCount, handoffs: handoffCount })'))
  assert.ok(execBlock.includes('const executionCount = visibleFallbackIds.length + nestedWorkerCount'))
  assert.ok(execBlock.includes('usageOnlyDispatches'))
  assert.ok(execBlock.includes('usageOnlyRows'))
  assert.ok(execBlock.includes('timelineDispatchIds'))
  assert.ok(execBlock.includes('Nenhuma execução registrada ainda'))
  assert.ok(execBlock.includes("exec-row${failed ? ' is-failed' : ''}"))
  assert.ok(execBlock.includes('⚠ ${esc(failSummary'))
  assert.ok(execBlock.includes('reasonRaw'))
  assert.ok(execBlock.includes('>Worktree ↗</button>'))
  assert.equal(execBlock.includes('>Abrir ↗</button>'), false)
  assert.ok(execBlock.includes('class="mini-btn exec-open drawer-open-btn"'))
  assert.ok(execBlock.includes('data-open-workspace="${esc(workspaceId)}"'))
  for (const attr of ['data-workspace-branch', 'data-workspace-identity', 'data-workspace-host']) {
    assert.ok(execBlock.includes(attr))
  }
  assert.ok(execBlock.includes('data-open-dispatch="${esc(id)}"'))
  assert.ok(execBlock.includes('const showWorktree = Boolean(workspaceId) && executionActive'))
  assert.ok(execBlock.includes('data-open-exec-state="active"'))
  assert.ok(execBlock.includes('Abrir worktree da execução no Orca — execução ativa'))
  assert.equal(execBlock.includes('Execução encerrada — abre a worktree/terminal no Orca (não o chat)'), false)
  assert.ok(execBlock.includes('data-relative-at="${timestampMs}"'))
  assert.ok(execBlock.includes('timelineAgentIcon'))
  assert.ok(execBlock.includes('formatBrasiliaDateTime(timestampMs)'))
  assert.ok(execBlock.includes('resolveExecutionModel'))
  assert.ok(execBlock.includes('modelStatus: node?.modelStatus'))
  assert.equal(execBlock.includes('compactModelLabel(modelLabel)'), false)
  const footerBlock = frame.slice(frame.indexOf('function drawerFooter'), frame.indexOf('function dispatchNodeFor'))
  assert.ok(footerBlock.includes('formatDrawerFooterStamps'))
  assert.ok(footerBlock.includes('item.lastActivityAtMs ?? item.updatedAtMs'))
  assert.ok(footerBlock.includes('data-copy-command="${esc(command)}"'))
  assert.ok(footerBlock.includes('orca orchestration worker-show --dispatch ${dispatchId}'))
  assert.ok(footerBlock.includes('⎘ Copiar worker-show'))
  const renderStart = frame.indexOf('function renderDrawer')
  const renderEnd = frame.indexOf('function closeDrawer')
  const renderBlock = frame.slice(renderStart, renderEnd)
  assert.ok(renderBlock.includes('${drawerExecutions(item, bot, freshInsights)}'))
  assert.ok(renderBlock.includes('${drawerFooter(item)}'))
  assert.equal(renderBlock.includes('Grafo de execução'), false)
  assert.equal(renderBlock.includes('Linha do tempo'), false)
  assert.equal(renderBlock.includes('>Ações<'), false)
  const created = Date.UTC(2026, 11, 14, 18, 0, 0)
  const updated = Date.UTC(2026, 11, 14, 18, 30, 0)
  assert.equal(formatBrasiliaShortDateTime(created), '14/12 15:00 BRT')
  assert.equal(formatBrasiliaShortDateTime(Date.UTC(2026, 11, 14, 2, 30, 0)), '13/12 23:30 BRT')
  assert.equal(formatBrasiliaShortDateTime(undefined), '—')
  assert.equal(
    formatBrasiliaFooterStamps(created, updated),
    'Criado 14/12 15:00 BRT · Atualizado 14/12 15:30 BRT'
  )
  assert.equal(
    formatBrasiliaFooterStamps(undefined, updated),
    'Atualizado 14/12 15:30 BRT'
  )
  assert.ok(css.includes('.exec-row.is-failed'))
  assert.ok(css.includes('.drawer-footer'))
  assert.ok(css.includes('.ghost-btn'))
})

test('Sub-card: título do item clicável + status de revisão, sem linha Tarefa duplicada', () => {
  const threadBlock = frame.slice(frame.indexOf('function workerThread'), frame.indexOf('function botCountSummary'))
  assert.equal(threadBlock.includes('thread-head-badges'), false)
  assert.ok(threadBlock.includes('class="mini-btn thread-item-link" data-open-item="${esc(linkedItemKey)}"'))
  assert.ok(threadBlock.includes('class="thread-title thread-title-link"'))
  assert.equal(threadBlock.includes('thread-item-badge'), false)
  assert.ok(threadBlock.includes('reviewStatusForItem(linkedItem, worker)'))
  assert.ok(threadBlock.includes('thread-review-status'))
  assert.equal(threadBlock.includes('Tarefa</span>'), false)
  assert.equal(threadBlock.includes('taskLine'), false)
  assert.ok(threadBlock.includes('friendlyWorkerLabel(worker, ordinals'))
  assert.equal(titlesEquivalentForUi('Pedido: Ajustar o Drawer!', 'pedido ajustar o drawer'), true)
  assert.equal(titlesEquivalentForUi('  Ajustar  o   Drawer...', 'Ajustar o drawer'), true)
  assert.equal(titlesEquivalentForUi('Pedido: Pedido: Ajustar o Drawer', 'Ajustar o Drawer'), true)
  assert.equal(titlesEquivalentForUi('Ajustar o Drawer', 'Ajustar o Dashboard'), false)
})

test('Sub-card: Item #N é clicável/acessível com data-open-item separado do título e sem pílula #N separada', () => {
  const threadBlock = frame.slice(frame.indexOf('function workerThread'), frame.indexOf('function botCountSummary'))
  assert.ok(
    threadBlock.includes(
      '<button type="button" class="mini-btn thread-item-link" data-open-item="${esc(linkedItemKey)}"'
    )
  )
  assert.equal(threadBlock.includes('ITEM_BADGE_SVG'), false)
  assert.equal(threadBlock.includes('class="thread-item-badge"'), false)
  assert.ok(threadBlock.includes('const itemBadgeTitle = linkedItem'))
  assert.ok(threadBlock.includes('title="${esc(`${itemBadgeTitle} · Abrir drawer do item`)}"'))
  assert.ok(threadBlock.includes('const itemButtonHtml = linkedItem'))
  // sem destino de abertura o título continua texto normal (não clicável)
  assert.ok(threadBlock.includes('<span class="thread-title" title="${esc(`${worker.parentBotName} · ${titleFull}`)}">${title}</span>'))
  // o botão do item e qualquer filho dele resolvem [data-open-item] no clique e no teclado
  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"))
  assert.ok(clickBlock.includes('[data-open-item]'))
  assert.ok(clickBlock.includes('target.dataset.openItem'))
  assert.ok(clickBlock.includes('event.stopPropagation?.()'))
  assert.ok(clickBlock.includes('renderDrawer()'))
  const keydownBlock = frame.slice(frame.indexOf("root.addEventListener('keydown'"), frame.indexOf('const SYS_POPOVER_CLOSED'))
  assert.ok(keydownBlock.includes("closestElementFromTarget(event.target, '[data-open-item]')"))
  assert.ok(keydownBlock.includes("const isSpace = key === ' ' || key === 'Spacebar' || key === 'Space'"))
  assert.ok(keydownBlock.includes('renderDrawer()'))
  // CSS: título clicável, hover/focus visíveis
  assert.match(css, /\.thread-title-link\s*\{[^}]*cursor:\s*pointer;/s)
  assert.match(css, /\.thread-title-link:hover\s*\{/)
  assert.match(css, /\.thread-title-link:focus-visible\s*\{/)
})

test('Rodapé Workspace omite branch redundante mantendo-a no tooltip e preserva data-* do Abrir', () => {
  const threadBlock = frame.slice(frame.indexOf('function workerThread'), frame.indexOf('function botCountSummary'))
  assert.ok(threadBlock.includes('isRedundantWorkspaceBranch(wsLabelDisplay, branch)'))
  assert.ok(threadBlock.includes('branch && !branchRedundant'))
  assert.ok(threadBlock.includes('Worktree: ${wsLabelDisplay}'))
  assert.ok(threadBlock.includes('Branch: ${rawBranch}'))
  assert.ok(threadBlock.includes('${workspaceAttrs}'))
  assert.ok(frame.includes('data-open-workspace="${esc(target.workspaceId)}"'))
  assert.ok(frame.includes('data-workspace-branch="${esc(target.branch)}"'))
  for (const attr of ['data-workspace-identity', 'data-workspace-host']) {
    assert.ok(frame.includes(attr))
  }
  assert.equal(isRedundantWorkspaceBranch('feat-cockpit-pedido-agent-mail', 'example-org/feat-cockpit-pedido-agent-mail'), true)
  assert.equal(isRedundantWorkspaceBranch('refs/heads/feat-x', 'owner/feat-x'), true)
  assert.equal(isRedundantWorkspaceBranch('feat-cockpit-pedido-agent-mail', 'master'), false)
  assert.equal(isRedundantWorkspaceBranch('feat-cockpit-pedido-agent-mail', 'main'), false)
  assert.equal(isRedundantWorkspaceBranch('feat-cockpit-pedido-agent-mail', 'example-org/feat-outra-coisa'), false)
})

test('Opção 2: bloco Pedido reconhece agent mail com avatar do remetente em snap.bots, chip de tipo e assunto em 2 linhas', () => {
  assert.ok(frame.includes('parseAgentMail'))
  assert.ok(frame.includes('findAgentMailSenderBot'))
  const helperStart = frame.indexOf('function agentMailSenderBot')
  const helperEnd = frame.indexOf('function workerThread')
  const helper = frame.slice(helperStart, helperEnd)
  assert.ok(helper.includes('findAgentMailSenderBot(mail.senderName, snapshot?.bots ?? [], mail.senderBotId, mail.senderSessionId, snapshot?.sessionBots)'))
  assert.ok(helper.includes('agentMailSenderBot(mail)?.name?.trim()'))
  assert.ok(helper.includes("avatarHtml(senderBot.avatar, senderBot.accentHex, senderBot.name, 'xs')"))
  assert.ok(helper.includes('pedido-mail-avatar-fallback'))
  assert.ok(helper.includes('initials(mail.senderName)'))
  assert.ok(helper.includes('pedido-mail-name'))
  assert.ok(helper.includes('title="${esc(senderName)}"'))
  assert.ok(helper.includes('pedido-mail-type'))
  assert.ok(helper.includes('pedido-mail-subject'))
  assert.ok(helper.includes('cleanPedidoTooltip'))
  assert.ok(helper.includes('title="${esc(tooltip)}"'))
  assert.ok(helper.includes('ownerItem'))
  assert.ok(helper.includes('subjectIsDuplicate'))
  assert.ok(helper.includes('pedido-mail-extra'))
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('const pedidoMail = showPedido ? parseAgentMail(promptFull) : null'))
  assert.ok(threadBlock.includes('agentMailPedidoHtml(pedidoMail, `thread-pedido:${worker.dispatchId}`, {'))
  assert.ok(threadBlock.includes('<span class="k">Pedido</span><span class="pedido-text" title="${esc(pedidoTitle)}">${esc(pedidoVisible)}</span>'))
  assert.equal(threadBlock.includes('title="${esc(promptFull)}"'), false)
  assert.match(css, /\.pedido-mail\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;/s)
  assert.match(css, /\.pedido-mail-subject,\s*\.pedido-mail-extra\s*\{[^}]*display:\s*-webkit-box;[^}]*-webkit-line-clamp:\s*2;[^}]*-webkit-box-orient:\s*vertical;[^}]*overflow:\s*hidden;/s)
  assert.match(css, /\.pedido-mail-name\s*\{[^}]*font-weight:\s*700;/s)
})

test('Opção 2: bloco Pedido resolve ORCA_SESSION_ID pelo sessionBots do snapshot e mantém fallback Agente Orca (AO)', () => {
  const helperStart = frame.indexOf('function agentMailSenderBot')
  const helperEnd = frame.indexOf('function workerThread')
  const helper = frame.slice(helperStart, helperEnd)
  assert.ok(helper.includes('resolveAgentMailSenderSession'))
  assert.ok(helper.includes('mail.senderSessionId'))
  assert.ok(helper.includes('snapshot?.sessionBots'))
  assert.ok(helper.includes('findAgentMailSenderBot(mail.senderName, snapshot?.bots ?? [], mail.senderBotId, mail.senderSessionId, snapshot?.sessionBots)'))
  assert.ok(helper.includes('agentMailSenderBot(mail)?.name?.trim()'))
  assert.ok(helper.includes('avatarHtml(senderBot.avatar, senderBot.accentHex, senderBot.name, \'xs\')'))
  assert.ok(helper.includes('pedido-mail-avatar-fallback'))
  assert.ok(helper.includes('initials(mail.senderName)'))
  const mailSource = readFileSync(resolve(import.meta.dirname, 'data/agent-mail.ts'), 'utf8')
  assert.ok(mailSource.includes('senderSessionId'))
  assert.ok(mailSource.includes('resolveAgentMailSenderSession'))
  assert.ok(mailSource.includes('Agente Orca'))
})

test('STRUCTWORKER: retorno humaniza remetente worker, usa avatar WK e rótulo Retorno/Reply via i18n', () => {
  assert.ok(frame.includes('resolveAgentMailSenderWorker'))
  assert.ok(frame.includes('isStructWorkerHandle'))
  assert.ok(frame.includes('AgentMailWorkerTarget'))
  const helper = frame.slice(frame.indexOf('function agentMailSenderBot'), frame.indexOf('function workerThread'))
  assert.ok(helper.includes("mail.senderKind === 'worker'"))
  assert.ok(helper.includes('function agentMailWorkerTarget'))
  assert.ok(helper.includes('resolveAgentMailSenderWorker(mail.senderWorkerId, workers)'))
  assert.ok(helper.includes('snapshot?.bots ?? []'))
  assert.ok(helper.includes("bot.activeWorkers ?? []"))
  assert.ok(helper.includes("isStructWorkerHandle(parsed) ? parsed : 'Worker'"))
  assert.ok(helper.includes('pedido-mail-avatar-fallback'))
  assert.ok(helper.includes('aria-hidden="true">WK</span>'))
  assert.ok(helper.includes("mail.mailType === 'worker_done'"))
  assert.ok(helper.includes('str.mailWorkerReturnLabel'))
  assert.ok(helper.includes('str.mailRequestLabel'))
  assert.ok(helper.includes('str.mailWorkerReturnTitle'))
  assert.ok(helper.includes('<span class="k" title="${esc(blockTitle)}">${esc(blockLabel)}</span>'))
})

test('ORCA:ITEMS no bloco Pedido mostra o operador, badge Item e inicial no fallback', () => {
  const helper = frame.slice(frame.indexOf('function agentMailSenderBot'), frame.indexOf('function workerThread'))
  assert.ok(helper.includes("snapshot?.ownerName?.trim() || 'Você'"))
  assert.ok(helper.includes("mail.senderKind === 'owner-item'"))
  assert.ok(helper.includes('Item #${mail.itemNumber}'))
  assert.ok(helper.includes("'Item'"))
  assert.ok(helper.includes('Notificação de item do dono'))
  assert.ok(helper.includes('pedido-mail-avatar-fallback'))
  assert.ok(helper.includes('initials(ownerLabel)'))
  assert.ok(helper.includes('pedido-mail-type'))
  assert.ok(helper.includes('pedido-mail-subject'))
})

test('Drawer Proposta 1: Próximo passo em faixa própria e Pronto quando sem duplicação', () => {
  const renderBlock = frame.slice(frame.indexOf('function renderDrawer'), frame.indexOf('function closeDrawer'))
  assert.ok(renderBlock.includes('const nextStepText = humanizeDispatchText('))
  assert.ok(renderBlock.includes('formatUtcTimesToBrasilia(item.nextStepLabel, item.updatedAtMs)'))
  assert.ok(renderBlock.includes('item.fullNextStepLabel ?? item.nextStepLabel'))
  assert.ok(renderBlock.includes('humanizeDispatchText('))
  assert.ok(renderBlock.includes("const doneMeansText = item.fullDoneMeans ?? item.doneMeans ?? ''"))
  assert.ok(renderBlock.includes('drawerDoneBlockHtml('))
  assert.ok(renderBlock.includes('drawerNextBannerHtml('))
  const nextBanner = frame.slice(
    frame.indexOf('function drawerNextBannerHtml'),
    frame.indexOf('function drawerFooter')
  )
  assert.ok(nextBanner.includes('renderNextStepFlow(text)'))
  assert.ok(nextBanner.includes('drawer-next-banner'))
  assert.ok(nextBanner.includes('drawer-live-chip'))
  const doneBlock = frame.slice(
    frame.indexOf('function drawerDoneBlockHtml'),
    frame.indexOf('function drawerInsightExecutionState')
  )
  assert.ok(doneBlock.includes('renderDoneCriteriaNumbered(raw, item.status)'))
  assert.ok(doneBlock.includes('data-toggle-drawer-done="1"'))
  assert.ok(doneBlock.includes('drawer-done-preview'))
  assert.ok(doneBlock.includes('data-open="${expanded ? \'true\' : \'false\'}"'))
  assert.equal(doneBlock.includes('renderNextStepFlow'), false)
  assert.equal(renderBlock.includes('${esc(item.doneMeans)}'), false)
  assert.equal(renderBlock.includes('○'), false)
})

test('Drawer Proposta 1: Descrição oculta o preview ao expandir e alterna o botão', () => {
  const block = frame.slice(frame.indexOf('function descriptionBlock'), frame.indexOf('function originBadgeHtml'))
  assert.ok(block.includes('formatInlinePlain(description)'))
  assert.ok(block.includes('renderDescriptionHtml(description)'))
  assert.ok(block.includes('data-toggle-description="1"'))
  assert.ok(block.includes("expanded ? 'Recolher descrição ▴' : 'Ver descrição completa ▾'"))
  assert.ok(block.includes('const body = expanded'))
  assert.ok(block.includes('? `<div class="desc-full">${renderDescriptionHtml(description)}</div>`'))
  assert.ok(block.includes(': `<p class="desc-preview" title="${esc(previewText)}">${esc(previewText)}</p>`'))
  const clickBlock = frame.slice(frame.indexOf("drawer.addEventListener('click'"))
  assert.ok(clickBlock.includes('[data-toggle-description]'))
  assert.ok(clickBlock.includes('descriptionExpanded = !descriptionExpanded'))
  assert.ok(clickBlock.includes('renderDrawer()'))
  assert.ok((frame.match(/descriptionExpanded = false/g) ?? []).length >= 3)
  const renderBlock = frame.slice(frame.indexOf('function renderDrawer'), frame.indexOf('function closeDrawer'))
  assert.ok(renderBlock.includes('descriptionHeading(item)'))
  assert.ok(renderBlock.includes('descriptionOriginBadge(item)'))
  assert.ok(renderBlock.includes('descriptionExpanded'))
})

test('Drawer Proposta 1: Descrição usa origem real e suprime fallback do dono com CSS próprio', () => {
  const block = frame.slice(frame.indexOf('function descriptionOrigin'), frame.indexOf('function originBadgeHtml'))
  assert.ok(block.includes('resolveDescriptionOrigin(item.originRequester, item.originVia, item.ownerBotName)'))
  assert.ok(block.includes('desc-origin'))
  assert.ok(block.includes('↗ Via ${esc(via)}'))
  assert.ok(frame.includes("from './data/drawer-text'"))
  assert.match(css, /\.next-flow\s*\{/)
  assert.match(css, /\.next-arrow\s*\{/)
  assert.match(css, /\.done-mark\.is-done\s*\{[^}]*--tf-work-ink/s)
  assert.match(css, /\.done-mark\.is-canceled\s*\{[^}]*--tf-muted/s)
  assert.match(css, /\.desc-callout\.warn\s*\{/)
  assert.match(css, /\.desc-section\s*\{/)
  assert.match(css, /\.desc-origin\s*\{/)
})

test('Topo responsivo: sem TEMPO REAL, tooltip de tempo real no título e sem separador vertical órfão', () => {
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  assert.equal(frame.includes('TEMPO REAL'), false)
  assert.equal(frame.includes('tac-sub'), false)
  assert.equal(css.includes('.tac-sub'), false)
  assert.ok(topBlock.includes('Tempo real · atualizado'))
  assert.ok(topBlock.includes('title="${esc(liveTitle)}"'))
  assert.equal(frame.includes('tac-sep'), false)
  assert.equal(frame.includes('filter-divider'), false)
  assert.equal(css.includes('.tac-sep'), false)
  assert.equal(css.includes('.filter-divider'), false)
})

test('Topo responsivo: KPIs zerados ficam discretos com .is-zero e mantêm cor semântica quando > 0', () => {
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  assert.ok(topBlock.includes("count === 0 ? ' is-zero' : ''"))
  assert.ok(topBlock.includes("chip('needs', 'needs', needsCount"))
  assert.ok(topBlock.includes("chip('working', 'work', counts.working"))
  assert.ok(topBlock.includes("chip('waiting', 'wait', waitingCount"))
  assert.ok(topBlock.includes("chip('local', 'host-local', localCount"))
  assert.ok(topBlock.includes("chip('ssh', 'host-ssh', sshCount"))
  assert.ok(topBlock.includes('scopedBots.filter((bot) => botMatchesErrorQuickFilter(bot)).length'))
  assert.ok(topBlock.includes('const globalHostOptions = buildHostFilterOptions(orderedBots, orderedBots)'))
  assert.ok(topBlock.includes('const localCount = globalHostOptions.localCount'))
  assert.ok(topBlock.includes('const sshCount = globalHostOptions.sshCount'))
  assert.ok(css.includes('.tac-chip.is-zero'))
  const zeroIdx = css.indexOf('.tac-chip.is-zero')
  assert.ok(zeroIdx > css.indexOf('.tac-chip.needs'))
  assert.ok(zeroIdx > css.indexOf('.tac-chip.host-ssh'))
  assert.match(css, /\.tac-chip\.is-zero\s*\{[^}]*color:\s*var\(--tf-muted\);/s)
})

test('Topo slim em 2 faixas: fila, Estado e Motor sempre visíveis, sem toggle ⚙ Filtros', () => {
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  assert.ok(topBlock.includes('class="tac-bar pa-top-wrap"'))
  assert.ok(topBlock.includes('class="tac-row tac-row-1 pa-top"'))
  assert.ok(topBlock.includes('class="tac-row tac-row-2 open pa-filterbar"'))
  assert.ok(topBlock.includes('id="tac-filters"'))
  assert.ok(topBlock.includes('data-dom-key="top-filters"'))
  assert.ok(topBlock.includes('class="pa-hud tac-actions"'))
  assert.ok(topBlock.includes('class="pa-segs pa-segs-queue tac-chip-group tac-chip-group-status"'))
  assert.ok(topBlock.includes('class="pa-segs pa-segs-state tac-group"'))
  assert.ok(topBlock.includes('class="pa-segs pa-segs-engine tac-group"'))
  assert.ok(topBlock.includes("chip('needs', 'needs', needsCount"))
  assert.ok(topBlock.includes("chip('working', 'work', counts.working"))
  assert.ok(topBlock.includes("chip('waiting', 'wait', waitingCount"))
  assert.ok(topBlock.includes("chip('local', 'host-local', localCount"))
  assert.ok(topBlock.includes("chip('ssh', 'host-ssh', sshCount"))
  assert.equal(topBlock.includes('data-toggle-filters'), false)
  assert.equal(topBlock.includes('⚙ Filtros'), false)
  assert.equal(frame.includes('let filtersExpanded'), false)
  assert.equal(frame.includes('filtersExpanded ='), false)
  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"))
  assert.equal(clickBlock.includes('[data-toggle-filters]'), false)
  assert.match(css, /\.pa-top-wrap \.pa-filterbar\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*row;[^}]*flex-wrap:\s*wrap;/s)
  assert.match(css, /\.pa-filterbar \.pa-seg\s*\{[^}]*background:\s*transparent;/s)
  assert.match(css, /\.pa-segs-queue \.pa-seg\.has-count\.needs\s*\{/)
  assert.match(css, /\.pa-segs-queue \.pa-seg\.is-zero\s*\{/)
})

test('Topo slim: ações ↻ preservadas sem 🏠 Bots e responsividade por container query 600px', () => {
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  assert.equal(topBlock.includes('data-home-bots'), false)
  assert.equal(topBlock.includes('🏠 Bots'), false)
  assert.equal(topBlock.includes('homeFallbackBot'), false)
  assert.ok(topBlock.includes('data-refresh="1"'))
  assert.ok(topBlock.includes('title="Atualizar agora"'))
  assert.ok(topBlock.includes('aria-label="Atualizar agora"'))
  assert.ok(topBlock.includes('>↻</button>'))
  assert.ok(topBlock.includes("refreshing ? 'spinning' : ''"))
  assert.ok(topBlock.includes('class="pa-hud tac-actions"'))
  assert.ok(topBlock.includes('class="pa-hud-group tac-chip-group tac-chip-group-host"'))
  assert.ok(topBlock.indexOf('pa-hud-group') < topBlock.indexOf('${sysChip(snap)}'))
  assert.ok(topBlock.indexOf('${sysChip(snap)}') < topBlock.indexOf('data-refresh="1"'))
  assert.equal(frame.includes("'action:home-back'"), false)
  assert.ok(css.includes('.tac-actions { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; margin-left: auto; }'))
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*600px\)\s*\{/)
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*600px\)\s*\{[\s\S]*?\.pa-top-wrap \.pa-filterbar\s*\{[^}]*padding:\s*7px 0 8px;/s)
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*600px\)\s*\{[\s\S]*?\.pa-filter-sep\s*\{\s*display:\s*none;\s*\}/s)
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*600px\)\s*\{[\s\S]*?\.pa-bot-list \.bot-head\.pa-row-main\s*\{[^}]*grid-template-columns:\s*1fr auto;/s)
})

test('Topo slim ≤440px: container queries compactam HUD, filtros, anel e esteira sem overflow', () => {
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*440px\)\s*\{/)
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*440px\)\s*\{[\s\S]*?\.pa-top-wrap \.pa-top\s*\{[^}]*padding:\s*7px 0 8px;/s)
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*440px\)\s*\{[\s\S]*?\.pa-top \.pa-hud-sep\s*\{\s*display:\s*none;\s*\}/s)
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*440px\)\s*\{[\s\S]*?\.pa-hud-chip\s*\{[^}]*padding:\s*2px 6px;[^}]*font-size:\s*10px;/s)
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*440px\)\s*\{[\s\S]*?\.pa-filterbar \.pa-seg\s*\{[^}]*padding:\s*3px 6px;[^}]*font-size:\s*10\.5px;/s)
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*440px\)\s*\{[\s\S]*?\.pa-belt-empty-inline\s*\{[^}]*padding:\s*6px 9px;/s)
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*440px\)\s*\{[\s\S]*?\.pa-ctx-readout\s*\{\s*font-size:\s*10px;\s*\}/s)
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*440px\)\s*\{[\s\S]*?\.pa-bot-list \.bot-chart-area\s*\{\s*height:\s*42px;\s*\}/s)
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*600px\)\s*\{[\s\S]*?\.pa-bot-list \.pa-ctx-col\s*\{[^}]*grid-column:\s*1 \/ -1;[^}]*grid-row:\s*2;/s)
})

test('Topo responsivo: pills de Estado/Motor concisas preservam filtros, contagens, tooltips e ícones oficiais', () => {
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  assert.ok(topBlock.includes('data-bot-filter="working"'))
  assert.ok(topBlock.includes('data-bot-filter="waiting-review"'))
  assert.ok(topBlock.includes('data-bot-filter="non-idle"'))
  assert.ok(topBlock.includes('data-quick="error"'))
  assert.ok(topBlock.includes('data-clear-state="1"'))
  assert.ok(topBlock.includes('>Todos (${total})</button>'))
  assert.ok(topBlock.includes('>Ativos (${counts.working})</button>'))
  assert.ok(topBlock.includes(">Revisão (${counts['waiting-review']})</button>"))
  assert.ok(topBlock.includes(">Não ociosos (${counts['non-idle']})</button>"))
  assert.ok(topBlock.includes('>Bloq. (${blockedCount})</button>'))
  assert.ok(topBlock.includes('title="Bots trabalhando agora (${counts.working}) · clique para filtrar"'))
  assert.ok(topBlock.includes("title=\"Bots aguardando revisão (${counts['waiting-review']}) · clique para filtrar\""))
  assert.ok(topBlock.includes("title=\"Bots não ociosos, com fila ou próximo passo (${counts['non-idle']}) · clique para filtrar\""))
  assert.ok(topBlock.includes('title="Bots bloqueados ou com erro, permissão ou sem crédito (${blockedCount}) · clique para filtrar"'))
  assert.ok(topBlock.includes('data-filter="antigravity"'))
  assert.ok(topBlock.includes('data-filter="opencode"'))
  assert.ok(topBlock.includes("${engineIconTag('antigravity')}Antigravity</button>"))
  assert.ok(topBlock.includes("${engineIconTag('opencode')}OpenCode Go</button>"))
})

test('Drag: card sem draggable fixo no HTML e grip ⋮⋮ controla o arraste preservando reordenação', () => {
  const cardBlock = frame.slice(frame.indexOf('function botCard'), frame.indexOf('interface LegendState'))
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

test('Topo slim: HUD de host, micro-chip CPU/RAM e fila/Estado/Motor em 2 faixas', () => {
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  const row1Start = topBlock.indexOf('<div class="tac-row tac-row-1 pa-top">')
  const row2Start = topBlock.indexOf('<div class="tac-row tac-row-2 open pa-filterbar"')
  assert.ok(row1Start >= 0 && row2Start > row1Start)
  const row1 = topBlock.slice(row1Start, row2Start)
  const row2 = topBlock.slice(row2Start)
  assert.ok(row1.includes('class="pa-hud tac-actions"'))
  assert.ok(row1.includes('class="pa-hud-group tac-chip-group tac-chip-group-host"'))
  assert.ok(row1.includes("chip('local', 'host-local', localCount"))
  assert.ok(row1.includes("chip('ssh', 'host-ssh', sshCount"))
  assert.ok(row1.includes('${sysChip(snap)}'))
  assert.ok(row1.includes('data-refresh="1"'))
  assert.ok(row1.indexOf("chip('local'") < row1.indexOf('${sysChip(snap)}'))
  assert.ok(row1.indexOf('${sysChip(snap)}') < row1.indexOf('data-refresh="1"'))
  assert.equal(row1.includes('data-home-bots'), false)

  assert.ok(row2.includes('class="pa-segs pa-segs-queue tac-chip-group tac-chip-group-status"'))
  assert.deepEqual(
    [...row2.matchAll(/chip\('([^']+)'/g)].map((match) => match[1]),
    ['needs', 'working', 'waiting']
  )
  assert.ok(row2.includes("chip('needs', 'needs', needsCount"))
  assert.ok(row2.includes("chip('working', 'work', counts.working"))
  assert.ok(row2.includes("chip('waiting', 'wait', waitingCount"))
  assert.ok(row2.includes('class="pa-segs pa-segs-state tac-group"'))
  assert.ok(row2.includes('class="pa-segs pa-segs-engine tac-group"'))
  assert.equal(row2.includes('data-toggle-sys'), false)
  assert.equal(row2.includes('sys-chip'), false)

  const chipBlock = frame.slice(frame.indexOf('function sysChip'), frame.indexOf('function sysMeasureResultHtml'))
  assert.ok(chipBlock.includes('class="fbtn sys-chip'))
  assert.ok(chipBlock.includes('data-toggle-sys="1"'))
  assert.ok(chipBlock.includes('aria-controls="tac-sys-popover"'))
  assert.ok(chipBlock.includes('formatSystemPercent(metrics?.host.memoryUsagePercent)'))
  assert.ok(chipBlock.includes(": 'Sys'"))
  assert.ok(chipBlock.includes('systemMetricsTitle(snap)'))
})

test('Micro-chip: popover fecha por padrão, alterna no clique e preserva aberto/resultado entre re-renders', () => {
  assert.equal((frame.match(/sysPopoverOpen: false/g) ?? []).length, 1)
  assert.equal((frame.match(/sysMeasureResult: null/g) ?? []).length, 1)
  assert.ok(frame.includes('sysPopoverOpen: boolean'))
  assert.ok(frame.includes('sysMeasureResult: MemoryDiagnosticsResult | null'))
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  assert.ok(topBlock.includes("${sysPopoverOpen ? sysPopoverHtml(snap) : ''}"))

  const popoverBlock = frame.slice(frame.indexOf('function sysPopoverHtml'), frame.indexOf('function topBar'))
  assert.ok(popoverBlock.includes('class="sys-popover"'))
  assert.ok(popoverBlock.includes('data-sys-popover="1"'))
  assert.ok(popoverBlock.includes('Plugin + Host local'))
  assert.ok(popoverBlock.includes('Host local'))
  assert.ok(popoverBlock.includes('formatBrasiliaClock(metrics.atMs)'))
  assert.ok(popoverBlock.includes('formatSystemBytes(metrics.worker.rssBytes)'))
  assert.ok(popoverBlock.includes('metrics.worker.cpuPercent'))
  assert.ok(popoverBlock.includes('metrics.host.cpuPercent'))
  assert.ok(popoverBlock.includes('metrics.host.memoryUsagePercent'))
  assert.ok(popoverBlock.includes('sysMeasureResultHtml(snap)'))

  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"))
  assert.ok(clickBlock.includes('[data-toggle-sys]'))
  assert.ok(clickBlock.includes('[data-measure-mem]'))
  assert.ok(clickBlock.includes('sysPopoverOpen = !sysPopoverOpen'))
  assert.ok(clickBlock.includes('render()'))
  const snapshotStart = frame.indexOf("orca.plugin.on('snapshot'")
  const snapshotHandler = frame.slice(snapshotStart, frame.indexOf('\n}\n', snapshotStart))
  assert.ok(snapshotHandler.includes('snapshot = payload'))
  assert.ok(snapshotHandler.includes('render()'))
  assert.equal(snapshotHandler.includes('sysPopoverOpen ='), false)
  assert.equal(snapshotHandler.includes('sysMeasureResult ='), false)
})

test('Medir Orca & Remote: dispara action:diagnostics-memory, mostra Medindo…/disabled e resultado com BRT', () => {
  const popoverBlock = frame.slice(frame.indexOf('function sysPopoverHtml'), frame.indexOf('function topBar'))
  assert.ok(popoverBlock.includes('data-measure-mem="1"'))
  assert.ok(popoverBlock.includes("'Medindo…'"))
  assert.ok(popoverBlock.includes('Medir Orca & ${remoteName}'))
  assert.ok(popoverBlock.includes("'Medir Orca'"))
  assert.ok(popoverBlock.includes('disabled'))

  const measureBlock = frame.slice(
    frame.indexOf('async function measureMemory'),
    frame.indexOf('async function manualRefresh')
  )
  assert.ok(measureBlock.includes("orca.plugin.request('action:diagnostics-memory')"))
  assert.ok(measureBlock.includes('sysMeasuring = true'))
  assert.ok(measureBlock.includes('sysMeasuring = false'))
  assert.ok(measureBlock.includes('sysMeasureResult = fallbackMeasureResult(error)'))
  assert.ok(frame.includes('function fallbackMeasureResult'))
  assert.ok(frame.includes("remote: emptyMemorySide(false, 'Ambiente remoto indisponível')"))

  const resultBlock = frame.slice(
    frame.indexOf('function sysMeasureResultHtml'),
    frame.indexOf('function sysPopoverHtml')
  )
  assert.ok(resultBlock.includes('sys-meter-label">Orca local<'))
  assert.ok(resultBlock.includes('<span class="sys-meter-label">${esc(remoteName)}</span>'))
  assert.ok(resultBlock.includes('sys-meter-value'))
  assert.ok(resultBlock.includes('load 1m'))
  assert.ok(resultBlock.includes('remoteName} indisponível'))
  assert.ok(resultBlock.includes('measuredAtBrt'))
  assert.ok(resultBlock.includes('data-sys-local="1"'))
  assert.ok(resultBlock.includes('data-sys-remote="1"'))
  assert.ok(resultBlock.includes('is-offline'))

  const protocol = readFileSync(resolve(import.meta.dirname, 'protocol.ts'), 'utf8')
  assert.ok(protocol.includes("'action:diagnostics-memory'"))
})

test('Micro-chip: title em BRT detalha RAM/CPU do host e RSS/CPU do worker', () => {
  const titleBlock = frame.slice(frame.indexOf('function systemMetricsTitle'), frame.indexOf('function sysChip'))
  assert.ok(titleBlock.includes('Host local: RAM'))
  assert.ok(titleBlock.includes('CPU host:'))
  assert.ok(titleBlock.includes('Worker Orca: RSS'))
  assert.ok(titleBlock.includes('formatBrasiliaClock(atMs)'))
  assert.ok(titleBlock.includes('formatSystemPercent(host.cpuPercent)'))
  assert.ok(titleBlock.includes('formatSystemBytes(worker.rssBytes)'))
  assert.ok(titleBlock.includes('formatSystemPercent(worker.cpuPercent)'))
  assert.ok(frame.includes('snap.systemMetrics'))
})

test('CSS do micro-chip/popover cobre popover contido em <=440px e compacta o label', () => {
  assert.match(css, /\.fbtn\.sys-chip\s*\{[^}]*color:\s*var\(--tf-muted\);/s)
  assert.match(css, /\.sys-chip-short\s*\{\s*display:\s*none;\s*\}/s)
  assert.match(
    css,
    /\.sys-popover\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow-wrap:\s*anywhere;/s
  )
  assert.match(
    css,
    /\.sys-result-line\s*\{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;/s
  )
  for (const prefix of ['@container cockpit']) {
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    assert.match(
      css,
      new RegExp(
        `${escaped}\\s*\\(max-width:\\s*440px\\)\\s*\\{[\\s\\S]*?\\.fbtn\\.sys-chip\\s*\\{[^}]*padding:\\s*3px 6px;[^}]*font-size:\\s*10px;`,
        's'
      )
    )
    assert.match(
      css,
      new RegExp(
        `${escaped}\\s*\\(max-width:\\s*440px\\)\\s*\\{[\\s\\S]*?\\.sys-chip-full\\s*\\{\\s*display:\\s*none;\\s*\\}[\\s\\S]*?\\.sys-chip-short\\s*\\{\\s*display:\\s*inline;`,
        's'
      )
    )
    assert.match(
      css,
      new RegExp(
        `${escaped}\\s*\\(max-width:\\s*440px\\)\\s*\\{[\\s\\S]*?\\.sys-popover\\s*\\{[^}]*padding:\\s*7px 8px;`,
        's'
      )
    )
  }
})

test('helpers BRT e formatação de sistema: relógio GMT-3, bytes e percentual', () => {
  assert.equal(formatBrasiliaClock(Date.UTC(2026, 11, 15, 14, 25, 10)), '11:25:10 BRT')
  assert.equal(formatBrasiliaClock(null), '—')
  assert.equal(formatSystemBytes(0), '0 B')
  assert.equal(formatSystemBytes(1024), '1 KB')
  assert.equal(formatSystemBytes(1536), '1,5 KB')
  assert.equal(formatSystemBytes(16 * 1024 ** 3), '16 GB')
  assert.equal(formatSystemBytes(null), '—')
  assert.equal(formatSystemPercent(52.5), '53%')
  assert.equal(formatSystemPercent(null), '—')
})

test('pt-BR com vírgula: GB, CPU % do Orca local e load sem mistura de ponto e vírgula', () => {
  const gib = 1024 ** 3
  assert.equal(formatSystemBytes(Math.round(15.4 * gib)), '15,4 GB')
  assert.equal(formatSystemBytes(Math.round(31.7 * gib)), '31,7 GB')
  assert.equal(formatSystemBytes(Math.round(2.4 * gib)), '2,4 GB')
  assert.equal(formatSystemBytes(Math.round(3.4 * gib)), '3,4 GB')
  assert.equal(formatSystemBytes(Math.round(8.8 * gib)), '8,8 GB')
  assert.equal(formatSystemBytes(1536), '1,5 KB')
  for (const value of [
    formatSystemBytes(Math.round(15.4 * gib)),
    formatSystemBytes(Math.round(3.4 * gib)),
    formatCpuPercent(3.41),
    formatLoadAverage(0.06)
  ]) {
    assert.equal(value.includes('.'), false)
  }
  assert.equal(formatCpuNumber(3.41), '3,4')
  assert.equal(formatCpuNumber(3), '3')
  assert.equal(formatCpuNumber(null), '—')
  assert.equal(formatCpuPercent(3.41), '3,4%')
  assert.equal(formatCpuPercent(3), '3%')
  assert.equal(formatCpuPercent(null), '—')
  assert.equal(formatLoadAverage(0.06), '0,06')
  assert.equal(formatLoadAverage(2.5), '2,50')
  assert.equal(formatLoadAverage(null), '—')

  const resultBlock = frame.slice(
    frame.indexOf('function sysMeasureResultHtml'),
    frame.indexOf('function sysPopoverHtml')
  )
  assert.ok(resultBlock.includes('CPU ${formatCpuPercent(result.local.totalCpu)}'))
  assert.ok(resultBlock.includes('formatLoadAverage(remoteHost?.loadAverage1m)'))
  assert.equal(resultBlock.includes('formatCpuNumber(result.local.totalCpu)$'), false)
  const titleBlock = frame.slice(frame.indexOf('function systemMetricsTitle'), frame.indexOf('function sysChip'))
  assert.ok(titleBlock.includes('formatSystemBytes(host.usedMemBytes)'))
  assert.ok(titleBlock.includes('formatSystemBytes(worker.rssBytes)'))
  assert.equal(/formatSystemBytes\([^)]*\)\s*\}?[^`\n]*GB/.test(titleBlock), false)
})

test('Medição sob demanda: horário único HH:MM BRT com relativo no cabeçalho e sem sufixo repetido nas linhas', () => {
  const resultBlock = frame.slice(
    frame.indexOf('function sysMeasureResultHtml'),
    frame.indexOf('function sysPopoverHtml')
  )
  assert.ok(resultBlock.includes('Medição sob demanda'))
  assert.ok(resultBlock.includes('formatBrasiliaHourMinute(result.measuredAtMs)'))
  assert.ok(resultBlock.includes('formatRelativeAgoMinute(result.measuredAtMs, now)'))
  assert.ok(resultBlock.includes('data-sys-measure-at="${result.measuredAtMs}"'))
  assert.ok(resultBlock.includes('data-relative-at="${result.measuredAtMs}"'))
  assert.ok(resultBlock.includes('data-relative-kind="measure"'))
  assert.equal(resultBlock.includes('result.local.collectedAtBrt'), false)
  assert.equal(resultBlock.includes('result.remote.collectedAtBrt'), false)
  assert.equal(/sys-result-at[^<]*\([^)]*:\d{2}:\d{2} BRT/.test(resultBlock), false)
  assert.equal(resultBlock.includes('measuredAtBrt'), true)
  const tickBlock = frame.slice(frame.indexOf('function refreshRelativeTimes'), frame.indexOf('function stopRelativeTicker'))
  assert.ok(tickBlock.includes("kind === 'measure'"))
  assert.ok(tickBlock.includes('formatRelativeAgoMinute(at, now)'))
  assert.ok(tickBlock.includes("[data-sys-measure-at]"))
  assert.ok(tickBlock.includes('.title ='))

  assert.equal(formatBrasiliaHourMinute(Date.UTC(2026, 11, 15, 15, 38, 0)), '12:38 BRT')
  assert.equal(formatBrasiliaHourMinute(null), '—')
  const base = Date.UTC(2026, 11, 15, 12, 38, 0)
  assert.equal(formatRelativeAgoMinute(base, base + 30_000), 'há <1m')
  assert.equal(formatRelativeAgoMinute(base, base + 120_000), 'há 2m')
  assert.equal(formatRelativeAgoMinute(base, base + 2 * 3_600_000), 'há 2h')
  assert.equal(formatRelativeAgoMinute(undefined, base), '')
})

test('Medição sob demanda: Orca local e Remote usam grade de 2 colunas .sys-meter preservando data-sys e is-offline', () => {
  const resultBlock = frame.slice(
    frame.indexOf('function sysMeasureResultHtml'),
    frame.indexOf('function sysPopoverHtml')
  )
  assert.ok(resultBlock.includes('class="sys-meter sys-result-line${result.local.ok ? \'\' : \' is-offline\'}" data-sys-local="1"'))
  assert.ok(resultBlock.includes('class="sys-meter sys-result-line${result.remote.ok ? \'\' : \' is-offline\'}" data-sys-remote="1"'))
  assert.ok(resultBlock.includes('<span class="sys-meter-label">Orca local</span>'))
  assert.ok(resultBlock.includes('<span class="sys-meter-label">${esc(remoteName)}</span>'))
  assert.equal(resultBlock.includes('Orca local: RAM'), false)
  assert.equal(resultBlock.includes('Remote: RAM'), false)
  const popoverBlock = frame.slice(frame.indexOf('function sysPopoverHtml'), frame.indexOf('function topBar'))
  assert.ok(popoverBlock.includes('class="sys-meter"'))
  assert.ok(popoverBlock.includes('<span class="sys-meter-label">Plugin</span>'))
  assert.ok(popoverBlock.includes('<span class="sys-meter-label">Host local</span>'))
  assert.ok(popoverBlock.includes('sys-meter-value'))
  assert.match(css, /\.sys-meter\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*78px minmax\(0,\s*1fr\);/s)
  assert.match(css, /\.sys-meter-label\s*\{[^}]*color:\s*var\(--tf-muted\);/s)
  assert.match(css, /\.sys-meter-value\s*\{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;/s)
  for (const prefix of ['@container cockpit']) {
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    assert.match(
      css,
      new RegExp(
        `${escaped}\\s*\\(max-width:\\s*440px\\)\\s*\\{[\\s\\S]*?\\.sys-meter\\s*\\{\\s*grid-template-columns:\\s*1fr;\\s*gap:\\s*1px;\\s*\\}`,
        's'
      )
    )
  }
})

test('RAM semântica: faixas <75 neutro, 75–87 âmbar is-warn e >=88 vermelho is-danger no chip e no Remote', () => {
  assert.equal(memorySeverityClass(0), '')
  assert.equal(memorySeverityClass(74), '')
  assert.equal(memorySeverityClass(74.9), '')
  assert.equal(memorySeverityClass(75), 'is-warn')
  assert.equal(memorySeverityClass(78), 'is-warn')
  assert.equal(memorySeverityClass(87), 'is-warn')
  assert.equal(memorySeverityClass(88), 'is-danger')
  assert.equal(memorySeverityClass(100), 'is-danger')
  assert.equal(memorySeverityClass(null), '')
  assert.equal(memorySeverityClass(Number.NaN), '')

  const chipBlock = frame.slice(frame.indexOf('function sysChip'), frame.indexOf('function sysMeasureResultHtml'))
  assert.ok(chipBlock.includes('memorySeverityClass(metrics?.host.memoryUsagePercent, thresholds)'))
  assert.ok(chipBlock.includes('resolveThresholds(snap.thresholds)'))
  assert.ok(chipBlock.includes('toneClass'))
  assert.ok(chipBlock.includes('class="fbtn sys-chip pa-hud-metrics mono${sysPopoverOpen ? \' is-open\' : \'\'}${toneClass}"'))
  const resultBlock = frame.slice(
    frame.indexOf('function sysMeasureResultHtml'),
    frame.indexOf('function sysPopoverHtml')
  )
  assert.ok(resultBlock.includes('memorySeverityClass(remoteHost?.memoryUsagePercent, thresholds)'))
  assert.ok(resultBlock.includes('resolveThresholds(snap.thresholds)'))
  assert.ok(resultBlock.includes('class="sys-pct${remoteTone ? ` ${remoteTone}` : \'\'}"'))
  assert.ok(resultBlock.includes('formatSystemPercent(remoteHost.memoryUsagePercent)'))

  assert.match(css, /\.fbtn\.sys-chip\.is-warn\s*\{[^}]*color:\s*var\(--tf-needs-ink\);/s)
  assert.match(css, /\.fbtn\.sys-chip\.is-danger\s*\{[^}]*color:\s*var\(--tf-error-ink\);/s)
  assert.match(css, /\.sys-pct\.is-warn\s*\{[^}]*color:\s*var\(--tf-needs-ink\);/s)
  assert.match(css, /\.sys-pct\.is-danger\s*\{[^}]*color:\s*var\(--tf-error-ink\);/s)
})

test('CPU semântica: faixas <70 neutro, 70–87 laranja is-warn e >=88 vermelho is-danger no chip, popover e botão', () => {
  assert.equal(cpuSeverityClass(0), '')
  assert.equal(cpuSeverityClass(69.9), '')
  assert.equal(cpuSeverityClass(70), 'is-warn')
  assert.equal(cpuSeverityClass(75), 'is-warn')
  assert.equal(cpuSeverityClass(87.9), 'is-warn')
  assert.equal(cpuSeverityClass(88), 'is-danger')
  assert.equal(cpuSeverityClass(100), 'is-danger')
  assert.equal(cpuSeverityClass(null), '')
  assert.equal(cpuSeverityClass(undefined), '')
  assert.equal(cpuSeverityClass(Number.NaN), '')
  assert.equal(combineSeverityClass('', ''), '')
  assert.equal(combineSeverityClass('', 'is-warn'), 'is-warn')
  assert.equal(combineSeverityClass('is-warn', ''), 'is-warn')
  assert.equal(combineSeverityClass('is-warn', 'is-danger'), 'is-danger')
  assert.equal(combineSeverityClass('is-danger', 'is-warn'), 'is-danger')
  assert.equal(combineSeverityClass('', null, undefined), '')

  const helperStart = frame.indexOf('function sysChipMetricSpans')
  const helperBlock = frame.slice(
    helperStart,
    frame.indexOf('function sysChip(snap', helperStart)
  )
  assert.ok(helperBlock.includes('class="sys-chip-metric${ramTone ? ` ${ramTone}` : \'\'}"'))
  assert.ok(helperBlock.includes('class="sys-chip-metric${cpuTone ? ` ${cpuTone}` : \'\'}"'))
  assert.ok(helperBlock.includes('RAM ${esc(ramPct)}'))
  assert.ok(helperBlock.includes('CPU ${esc(cpuPct)}'))
  assert.ok(helperBlock.includes('${ramText}</span> · <span'))
  assert.ok(helperBlock.includes('${cpuText}</span>'))

  const chipBlock = frame.slice(
    frame.indexOf('function sysChip'),
    frame.indexOf('function sysMeasureResultHtml')
  )
  assert.ok(chipBlock.includes('memorySeverityClass(metrics?.host.memoryUsagePercent, thresholds)'))
  assert.ok(chipBlock.includes('cpuSeverityClass(metrics?.host.cpuPercent)'))
  assert.ok(chipBlock.includes('combineSeverityClass(ramTone, cpuTone)'))
  assert.ok(chipBlock.includes('formatSystemPercent(metrics?.host.cpuPercent)'))
  assert.ok(chipBlock.includes('sysChipMetricSpans(ramPct, cpuPct, ramTone, cpuTone, true)'))
  assert.ok(chipBlock.includes('sysChipMetricSpans(ramPct, cpuPct, ramTone, cpuTone, false)'))
  assert.ok(chipBlock.includes('class="fbtn sys-chip pa-hud-metrics mono${sysPopoverOpen ? \' is-open\' : \'\'}${toneClass}"'))
  assert.ok(chipBlock.includes(": 'Sys'"))

  const patchBlock = frame.slice(
    frame.indexOf('function patchTelemetryDom'),
    frame.indexOf('function render()')
  )
  assert.ok(patchBlock.includes('cpuSeverityClass(metrics?.host.cpuPercent)'))
  assert.ok(patchBlock.includes('combineSeverityClass(ramTone, cpuTone)'))
  assert.ok(patchBlock.includes('const full = chip.querySelector<HTMLElement>(\'.sys-chip-full\')'))
  assert.ok(patchBlock.includes('const short = chip.querySelector<HTMLElement>(\'.sys-chip-short\')'))
  assert.ok(patchBlock.includes('full.innerHTML = hasHost'))
  assert.ok(patchBlock.includes('short.innerHTML = hasHost'))
  assert.ok(patchBlock.includes('sysChipMetricSpans(ramPct, cpuPct, ramTone, cpuTone, true)'))
  assert.ok(patchBlock.includes('sysChipMetricSpans(ramPct, cpuPct, ramTone, cpuTone, false)'))

  const popoverBlock = frame.slice(
    frame.indexOf('function sysPopoverHtml'),
    frame.indexOf('function topBar')
  )
  assert.ok(popoverBlock.includes('memorySeverityClass(metrics.host.memoryUsagePercent, thresholds)'))
  assert.ok(popoverBlock.includes('cpuSeverityClass(metrics.host.cpuPercent)'))
  assert.ok(popoverBlock.includes('class="sys-pct${hostRamTone ? ` ${hostRamTone}` : \'\'}"'))
  assert.ok(popoverBlock.includes('class="sys-pct${hostCpuTone ? ` ${hostCpuTone}` : \'\'}"'))

  assert.match(css, /\.sys-chip-metric\.is-warn\s*\{\s*color:\s*var\(--tf-needs-ink\);\s*\}/s)
  assert.match(css, /\.sys-chip-metric\.is-danger\s*\{\s*color:\s*var\(--tf-error-ink\);\s*\}/s)
  assert.match(css, /\.fbtn\.sys-chip\.is-warn\s*\{[^}]*color:\s*var\(--tf-needs-ink\);/s)
  assert.match(css, /\.fbtn\.sys-chip\.is-danger\s*\{[^}]*color:\s*var\(--tf-error-ink\);/s)
})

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
  const cardBlock = frame.slice(frame.indexOf('function botCard'), frame.indexOf('interface LegendState'))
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

test('Barra superior .tac-bar pa-top-wrap sem botão 🏠 Bots, preservando Team Flow, HUD Local/SSH, chip RAM e ↻', () => {
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  const barStart = topBlock.indexOf('<div class="tac-bar pa-top-wrap">')
  assert.ok(barStart >= 0)
  const barBlock = topBlock.slice(barStart)
  assert.equal(barBlock.includes('data-home-bots'), false)
  assert.equal(barBlock.includes('🏠 Bots'), false)
  assert.equal(barBlock.includes('home-back'), false)
  assert.ok(barBlock.includes('<span class="live-dot pa-live-dot"></span>'))
  assert.ok(barBlock.includes('<span class="tac-title">Team Flow</span>'))
  assert.ok(barBlock.includes('class="tac-row tac-row-1 pa-top"'))
  assert.ok(barBlock.includes('class="tac-row tac-row-2 open pa-filterbar"'))
  for (const key of ['needs', 'working', 'waiting', 'local', 'ssh']) {
    assert.ok(barBlock.includes(`chip('${key}'`))
  }
  assert.ok(barBlock.includes('${sysChip(snap)}'))
  assert.ok(barBlock.includes('data-refresh="1"'))
  assert.ok(barBlock.includes('>↻</button>'))
  assert.equal(barBlock.includes('data-toggle-filters'), false)
  assert.equal(barBlock.includes('⚙ Filtros'), false)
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
  const cardEnd = frame.indexOf('interface LegendState')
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
  const helpers = readFileSync(resolve(import.meta.dirname, 'data/view-helpers.ts'), 'utf8')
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
  assert.ok(threadBlock.includes('data-toggle-thread="${esc(worker.dispatchId)}"'))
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
  assert.ok(frame.includes('Pendências que dependem de ${esc(ownerDisplayName(snap))}'))
  assert.ok(frame.includes("return 'Descrição · Pedido direto'"))
  assert.ok(frame.includes('Pergunta para você'))
  assert.ok(frame.includes('Medir Orca & ${remoteName}'))
  assert.ok(frame.includes("'Sem ambiente remoto configurado — somente host local'"))
  assert.ok(css.includes('--tf-host-remote'))
  assert.ok(css.includes('.tac-chip.host-remote'))
})

test('Barra superior .pa-hud tac-actions mantém host, chip de sistema e refresh sem file input ou blueprint; exportações usam orca.files.saveAs', () => {
  const html = readFileSync(resolve(import.meta.dirname, 'panel.html'), 'utf8')
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  const actionsStart = topBlock.indexOf('<div class="pa-hud tac-actions">')
  assert.ok(actionsStart >= 0)
  const actionsEnd = topBlock.indexOf("${sysPopoverOpen ? sysPopoverHtml(snap) : ''}", actionsStart)
  assert.ok(actionsEnd > actionsStart)
  const actionsBlock = topBlock.slice(actionsStart, actionsEnd)
  assert.ok(actionsBlock.includes('class="pa-hud-group tac-chip-group tac-chip-group-host"'))
  assert.ok(actionsBlock.includes('${sysChip(snap)}'))
  assert.ok(actionsBlock.includes('${alertsSnoozeControlHtml(snap, str)}'))
  assert.ok(actionsBlock.includes('data-refresh="1"'))
  assert.equal(actionsBlock.includes('data-toggle-filters'), false)
  assert.equal(actionsBlock.includes('data-export-diag'), false)
  assert.equal(actionsBlock.includes('data-export-item'), false)
  assert.equal(actionsBlock.includes('bp-btn'), false)
  assert.equal(actionsBlock.includes('type="file"'), false)
  assert.equal(html.includes('<input'), false)
  assert.equal(css.includes('.bp-btn'), false)
  assert.ok(frame.includes('orca.files?.saveAs'))
  assert.ok(frame.includes('buildSanitizedDiagnosticsJson(snap, sysMeasureResult)'))
  assert.equal(frame.includes('buildItemDossierMarkdown'), false)
  assert.equal(frame.includes('data-export-item'), false)
  assert.equal(frame.includes('Exportar MD'), false)
  assert.equal(frame.includes('exportItemDossier'), false)
})

test('Estado vazio (0 bots): renderiza onboarding em 2 passos com Team Lead, servidores pareados opt-in e recarregar', () => {
  const onboardingBlock = frame.slice(
    frame.indexOf('function emptyOnboardingCard'),
    frame.indexOf('async function activatePairedServer')
  )
  assert.ok(frame.includes('snap.bots.length === 0'))
  assert.ok(frame.includes('emptyOnboardingCard(snap)'))
  assert.ok(onboardingBlock.includes('data-empty-onboarding="1"'))
  assert.ok(onboardingBlock.includes('STARTER_TEAM_LEAD_COMMAND'))
  assert.equal((onboardingBlock.match(/class="onboarding-step"/g) ?? []).length, 2)
  assert.ok(onboardingBlock.includes('data-activate-paired='))
  assert.ok(onboardingBlock.includes('data-refresh="1"'))
  assert.ok(frame.includes("orca.plugin.request('settings:activate-paired-server'"))
})

test('Bloco D1: hover do grid é reconciliado com o DOM após render() para não prender botsGridHovered', () => {
  const helpers = frame.slice(frame.indexOf('function orderedBotsForDisplay'), frame.indexOf('function botsSection')) + '\n' + frame.slice(frame.indexOf('function handleBotsGridEnter'), frame.indexOf('function render(): void'))
  assert.ok(helpers.includes("typeof grid.matches === 'function'"))
  assert.ok(helpers.includes("grid.matches(':hover')"))
  const bindBlock = helpers.slice(helpers.indexOf('function bindBotsGridHover'))
  assert.ok(bindBlock.includes('botsGridHovered = false'))
  assert.ok(bindBlock.includes('frozenBotOrderIds = null'))
  assert.ok(bindBlock.includes('render()'))
  const renderBlock = frame.slice(frame.indexOf('function render()'), frame.indexOf('type InspectorIconName'))
  assert.ok(renderBlock.includes('patchContainerHtml('))
  assert.equal(renderBlock.includes('root.innerHTML ='), false)
  assert.ok(renderBlock.indexOf('patchContainerHtml(') < renderBlock.indexOf('bindBotsGridHover()'))
})

test('Bloco D2: Escape fecha popover e Drawer, e renderDrawer limpa selectedItem órfão via closeDrawer', () => {
  const escapeStart = frame.indexOf("document.addEventListener('keydown'")
  const escapeEnd = frame.indexOf("document.addEventListener('click'")
  const escapeBlock = frame.slice(escapeStart, escapeEnd)
  assert.ok(escapeBlock.includes("key !== 'Escape'"))
  assert.ok(escapeBlock.includes('closeSysPopover()'))
  assert.ok(escapeBlock.includes('selectedItem !== null'))
  assert.ok(escapeBlock.includes('closeDrawer()'))
  const renderDrawerBlock = frame.slice(frame.indexOf('function renderDrawer'), frame.indexOf('function closeDrawer'))
  assert.ok(renderDrawerBlock.includes('if (!item)'))
  assert.ok(renderDrawerBlock.includes('closeDrawer()'))
  assert.equal(/if\s*\(!item\)\s*\{\s*drawer\.hidden = true/.test(renderDrawerBlock), false)
  const closeBlock = frame.slice(frame.indexOf('function closeDrawer'), frame.indexOf('let toastEl'))
  assert.ok(closeBlock.includes('selectedItem = null'))
  assert.ok(closeBlock.includes('descriptionExpanded = false'))
  assert.ok(closeBlock.includes('drawer.hidden = true'))
})

test('Bloco D3: Enter em botão nativo data-open-item não duplica a abertura no keydown', () => {
  const keydownBlock = frame.slice(
    frame.indexOf("root.addEventListener('keydown'"),
    frame.indexOf('const SYS_POPOVER_CLOSED')
  )
  assert.ok(keydownBlock.includes("target.closest('button, a')"))
  assert.ok(keydownBlock.includes('const nativeInteractive'))
  assert.ok(keydownBlock.includes("if (key === 'Enter' && nativeInteractive) return"))
  assert.ok(keydownBlock.includes('if (isSpace) event.preventDefault()'))
  assert.ok(keydownBlock.includes('renderDrawer()'))
})

test('Bloco D4: botCountSummary prioriza needsYouCount antes de waiting', () => {
  const summaryBlock = frame.slice(frame.indexOf('function botCountSummary'), frame.indexOf('function botSubtitle'))
  const needsIdx = summaryBlock.indexOf('bot.needsYouCount > 0')
  const waitingIdx = summaryBlock.indexOf('waiting > 0')
  assert.ok(needsIdx > 0 && waitingIdx > needsIdx)
  assert.ok(summaryBlock.includes('return `${bot.needsYouCount} needs you`'))
  assert.ok(summaryBlock.includes('return `${waiting} espera`'))
})

test('Bloco D5: shell.openExternal só dispara para http(s) e exibe toast de aviso para esquema inválido', () => {
  const helperStart = frame.indexOf('function openExternalUrl')
  assert.ok(helperStart >= 0)
  const helperBlock = frame.slice(helperStart, frame.indexOf('function handleImageError', helperStart))
  assert.ok(helperBlock.includes('^https?:'))
  assert.ok(helperBlock.includes('.test(target)'))
  assert.ok(helperBlock.includes('showToast('))
  assert.ok(helperBlock.includes("orca.host.call('shell.openExternal', { url: target })"))
  assert.equal((frame.match(/shell\.openExternal/g) ?? []).length, 1)
  assert.equal((frame.match(/openExternalUrl\(target\.dataset\.openExternal\)/g) ?? []).length, 2)
  const rootClickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"), frame.indexOf('function emptyMemorySide'))
  assert.ok(rootClickBlock.includes('openExternalUrl(target.dataset.openExternal)'))
  const drawerClickBlock = frame.slice(frame.indexOf("drawer.addEventListener('click'"))
  assert.ok(drawerClickBlock.includes('openExternalUrl(target.dataset.openExternal)'))
})

test('Bloco D6: sem alertas visuais de modelo (⚠, is-warn, model-nonstandard e borda âmbar por modelo)', () => {
  assert.equal(frame.includes('model-nonstandard'), false)
  assert.equal(frame.includes('model-unspecified'), false)
  assert.equal(frame.includes('botHasModelAttention'), false)
  assert.equal(frame.includes('engineModelStatusClass'), false)
  assert.equal(frame.includes('function modelPill('), false)
  const displayBlock = frame.slice(frame.indexOf('function workerModelDisplay'), frame.indexOf('function workerModelHtml'))
  assert.equal(displayBlock.includes('⚠'), false)
  assert.equal(displayBlock.includes('is-warn'), false)
  assert.ok(displayBlock.includes("className: 'is-default'"))
  const ownerBlock = frame.slice(frame.indexOf('function ownerDisplayHtml'), frame.indexOf('function sessionValueHtml'))
  assert.ok(ownerBlock.includes('class="owner-model is-default"'))
  assert.equal(ownerBlock.includes('model-nonstandard'), false)
  const botModelBlock = frame.slice(frame.indexOf('function botModelPill'), frame.indexOf('function statusPill'))
  assert.ok(botModelBlock.includes('class="pill bot-model model is-default"'))
  assert.equal(css.includes('model-nonstandard'), false)
  assert.equal(css.includes('model-unspecified'), false)
  assert.equal(css.includes('.thread-model.is-warn'), false)
  assert.ok(css.includes('.thread-model {'))
  assert.ok(css.includes('.owner-model {'))
})

test('Fase 2 B5B: peek de terminal no worker usa estado em memória, render browser-safe e ações terminal-peek/focus/close', () => {
  assert.ok(frame.includes("from './data/terminal-peek-view'"))
  assert.ok(frame.includes('Map<string, TerminalPeekViewState>'))
  assert.ok(frame.includes('openTerminalPeeks'))
  assert.ok(frame.includes('shouldOfferTerminalPeek'))
  const threadBlock = frame.slice(
    frame.indexOf('function workerThread'),
    frame.indexOf('function botCountSummary')
  )
  assert.ok(threadBlock.includes('shouldOfferTerminalPeek(worker, now, staleThresholdMs)'))
  assert.ok(threadBlock.includes('data-peek-terminal="${esc(worker.workspaceId)}"'))
  assert.ok(threadBlock.includes('data-peek-host="${esc(worker.hostId ?? \'\')}"'))
  assert.ok(threadBlock.includes('>Terminal</button>'))
  assert.ok(threadBlock.includes('renderTerminalPeekHtml(peekState, activeLocale)'))
  assert.ok(threadBlock.indexOf('renderTerminalPeekHtml(peekState, activeLocale)') > threadBlock.indexOf('</div>'))

  const peekStart = frame.indexOf('async function loadTerminalPeek')
  const peekEnd = frame.indexOf('async function saveExportFile')
  const peekBlock = frame.slice(peekStart, peekEnd)
  assert.ok(peekBlock.includes("orca.plugin.request('action:terminal-peek'"))
  assert.ok(peekBlock.includes('workspaceId,'))
  assert.ok(peekBlock.includes('hostId: hostId || null'))
  assert.ok(peekBlock.includes('loading: true'))
  assert.ok(peekBlock.includes('loading: false'))
  assert.ok(peekBlock.includes('result'))
  assert.ok(peekBlock.includes('render()'))
  assert.ok(peekBlock.includes("orca.plugin.request('action:terminal-focus'"))
  assert.ok(peekBlock.includes('terminalId,'))
  assert.ok(peekBlock.includes('showToast(str.terminalFocusFailed('))
  assert.ok(peekBlock.includes('openTerminalPeeks.delete(id)'))
  assert.ok(peekBlock.includes('function closeTerminalPeek'))

  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"), frame.indexOf('function emptyMemorySide'))
  assert.ok(clickBlock.includes('[data-peek-terminal]'))
  assert.ok(clickBlock.includes('[data-focus-terminal]'))
  assert.ok(clickBlock.includes('[data-close-peek]'))
  assert.ok(clickBlock.includes('loadTerminalPeek('))
  assert.ok(clickBlock.includes('focusTerminal('))
  assert.ok(clickBlock.includes('closeTerminalPeek('))
})

test('Fase 2 B5B: barra de busca, filtro de repositório e atalhos / e Ctrl+K foram removidos da UI', () => {
  assert.equal(frame.includes("from './data/cockpit-search'"), false)
  assert.equal(frame.includes('let searchQuery'), false)
  assert.equal(frame.includes('let repoFilter'), false)
  assert.equal(frame.includes('renderSearchBarHtml'), false)
  assert.equal(frame.includes('searchBarHtml'), false)
  assert.equal(frame.includes('extractRepoOptions'), false)
  assert.equal(frame.includes('matchesItemSearch'), false)
  assert.equal(frame.includes('matchesBotSearch'), false)
  assert.equal(frame.includes('data-search-input'), false)
  assert.equal(frame.includes('data-clear-search'), false)
  assert.equal(frame.includes("addEventListener('input'"), false)
  assert.equal(frame.includes("addEventListener('change'"), false)
  assert.equal(frame.includes('target.dataset?.searchInput'), false)
  assert.equal(frame.includes("target.dataset?.repoFilter === undefined"), false)
  assert.equal(frame.includes('activeSearchInputElement'), false)
  assert.equal(frame.includes('isTextEntryTarget'), false)
  assert.equal(frame.includes('isSlashShortcut'), false)
  assert.equal(frame.includes('isCtrlK'), false)
  assert.equal(frame.includes('Buscar #item, PR, repo, branch, bot'), false)
  assert.equal(frame.includes('Todos os repos'), false)
  assert.equal(frame.includes('data-pr-ci-filter'), false)
  assert.equal(frame.includes('prci-btn'), false)
  assert.equal(frame.includes('tac-group-prci'), false)

  const renderBlock = frame.slice(frame.indexOf('function render()'), frame.indexOf('type InspectorIconName'))
  assert.equal(renderBlock.includes('activeSearchInputElement'), false)
  assert.equal(renderBlock.includes('searchBarHtml'), false)
  assert.equal(renderBlock.includes('data-search-input'), false)
  assert.ok(renderBlock.includes('${bodyHtml}'))

  const shortcutsStart = frame.indexOf("document.addEventListener('keydown'")
  const shortcutsEnd = frame.indexOf("document.addEventListener('click'")
  const shortcutsBlock = frame.slice(shortcutsStart, shortcutsEnd)
  assert.equal(shortcutsBlock.includes('searchQuery'), false)
  assert.equal(shortcutsBlock.includes('data-search-input'), false)
  assert.equal(shortcutsBlock.includes('activeSearchInputElement'), false)
  assert.ok(shortcutsBlock.includes("key !== 'Escape'"))
  assert.ok(shortcutsBlock.includes('closeSysPopover()'))
  assert.ok(shortcutsBlock.includes('selectedItem !== null'))
  assert.ok(shortcutsBlock.includes('closeDrawer()'))

  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"), frame.indexOf('function emptyMemorySide'))
  assert.equal(clickBlock.includes('data-clear-search'), false)
  assert.equal(clickBlock.includes('data-pr-ci-filter'), false)
})

test('Fase 2 B5B: popover .diag clicável, reset de cache e exportação JSON via orca.files.saveAs', () => {
  assert.ok(frame.includes("from './data/diagnostics-export'"))
  assert.ok(frame.includes('diagPopoverOpen: false'))
  assert.ok(frame.includes('data-toggle-diag="1"'))
  assert.ok(frame.includes('role="button"'))
  assert.ok(frame.includes('tabindex="0"'))
  assert.ok(frame.includes('renderDiagnosticsPopoverHtml(snap, activeLocale)'))
  assert.ok(frame.includes("orca.plugin.request('bridge:reset-cache')"))
  assert.ok(frame.includes('buildSanitizedDiagnosticsJson(snap, sysMeasureResult)'))
  assert.ok(frame.includes("'team-flow-diagnostics.json'"))
  assert.ok(frame.includes("orca.files?.saveAs"))
  assert.ok(frame.includes("outcome === 'unavailable'"))
  assert.ok(frame.includes("outcome === 'cancelled'"))

  const resetBlock = frame.slice(frame.indexOf('async function resetBridgeCache'), frame.indexOf('/** Fallback síncrono de cópia'))
  assert.ok(resetBlock.includes("orca.plugin.request('bridge:reset-cache')"))
  assert.ok(resetBlock.includes('isSnapshotPayload(next)'))
  assert.ok(resetBlock.includes('applyIncomingSnapshot(next)'))
  assert.ok(resetBlock.includes('diagPopoverOpen = false'))
  assert.ok(resetBlock.includes('showToast(str.bridgeCacheReset)'))
  assert.ok(resetBlock.includes('str.bridgeCacheResetFailed('))

  const drawerBlock = frame.slice(frame.indexOf('function renderDrawer'), frame.indexOf('function closeDrawer'))
  assert.ok(drawerBlock.includes('const topActions = `${workspaceTopButton}${chatButton}${homeButton}${backlogMenu}`'))
  assert.ok(drawerBlock.includes('data-toggle-drawer-menu="1"'))
  assert.ok(drawerBlock.includes('class="inspector-menu-wrap"'))
  assert.ok(drawerBlock.includes('class="inspector-menu" role="menu"'))
  assert.ok(drawerBlock.includes("'mini-btn drawer-backlog-btn inspector-menu-item'"))
  assert.ok(drawerBlock.includes('<button class="close" data-close-drawer="1" title="Fechar" aria-label="Fechar">✕</button>'))
  assert.equal(drawerBlock.includes('data-export-item'), false)
  assert.equal(drawerBlock.includes('Exportar MD'), false)
  assert.equal(drawerBlock.includes('exportMdLabel'), false)
  assert.equal(drawerBlock.includes('exportMarkdownButton'), false)
  assert.equal(drawerBlock.includes('exportItemDossier'), false)
  assert.equal(frame.includes('data-export-item'), false)
  assert.equal(frame.includes('Exportar MD'), false)
  assert.equal(frame.includes('exportItemDossier'), false)
  assert.equal(frame.includes('buildItemDossierMarkdown'), false)

  const drawerClick = frame.slice(frame.indexOf("drawer.addEventListener('click'"))
  assert.equal(drawerClick.includes('[data-export-item]'), false)
  assert.equal(drawerClick.includes('exportItemDossier'), false)
  assert.equal(drawerClick.includes('target.dataset.exportItem'), false)

  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"), frame.indexOf('function emptyMemorySide'))
  for (const attr of ['[data-toggle-diag]', '[data-close-diag]', '[data-reset-bridge-cache]', '[data-export-diag]']) {
    assert.ok(clickBlock.includes(attr), `handler raiz deveria cobrir ${attr}`)
  }
  assert.ok(clickBlock.includes('diagPopoverOpen = !diagPopoverOpen'))
  assert.ok(clickBlock.includes('resetBridgeCache()'))
  assert.ok(clickBlock.includes('exportDiagnosticsJson()'))
})

test('Fase 2 B5B: BOTS DO TIME sem faixa redundante Em handoff e limiares configuráveis', () => {
  assert.equal(frame.includes('renderHandoffsBarHtml'), false)
  assert.equal(frame.includes('handoffs-bar'), false)
  assert.equal(frame.includes('Em handoff ('), false)
  const renderBlock = frame.slice(frame.indexOf('function render()'), frame.indexOf('type InspectorIconName'))
  assert.equal(renderBlock.includes('handoffsStrip'), false)
  assert.equal(renderBlock.includes('HANDOFFS ATIVOS'), false)
  const botsSectionBlock = frame.slice(frame.indexOf('function botsSection'), frame.indexOf('function currentViewKey'))
  assert.equal(botsSectionBlock.includes('handoffsBar'), false)
  assert.equal(botsSectionBlock.includes('data-dom-key="handoffs-bar"'), false)
  assert.equal(frame.includes('renderHandoffsStripHtml'), false)

  assert.ok(frame.includes('const thresholds = resolveThresholds(snap.thresholds)'))
  assert.ok(frame.includes('const staleThresholdMs = thresholds.staleOutputSeconds * 1000'))
  assert.ok(frame.includes('memorySeverityClass(metrics?.host.memoryUsagePercent, thresholds)'))
  assert.ok(frame.includes('memorySeverityClass(remoteHost?.memoryUsagePercent, thresholds)'))
  assert.ok(frame.includes('isStaleOutput(worker, now, staleThresholdMs)'))
  assert.ok(frame.includes('data-stale-ms="${staleThresholdMs}"'))
  const tickBlock = frame.slice(frame.indexOf('function refreshRelativeTimes'), frame.indexOf('function stopRelativeTicker'))
  assert.ok(tickBlock.includes('el.dataset.staleMs'))
  assert.ok(tickBlock.includes('thresholdMs'))
  assert.ok(frame.includes('thresholds.staleOutputSeconds * 1000'))
})

test('Fase 2 B5B: CSS cobre handoffs, peek, popover diag e cursor sem busca/PR-CI, alertas de modelo ou blueprint', () => {
  for (const removed of [
    '.search-bar',
    '.search-input',
    '.search-clear',
    '.repo-select',
    '.search-count',
    '.prci-btn',
    '.prci-count',
    '.tac-group-prci'
  ]) {
    assert.equal(css.includes(removed), false, `CSS não deveria conter ${removed}`)
  }
  for (const selector of [
    '.handoff-link-pill',
    '.bot-home-live',
    '.bot-home-prompt',
    '.bot-card.handoff-highlight',
    '.terminal-peek',
    '.terminal-peek-head',
    '.terminal-peek-title',
    '.terminal-peek-stamp',
    '.terminal-peek-actions',
    '.terminal-peek-out',
    '.terminal-peek-loading',
    '.terminal-peek-error',
    '.terminal-peek-note',
    '.diag-popover',
    '.diag-header',
    '.diag-sources',
    '.diag-badge',
    '.diag-popover-actions',
    '.diag-action'
  ]) {
    assert.ok(css.includes(selector), `CSS deveria conter ${selector}`)
  }
  for (const removed of [
    '.handoffs-bar',
    '.handoffs-bar-label',
    '.handoffs-bar-pills',
    '.handoff-pill',
    '.handoff-item-badge',
    '.handoff-bot',
    '.handoff-avatar',
    '.thread-head-badges'
  ]) {
    assert.equal(css.includes(removed), false, `CSS não deveria conter ${removed}`)
  }
  assert.match(css, /\.diag\s*\{[^}]*cursor:\s*pointer;/s)
  assert.equal(css.includes('.bp-btn'), false)
  assert.equal(css.includes('model-nonstandard'), false)
  assert.equal(css.includes('model-unspecified'), false)
  assert.equal(css.includes('.thread-model.is-warn'), false)
})

test('P2: Peek de terminal guarda sequência por workspace e descarta resposta tardia ou antiga', () => {
  assert.ok(frame.includes('terminalPeekReqSeq: new Map<string, number>()'))
  const peekBlock = frame.slice(
    frame.indexOf('async function loadTerminalPeek'),
    frame.indexOf('async function focusTerminal')
  )
  assert.ok(peekBlock.includes("const workspaceId = (workspaceIdRaw ?? '').trim()"))
  assert.ok(peekBlock.includes('if (!workspaceId) return'))
  const seqIdx = peekBlock.indexOf('const reqSeq = (terminalPeekReqSeq.get(workspaceId) ?? 0) + 1')
  const requestIdx = peekBlock.indexOf("orca.plugin.request('action:terminal-peek'")
  assert.ok(seqIdx > 0 && requestIdx > seqIdx)
  assert.ok(peekBlock.includes('terminalPeekReqSeq.set(workspaceId, reqSeq)'))
  const staleGuard =
    'if (terminalPeekReqSeq.get(workspaceId) !== reqSeq || !openTerminalPeeks.has(workspaceId)) return'
  assert.equal(peekBlock.split(staleGuard).length - 1, 2)
  const tryIdx = peekBlock.indexOf('try {')
  const catchIdx = peekBlock.indexOf('} catch (error) {')
  const tryBlock = peekBlock.slice(tryIdx, catchIdx)
  const catchBlock = peekBlock.slice(catchIdx)
  assert.ok(tryBlock.includes(staleGuard))
  assert.ok(tryBlock.indexOf('loading: false') > tryBlock.indexOf(staleGuard))
  assert.ok(catchBlock.includes(staleGuard))
  assert.ok(catchBlock.indexOf('loading: false') > catchBlock.indexOf(staleGuard))

  const closeStart = frame.indexOf('function closeTerminalPeek')
  const closeBlock = frame.slice(closeStart, frame.indexOf('async function saveExportFile', closeStart))
  assert.ok(closeBlock.includes("const id = (workspaceId ?? '').trim()"))
  assert.ok(closeBlock.includes('if (!id) return'))
  assert.ok(closeBlock.includes('terminalPeekReqSeq.set(id, (terminalPeekReqSeq.get(id) ?? 0) + 1)'))
  assert.ok(closeBlock.includes('openTerminalPeeks.delete(id)'))
  assert.ok(closeBlock.includes('render()'))
})

test('P2: clique fora fecha .diag-popover com render único quando os popovers fecham juntos', () => {
  const clickStart = frame.indexOf("document.addEventListener('click'")
  const clickBlock = frame.slice(clickStart, frame.indexOf("root.addEventListener('click'", clickStart))
  assert.ok(clickStart > frame.indexOf("key !== 'Escape'"))
  assert.ok(clickBlock.includes('.diag-popover, [data-toggle-diag]'))
  assert.ok(clickBlock.includes('#tac-sys-popover'))
  assert.ok(clickBlock.includes('[data-toggle-sys]'))
  assert.ok(clickBlock.includes('diagPopoverOpen = false'))
  assert.ok(clickBlock.includes('sysPopoverOpen = SYS_POPOVER_CLOSED'))
  assert.equal((clickBlock.match(/render\(\)/g) ?? []).length, 1)
})

type FrameMockListener = (event: any) => void

function frameCamelToKebab(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

class FrameMockElement {
  id = ''
  dataset: Record<string, string> = {}
  attributes = new Set<string>()
  parentElement: FrameMockElement | null = null
  textContent = ''
  title = ''
  className = ''
  hidden = false
  disabled = false
  firstElementChild: FrameMockElement | null = null
  style: Record<string, string> = {}
  value = ''
  listeners = new Map<string, FrameMockListener[]>()
  renderCount = 0
  classList = {
    add: () => undefined,
    remove: () => undefined,
    contains: () => false
  }
  private html = ''

  constructor(options: { id?: string; dataset?: Record<string, string>; className?: string } = {}) {
    this.id = options.id ?? ''
    this.dataset = { ...(options.dataset ?? {}) }
    this.className = options.className ?? ''
    for (const key of Object.keys(this.dataset)) {
      this.attributes.add(`data-${frameCamelToKebab(key)}`)
    }
  }

  get innerHTML(): string {
    return this.html
  }

  set innerHTML(value: string) {
    this.html = value
    this.renderCount += 1
  }

  addEventListener(type: string, listener: FrameMockListener): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, listener: FrameMockListener): void {
    const list = this.listeners.get(type)
    if (!list) return
    this.listeners.set(
      type,
      list.filter((candidate) => candidate !== listener)
    )
  }

  dispatch(type: string, event: any): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event)
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name)
  }

  setAttribute(name: string, value: string): void {
    this.attributes.add(name)
    ;(this as unknown as Record<string, unknown>)[name] = value
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name)
  }

  querySelector(): FrameMockElement | null {
    return null
  }

  querySelectorAll(): FrameMockElement[] {
    return []
  }

  closest(selector: string): FrameMockElement | null {
    const parts = selector
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    for (let node: FrameMockElement | null = this; node; node = node.parentElement) {
      if (parts.some((part) => node?.matchesSelector(part))) return node
    }
    return null
  }

  matchesSelector(selector: string): boolean {
    if (selector === '*') return true
    const attributeMatch = /^\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i.exec(selector)
    if (attributeMatch) {
      if (!this.attributes.has(attributeMatch[1])) return false
      if (attributeMatch[2] === undefined) return true
      const property = attributeMatch[1]
        .slice(5)
        .replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
      return String((this as unknown as Record<string, unknown>)[property] ?? '') === attributeMatch[2]
    }
    if (selector.startsWith('#')) return this.id === selector.slice(1)
    if (selector.startsWith('.')) {
      return this.className.split(/\s+/).includes(selector.slice(1))
    }
    return false
  }

  appendChild(): void {
    return undefined
  }

  remove(): void {
    return undefined
  }

  contains(): boolean {
    return false
  }

  focus(): void {
    return undefined
  }

  replaceWith(): void {
    return undefined
  }
}

function createFrameDom(
  initialSnapshot: TelemetrySnapshot,
  request: (name: string, payload?: any) => Promise<unknown>
): {
  root: FrameMockElement
  documentListeners: Map<string, FrameMockListener[]>
  dispose: () => void
} {
  const root = new FrameMockElement()
  const drawer = new FrameMockElement()
  const backdrop = new FrameMockElement()
  const elements = new Map<string, FrameMockElement>([
    ['root', root],
    ['drawer', drawer],
    ['drawer-backdrop', backdrop]
  ])
  const documentListeners = new Map<string, FrameMockListener[]>()
  const windowListeners = new Map<string, FrameMockListener[]>()
  const documentMock = {
    hidden: true,
    activeElement: null,
    body: new FrameMockElement(),
    documentElement: { style: { setProperty: () => undefined } },
    getElementById: (id: string) => elements.get(id) ?? null,
    addEventListener: (type: string, listener: FrameMockListener) => {
      const list = documentListeners.get(type) ?? []
      list.push(listener)
      documentListeners.set(type, list)
    },
    removeEventListener: (type: string, listener: FrameMockListener) => {
      const list = documentListeners.get(type)
      if (!list) return
      documentListeners.set(
        type,
        list.filter((candidate) => candidate !== listener)
      )
    },
    createElement: () => new FrameMockElement(),
    getSelection: () => null,
    execCommand: () => false
  }
  const windowMock = {
    addEventListener: (type: string, listener: FrameMockListener) => {
      const list = windowListeners.get(type) ?? []
      list.push(listener)
      windowListeners.set(type, list)
    },
    removeEventListener: () => undefined
  }
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: (name: string, payload?: any) => {
        if (name === 'snapshot:initial') return Promise.resolve(initialSnapshot)
        return request(name, payload)
      },
      on: () => ({ dispose: () => undefined })
    }
  }
  const bindings = ['document', 'window', 'orca'] as const
  const previous = new Map<string, unknown>()
  for (const key of bindings) previous.set(key, (globalThis as Record<string, unknown>)[key])
  ;(globalThis as Record<string, unknown>).document = documentMock
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  return {
    root,
    documentListeners,
    dispose: () => {
      for (const key of bindings) {
        const value = previous.get(key)
        if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
        else (globalThis as Record<string, unknown>)[key] = value
      }
    }
  }
}

function dispatchFrameDocumentEvent(
  listeners: Map<string, FrameMockListener[]>,
  type: string,
  event: any
): void {
  for (const listener of [...(listeners.get(type) ?? [])]) listener(event)
}

function peekPanelSnapshot(): TelemetrySnapshot {
  const worker: WorkerExecution = {
    dispatchId: 'ctx_demo_a',
    taskId: 'task-demo-a',
    parentBotId: 'bot-demo',
    parentBotName: 'Bot Demo',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · modelo-demo',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: 'ws-demo-a',
    workspaceLabel: 'feat-demo-a',
    state: 'working',
    startedAtMs: Date.UTC(2026, 0, 15, 12, 0, 0)
  }
  const bot: BotNode = {
    id: 'bot-demo',
    folder: 'bot-demo',
    name: 'Bot Demo',
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode',
    modelLabel: 'OpenCode Go · modelo-demo',
    modelStatus: 'standard',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 0,
    activeWorkers: [worker],
    openItemsCount: 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local'
  }
  return {
    generatedAtMs: Date.UTC(2026, 0, 15, 12, 30, 0),
    revision: 1,
    bots: [bot],
    sessionBots: {},
    items: [],
    edges: [],
    summary: { needsYou: 0, inProgress: 0, waiting: 0, activeWorkersLocal: 1, activeWorkersSsh: 0 },
    warnings: []
  }
}

test('P2: Peek fecha em voo sem reabrir e requisição concorrente antiga não sobrescreve a mais recente', async () => {
  const snapshot = peekPanelSnapshot()
  const pendingPeeks: Array<{
    workspaceId: string
    resolve: (value: unknown) => void
    reject: (error: unknown) => void
  }> = []
  const dom = createFrameDom(snapshot, async (name, payload) => {
    if (name === 'action:terminal-peek') {
      return new Promise((resolve, reject) => {
        pendingPeeks.push({ workspaceId: String(payload?.workspaceId ?? ''), resolve, reject })
      })
    }
    return { ok: true }
  })
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 4; turn += 1) await Promise.resolve()
  }
  const clickRoot = (target: FrameMockElement): void => dom.root.dispatch('click', { target })
  const clickDocument = (target: FrameMockElement): void =>
    dispatchFrameDocumentEvent(dom.documentListeners, 'click', { target })
  const peekTarget = (workspaceId: string): FrameMockElement =>
    new FrameMockElement({ dataset: { peekTerminal: workspaceId, peekHost: 'local' } })
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.ok(dom.root.innerHTML.includes('cockpit'))

    clickRoot(peekTarget('ws-demo-a'))
    assert.equal(pendingPeeks.length, 1)
    assert.ok(dom.root.innerHTML.includes('data-peek-workspace="ws-demo-a"'))
    const closeTarget = new FrameMockElement({ dataset: { closePeek: 'ws-demo-a' } })
    clickRoot(closeTarget)
    assert.equal(dom.root.innerHTML.includes('data-peek-workspace="ws-demo-a"'), false)
    const renderAfterResolveClose = dom.root.renderCount
    pendingPeeks[0].resolve({ ok: true, lines: ['RESPOSTA-TARDIA'], capturedAtMs: Date.now() })
    await settle()
    assert.equal(dom.root.renderCount, renderAfterResolveClose)
    assert.equal(dom.root.innerHTML.includes('RESPOSTA-TARDIA'), false)
    assert.equal(dom.root.innerHTML.includes('data-peek-workspace="ws-demo-a"'), false)

    clickRoot(peekTarget('ws-demo-a'))
    assert.equal(pendingPeeks.length, 2)
    clickRoot(closeTarget)
    const renderAfterRejectClose = dom.root.renderCount
    pendingPeeks[1].reject(new Error('falha tardia'))
    await settle()
    assert.equal(dom.root.renderCount, renderAfterRejectClose)
    assert.equal(dom.root.innerHTML.includes('falha tardia'), false)
    assert.equal(dom.root.innerHTML.includes('data-peek-workspace="ws-demo-a"'), false)

    clickRoot(peekTarget('ws-demo-a'))
    assert.equal(pendingPeeks.length, 3)
    clickRoot(peekTarget('ws-demo-a'))
    assert.equal(pendingPeeks.length, 4)
    pendingPeeks[3].resolve({ ok: true, lines: ['MAIS-RECENTE'], capturedAtMs: Date.now() })
    await settle()
    assert.ok(dom.root.innerHTML.includes('MAIS-RECENTE'))
    pendingPeeks[2].resolve({ ok: true, lines: ['ANTIGA'], capturedAtMs: Date.now() })
    await settle()
    assert.ok(dom.root.innerHTML.includes('MAIS-RECENTE'))
    assert.equal(dom.root.innerHTML.includes('ANTIGA'), false)

    const diagToggle = new FrameMockElement({ dataset: { toggleDiag: '1' } })
    clickRoot(diagToggle)
    assert.ok(dom.root.innerHTML.includes('class="diag-popover"'))
    clickDocument(new FrameMockElement({ className: 'diag-popover' }))
    assert.ok(dom.root.innerHTML.includes('class="diag-popover"'))
    const renderBeforeOutside = dom.root.renderCount
    clickDocument(new FrameMockElement())
    assert.equal(dom.root.innerHTML.includes('class="diag-popover"'), false)
    assert.equal(dom.root.renderCount, renderBeforeOutside + 1)

    clickRoot(diagToggle)
    clickDocument(diagToggle)
    assert.ok(dom.root.innerHTML.includes('class="diag-popover"'))
    clickRoot(diagToggle)
    assert.equal(dom.root.innerHTML.includes('class="diag-popover"'), false)

    const sysToggle = new FrameMockElement({ dataset: { toggleSys: '1' } })
    clickRoot(sysToggle)
    assert.ok(dom.root.innerHTML.includes('id="tac-sys-popover"'))
    clickDocument(new FrameMockElement({ className: 'sys-popover' }))
    assert.ok(dom.root.innerHTML.includes('id="tac-sys-popover"'))
    const renderBeforeSysOutside = dom.root.renderCount
    clickDocument(new FrameMockElement())
    assert.equal(dom.root.innerHTML.includes('id="tac-sys-popover"'), false)
    assert.equal(dom.root.renderCount, renderBeforeSysOutside + 1)

    clickRoot(sysToggle)
    clickRoot(diagToggle)
    assert.ok(dom.root.innerHTML.includes('id="tac-sys-popover"'))
    assert.ok(dom.root.innerHTML.includes('class="diag-popover"'))
    const renderBeforeBothClose = dom.root.renderCount
    clickDocument(new FrameMockElement())
    assert.equal(dom.root.innerHTML.includes('id="tac-sys-popover"'), false)
    assert.equal(dom.root.innerHTML.includes('class="diag-popover"'), false)
    assert.equal(dom.root.renderCount, renderBeforeBothClose + 1)
  } finally {
    dom.dispose()
  }
})

test('Fase 3 B4B: aba Ativos (N)/Finalizados carrega histórico sob demanda com janela, desfecho, atualizar e sequência', () => {
  assert.ok(frame.includes("itemsTab: 'active' | 'backlog' | 'completed'"))
  assert.ok(frame.includes("doneHistoryWindow: '12h'"))
  assert.ok(frame.includes("doneHistoryOutcome: 'all'"))
  assert.ok(frame.includes('doneHistorySeq: 0'))
  assert.ok(frame.includes('selectedDoneItem: DoneHistoryItem | null'))
  assert.ok(frame.includes('data-items-tab="active"'))
  assert.ok(frame.includes('data-items-tab="completed"'))
  assert.ok(frame.includes('${esc(str.tabActive)} (${activeItems.length})'))
  assert.ok(frame.includes('data-items-tab="backlog"'))
  assert.ok(frame.includes('Backlog (${backlogEntries.length})'))
  assert.ok(frame.includes('${esc(str.tabCompleted)}'))
  for (const attr of [
    'data-history-outcome="done"',
    'data-history-outcome="cancelled"',
    'data-refresh-history="1"',
    'data-open-done-item="${esc(item.key)}"'
  ]) {
    assert.ok(frame.includes(attr), `markup deveria conter ${attr}`)
  }
  const tabBlock = frame.slice(frame.indexOf('function pipeline('), frame.indexOf('function relativeAgo'))
  assert.ok(tabBlock.includes('itemsTab === \'active\''))
  assert.ok(tabBlock.indexOf('data-items-tab="active"') < tabBlock.indexOf('data-items-tab="completed"'))

  const loadBlock = frame.slice(
    frame.indexOf('async function loadDoneHistory'),
    frame.indexOf('async function snoozeAlerts')
  )
  assert.ok(loadBlock.includes("orca.plugin.request('action:items-history', {"))
  assert.ok(loadBlock.includes('window: requestedWindow,'))
  assert.ok(loadBlock.includes('force'))
  assert.ok(loadBlock.includes('const seq = doneHistorySeq'))
  assert.ok(loadBlock.includes('doneHistoryLoading = true'))
  assert.ok(loadBlock.includes('doneHistoryLoading = false'))
  assert.ok(loadBlock.includes('doneHistoryError = null'))
  assert.ok(loadBlock.includes('doneHistoryLoadedWindow = requestedWindow'))
  assert.ok((loadBlock.match(/if \(seq !== doneHistorySeq\) return/g) ?? []).length >= 2)
  assert.ok(loadBlock.includes('doneHistoryItems = Array.isArray(result.items) ? result.items : []'))
  assert.ok(loadBlock.includes('doneHistoryTruncated = result.truncated === true'))

  const panelBlock = frame.slice(
    frame.indexOf('function doneHistoryPanelHtml'),
    frame.indexOf('function pipeline(')
  )
  assert.ok(panelBlock.includes('filterDoneHistoryItems(doneHistoryItems, {'))
  for (const piece of [
    'window: activeWindow',
    'outcome: doneHistoryOutcome',
    'botId: selectedBotId',
    'now: Date.now()'
  ]) {
    assert.ok(panelBlock.includes(piece), `filtro local deveria incluir ${piece}`)
  }
  for (const windowKey of ['12h', '24h', '7d']) {
    assert.ok(panelBlock.includes(`data-history-window="\${option.key}"`))
    assert.ok(panelBlock.includes(`key: '${windowKey}'`))
  }
  assert.equal(panelBlock.includes("key: '30d'"), false)
  assert.equal(panelBlock.includes("key: 'all'"), false)
  assert.equal(panelBlock.includes('query: searchQuery'), false)
  assert.equal(panelBlock.includes('repoFilter'), false)
  assert.ok(panelBlock.includes('str.historyLoading'))
  assert.ok(panelBlock.includes('str.historyError(doneHistoryError)'))
  assert.ok(panelBlock.includes('str.historyEmpty'))
  assert.ok(panelBlock.includes('str.historyTruncated'))
  assert.ok(frame.includes('str.statusDone'))
  assert.ok(frame.includes('str.statusCancelled'))

  const clickBlock = frame.slice(
    frame.indexOf("root.addEventListener('click'"),
    frame.indexOf('function emptyMemorySide')
  )
  assert.ok(clickBlock.includes('target.dataset.itemsTab'))
  assert.ok(clickBlock.includes('void loadDoneHistory(false)'))
  assert.ok(clickBlock.includes('void loadDoneHistory(true)'))
  assert.ok(clickBlock.includes('const nextOutcome = target.dataset.historyOutcome as DoneHistoryOutcome'))
  assert.ok(clickBlock.includes("doneHistoryOutcome = doneHistoryOutcome === nextOutcome ? 'all' : nextOutcome"))

  const closeBlock = frame.slice(frame.indexOf('function closeDrawer'), frame.indexOf('let toastEl'))
  assert.ok(closeBlock.includes('selectedDoneItem = null'))
  const renderDrawerBlock = frame.slice(
    frame.indexOf('function renderDrawer'),
    frame.indexOf('function closeDrawer')
  )
  assert.ok(renderDrawerBlock.includes('selectedDoneItem === null'))
  assert.ok(renderDrawerBlock.includes('doneHistoryItemToDrawerItem(doneItem, snapshot.bots)'))
  assert.ok(renderDrawerBlock.includes('doneItem && doneCloseNote'))
  assert.ok(renderDrawerBlock.includes('str.closeNoteLabel'))
  assert.ok(renderDrawerBlock.includes("botOpenButton('Home ↗', sessionChat)"))
  assert.ok(frame.includes('if (selectedItem !== null || selectedDoneItem !== null) renderDrawer()'))
  assert.equal(frame.includes('Exportar MD'), false)
  assert.equal(renderDrawerBlock.includes('Exportar MD'), false)

  const closedAt = Date.UTC(2026, 11, 14, 12, 0, 0)
  const doneItem: DoneHistoryItem = {
    key: 'bot#7',
    number: 7,
    title: 'Entrega concluída',
    status: 'done',
    ownerBotId: 'bot',
    ownerBotName: 'Bot',
    closeNote: 'Validado com sucesso',
    repoName: 'acme/repo',
    linkedPrUrl: 'https://github.com/acme/repo/pull/42',
    linkedPrNumber: 42,
    linkedPrState: 'merged',
    createdAtMs: closedAt - 60_000,
    updatedAtMs: closedAt,
    closedAtMs: closedAt
  }
  const drawerItem = doneHistoryItemToDrawerItem(doneItem, [])
  assert.equal(drawerItem.waitText, 'Validado com sucesso')
  assert.equal(drawerItem.fullDescription, 'Validado com sucesso')
  assert.equal(drawerItem.linkedPrUrl, 'https://github.com/acme/repo/pull/42')
  assert.equal(
    filterDoneHistoryItems([doneItem], {
      window: '24h',
      outcome: 'done',
      query: 'Entrega',
      repoFilter: 'acme/repo',
      botId: 'bot',
      now: closedAt + 3_600_000
    }).length,
    1
  )
  assert.equal(
    filterDoneHistoryItems([doneItem], {
      window: '24h',
      outcome: 'cancelled',
      now: closedAt + 3_600_000
    }).length,
    0
  )
})

test('Fase 3 B4B: filtros PR/CI removidos da UI mantendo Abrir Checks e classificação pura do módulo', () => {
  assert.equal(frame.includes('let prCiFilter'), false)
  assert.equal(frame.includes('PrCiFilter'), false)
  assert.equal(frame.includes('tac-group-prci'), false)
  assert.equal(frame.includes('data-pr-ci-filter'), false)
  assert.equal(frame.includes('prci-btn'), false)
  assert.equal(frame.includes('prCiCounts'), false)
  assert.equal(frame.includes('countPrCiFilters'), false)
  assert.equal(frame.includes('matchesPrCiFilter'), false)
  assert.equal(frame.includes('str.prCiGroup'), false)
  for (const strKey of ['str.prCiFailing', 'str.prCiReady', 'str.prCiPending']) {
    assert.ok(frame.includes(strKey), `${strKey} permanece no aviso do link Abrir Checks`)
  }
  const visibleBlock = frame.slice(
    frame.indexOf('function visibleItems'),
    frame.indexOf('function botMatchesErrorQuickFilter')
  )
  assert.equal(visibleBlock.includes('matchesPrCiFilter'), false)
  assert.equal(visibleBlock.includes('if (prCiFilter'), false)
  assert.ok(visibleBlock.includes('filterVisibleItems(items, bots, {'))
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  assert.equal(topBlock.includes('tac-group-prci'), false)
  assert.equal(topBlock.includes('data-pr-ci-filter'), false)
  assert.ok(topBlock.includes('data-bot-filter="working"'))
  assert.ok(topBlock.includes('data-filter="antigravity"'))
  assert.ok(topBlock.includes('${alertsSnoozeControlHtml(snap, str)}'))
  assert.equal(css.includes('.prci-btn'), false)
  assert.equal(css.includes('.prci-count'), false)
  assert.equal(css.includes('.tac-group-prci'), false)

  const drawerBlock = frame.slice(
    frame.indexOf('function renderDrawer'),
    frame.indexOf('function closeDrawer')
  )
  assert.ok(drawerBlock.includes('const checksUrl = prChecksUrlFor(item.linkedPrUrl)'))
  assert.ok(drawerBlock.includes('const checksLink = checksUrl'))
  assert.ok(drawerBlock.includes('data-open-external="${esc(checksUrl)}"'))
  assert.ok(drawerBlock.includes('str.openChecks'))
  assert.ok(drawerBlock.includes("${checksNote}${checksLink}"))
  assert.ok(drawerBlock.includes('const prCiState = classifyItemPrCi(item, prCiContext)'))

  assert.equal(
    prChecksUrlFor('https://github.com/acme/repo/pull/42'),
    'https://github.com/acme/repo/pull/42/checks'
  )
  assert.equal(prChecksUrlFor('https://github.com/acme/repo/issues/42'), null)
  assert.equal(prChecksUrlFor('https://gitlab.com/acme/repo/pull/42'), null)
  assert.equal(prChecksUrlFor('javascript:alert(1)'), null)
  assert.equal(prChecksUrlFor(null), null)

  const base: TaskFlowItem = {
    number: 1,
    title: 'Falha CI',
    ownerBotId: 'bot',
    ownerBotName: 'Bot',
    currentStage: 'pr',
    nextStepLabel: 'Corrigir CI',
    status: 'waiting',
    progressPct: 50,
    linkedDispatches: [],
    linkedPrUrl: 'https://github.com/acme/repo/pull/1',
    linkedPrNumber: 1,
    linkedPrState: 'open',
    linkedPrChecks: 'failure',
    updatedAtMs: Date.UTC(2026, 11, 14, 12, 0, 0)
  }
  const readyItem: TaskFlowItem = {
    ...base,
    number: 2,
    title: 'Pronto',
    linkedPrUrl: 'https://github.com/acme/repo/pull/2',
    linkedPrNumber: 2,
    linkedPrChecks: 'success'
  }
  const pendingItem: TaskFlowItem = {
    ...base,
    number: 3,
    title: 'Rodando CI',
    linkedPrUrl: 'https://github.com/acme/repo/pull/3',
    linkedPrNumber: 3,
    linkedPrChecks: 'pending'
  }
  const noPrItem: TaskFlowItem = {
    number: 4,
    title: 'Sem PR',
    ownerBotId: 'bot',
    ownerBotName: 'Bot',
    currentStage: 'author',
    nextStepLabel: 'Abrir PR',
    status: 'in-progress',
    progressPct: 30,
    linkedDispatches: [],
    updatedAtMs: Date.UTC(2026, 11, 14, 12, 0, 0)
  }
  const items = [base, readyItem, pendingItem, noPrItem]
  const context = buildPrCiContext([], items)
  assert.equal(classifyItemPrCi(base, context), 'failing')
  assert.equal(classifyItemPrCi(readyItem, context), 'ready')
  assert.equal(classifyItemPrCi(pendingItem, context), 'pending')
  assert.equal(classifyItemPrCi(noPrItem, context), 'no-pr')
  assert.deepEqual(countPrCiFilters(items, context), {
    all: 4,
    failing: 1,
    ready: 1,
    pending: 1,
    'no-pr': 1
  })
  for (const filter of ['failing', 'ready', 'pending', 'no-pr'] as PrCiFilter[]) {
    const matched = items.filter((item) => matchesPrCiFilter(item, filter, context))
    assert.equal(matched.length, 1, `filtro ${filter}`)
  }
  assert.equal(items.filter((item) => matchesPrCiFilter(item, 'all', context)).length, 4)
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
  assert.ok(drawerBlock.includes('drawerFooter(item)'))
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
  assert.ok(footerBlock.includes('formatDrawerFooterStamps(item.createdAtMs, activeAtMs, relativeNow())'))
  assert.ok(footerBlock.includes('item.lastActivityAtMs ?? item.updatedAtMs'))
  assert.ok(footerBlock.includes('orca orchestration worker-show --dispatch ${dispatchId}'))
  assert.ok(footerBlock.includes('Copiar worker-show'))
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

test('Card v2: chip only-icon do agente usa PNG oficial/glifo neutro e não exibe texto de provedor', () => {
  const symbolBlock = frame.slice(
    frame.indexOf('function engineShortPill'),
    frame.indexOf('function botModelPill')
  )
  assert.ok(symbolBlock.includes('class="pill sym"'))
  assert.ok(symbolBlock.includes('agentIconFor(raw || bot.agent)'))
  assert.ok(symbolBlock.includes('<img src="${esc(assetUrl(src))}" alt=""'))
  assert.ok(symbolBlock.includes('class="sym-fallback"') && symbolBlock.includes('⚙'))
  assert.equal(symbolBlock.includes('engineLabel('), false)
  assert.equal(symbolBlock.includes('engineIconTag('), false)
  assert.equal(symbolBlock.includes('oc">'), false)
  assert.equal(symbolBlock.includes('ag">'), false)
  assert.ok(symbolBlock.includes('title="${esc(title)}"'))
  assert.equal(agentIconFor('opencode'), 'assets/agent-icons/opencode.png')
  assert.equal(agentIconFor('claude'), 'assets/agent-icons/openclaude.png')
  assert.equal(agentIconFor('copilot'), 'assets/agent-icons/copilot.png')
  assert.equal(agentIconFor('cursor'), 'assets/agent-icons/cursor.png')
  assert.equal(agentIconFor('gemini'), 'assets/agent-icons/gemini.png')
  assert.equal(agentIconFor('antigravity'), 'assets/agent-icons/antigravity.png')
  assert.equal(agentIconFor('grok'), 'assets/agent-icons/grok.png')
  assert.equal(agentIconFor('kimi'), 'assets/agent-icons/kimi.png')
  assert.equal(agentIconFor('agente-desconhecido'), null)
  const threadBlock = frame.slice(
    frame.indexOf('function workerThread'),
    frame.indexOf('function botCountSummary')
  )
  assert.ok(threadBlock.includes('worker-icon-fallback'))
  assert.ok(css.includes('.worker-icon-fallback'))
  assert.match(
    css,
    /\.pill\.sym\s*\{[^}]*width:\s*28px;[^}]*height:\s*28px;[^}]*border-radius:\s*50%;[^}]*background:\s*#e6ebf0;[^}]*border:\s*1px solid #5a6570;/s
  )
  assert.match(
    css,
    /\.pill\.sym img\s*\{[^}]*width:\s*17px;[^}]*height:\s*17px;[^}]*object-fit:\s*contain;/s
  )
})

test('Card v2: modelo curto v4.1 Flash/v4 Pro no card e na linha e id desconhecido mantém id cru', () => {
  const modelBlock = frame.slice(
    frame.indexOf('function botModelPill'),
    frame.indexOf('function botEffortPill')
  )
  assert.ok(modelBlock.includes('const display = shortModelDisplayName(model) || model'))
  assert.ok(modelBlock.includes('esc(display)'))
  const displayBlock = frame.slice(
    frame.indexOf('function workerModelDisplay'),
    frame.indexOf('function workerModelHtml')
  )
  assert.ok(displayBlock.includes('const mapped = shortModelDisplayName(compact)'))
  assert.ok(
    displayBlock.includes(
      'mapped || (isHomeSession(worker) ? compact : shortModelName(compact) || compact)'
    )
  )
  const helpers = readFileSync(resolve(import.meta.dirname, 'data/view-helpers.ts'), 'utf8')
  assert.ok(helpers.includes("'deepseek-v4.1-flash': 'v4.1 Flash'"))
  assert.ok(helpers.includes("'deepseek-v4-pro': 'v4 Pro'"))
  assert.ok(helpers.includes('export function shortModelDisplayName'))
})

test('Card v2: pill de esforço neutra/vermelha no card e mini pill na linha, oculta sem dado', () => {
  const effortBlock = frame.slice(
    frame.indexOf('function effortPillTitle'),
    frame.indexOf('function statusPill')
  )
  assert.ok(effortBlock.includes('const effort = classifyEffort(bot.effort)'))
  assert.ok(effortBlock.includes("if (!effort) return ''"))
  assert.ok(effortBlock.includes('class="pill eff-neutral pa-effort"'))
  assert.ok(effortBlock.includes('class="pill eff-warn pa-effort"'))
  assert.ok(effortBlock.includes('EFFORT_WARN_SVG'))
  assert.ok(effortBlock.includes('bot.effortSource'))
  assert.equal(effortBlock.includes('eff-ok'), false)
  const miniBlock = frame.slice(
    frame.indexOf('function effortMiniPillHtml'),
    frame.indexOf('function workerModelHtml')
  )
  assert.ok(miniBlock.includes('const info = classifyEffort(effort)'))
  assert.ok(miniBlock.includes("if (!info) return ''"))
  assert.ok(miniBlock.includes('class="mini-neutral"'))
  assert.ok(miniBlock.includes('class="mini-warn"'))
  assert.ok(miniBlock.includes('effortSource'))
  assert.equal(miniBlock.includes('mini-ok'), false)
  const htmlBlock = frame.slice(
    frame.indexOf('function workerModelHtml'),
    frame.indexOf('function workerHostDiffers')
  )
  assert.ok(htmlBlock.includes('effortMiniPillHtml(worker.effort, worker.effortSource)'))
  assert.ok(htmlBlock.includes('class="thread-model-group"'))
  assert.ok(frame.includes('class="pill eff-warn pa-effort"') && frame.includes('EFFORT_WARN_SVG'))
  assert.ok(frame.includes('viewBox="0 0 16 16" fill="currentColor"'))
  assert.equal(frame.includes('launchEffort'), false)
  assert.equal(css.includes('.pill.eff-ok'), false)
  assert.equal(css.includes('.mini-ok'), false)
  assert.match(
    css,
    /\.pill\.eff-neutral\s*\{[^}]*border:\s*1px solid #55606b;[^}]*color:\s*#c9d1d9;[^}]*background:\s*#151a1f;[^}]*font-size:\s*9\.5px;[^}]*padding:\s*1\.5px 6px;[^}]*line-height:\s*1\.35;[^}]*letter-spacing:\s*\.4px;[^}]*text-transform:\s*uppercase;/s
  )
  assert.match(
    css,
    /\.pill\.eff-warn\s*\{[^}]*border:\s*1px solid #e03131;[^}]*color:\s*#ff7b7b;[^}]*background:\s*#2a1213;[^}]*font-size:\s*9\.5px;[^}]*padding:\s*1\.5px 6px;[^}]*line-height:\s*1\.35;[^}]*letter-spacing:\s*\.4px;[^}]*text-transform:\s*uppercase;/s
  )
  assert.match(css, /\.pill\.eff-warn svg\s*\{[^}]*width:\s*10px;[^}]*height:\s*10px;/s)
  assert.match(
    css,
    /\.mini-neutral\s*\{[^}]*border:\s*1px solid #6b7480;[^}]*color:\s*#c9d1d9;[^}]*background:\s*#151a1f;[^}]*border-radius:\s*999px;[^}]*font-size:\s*9\.5px;[^}]*padding:\s*1\.5px 6px;[^}]*line-height:\s*1\.35;[^}]*letter-spacing:\s*\.4px;[^}]*text-transform:\s*uppercase;/s
  )
  assert.match(
    css,
    /\.mini-warn\s*\{[^}]*border:\s*1px solid #e03131;[^}]*color:\s*#ff7b7b;[^}]*background:\s*#2a1213;[^}]*border-radius:\s*999px;[^}]*font-size:\s*9\.5px;[^}]*padding:\s*1\.5px 6px;[^}]*line-height:\s*1\.35;[^}]*letter-spacing:\s*\.4px;[^}]*text-transform:\s*uppercase;[^}]*gap:\s*4px;[^}]*flex:\s*0 0 auto;/s
  )
  assert.match(css, /\.mini-warn svg\s*\{[^}]*width:\s*10px;[^}]*height:\s*10px;/s)
})

test('Card v2: esforço DEFAULT cru e valor efetivo com effortSource default usam pill neutra e tooltip de padrão', () => {
  const helpers = readFileSync(resolve(import.meta.dirname, 'data/view-helpers.ts'), 'utf8')
  assert.ok(helpers.includes("value === 'default'"))
  assert.ok(helpers.includes("tone: 'neutral'"))
  const titleBlock = frame.slice(
    frame.indexOf('function effortPillTitle'),
    frame.indexOf('function botEffortPill')
  )
  assert.ok(titleBlock.includes("source === 'default'"))
  assert.ok(titleBlock.includes('(padrão do modelo)'))
  assert.ok(titleBlock.includes('abaixo do esperado'))
  assert.ok(frame.includes('effortPillTitle(effort, bot.effortSource)'))
  assert.ok(frame.includes('effortPillTitle(info, effortSource)'))
  assert.ok(css.includes('.pill.eff-neutral'))
  assert.ok(css.includes('.mini-neutral'))
})

test('Card v2 Opção C: ferramenta do worker em linha própria abaixo do modelo+esforço, sem encavalamento', () => {
  const threadBlock = frame.slice(
    frame.indexOf('function workerThread'),
    frame.indexOf('function botCountSummary')
  )
  assert.ok(threadBlock.includes('const headToolLineHtml = headToolHtml'))
  assert.ok(threadBlock.includes('<div class="thread-tool-line">${headToolHtml}</div>'))
  assert.ok(threadBlock.includes('<div class="thread-row thread-row-3">'))
  assert.ok(threadBlock.includes('const row3ToolHtml = isSession ? \'\' : headToolLineHtml'))
  assert.ok(threadBlock.includes('${workerModelHtml(worker)}'))
  assert.ok(threadBlock.includes('${row3ToolHtml}'))
  assert.equal(threadBlock.includes('${workerModelHtml(worker)}${headToolHtml}'), false)
  assert.ok(threadBlock.includes('thread-subline-session') === false)
  assert.match(
    css,
    /\.thread-tool-line\s*\{[^}]*display:\s*flex;[^}]*align-items:\s*center;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*margin-top:\s*0;[^}]*overflow:\s*hidden;/s
  )
  assert.match(
    css,
    /\.thread-tool-line\s+\.thread-head-tool\s*\{[^}]*flex:\s*1 1 auto;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s
  )
  assert.match(
    css,
    /\.thread-row-3 \.thread-tool-line\s*\{[^}]*flex:\s*1 1 0;[^}]*min-width:\s*0;[^}]*margin-top:\s*0;[^}]*overflow:\s*hidden;/s
  )
  assert.match(
    css,
    /\.thread-row-3 \.thread-model-group\s*\{[^}]*flex:\s*0 1 auto;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;/s
  )
  assert.match(
    css,
    /\.thread-row-3 \.thread-model\s*\{[^}]*flex:\s*0 1 auto;[^}]*min-width:\s*0;[^}]*max-width:\s*none;/s
  )
  assert.equal(css.includes('.thread-subline'), false)
  assert.match(
    css,
    /\.tool-pill\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/s
  )
  assert.match(css, /\.mini-neutral\s*\{[^}]*flex:\s*0 0 auto;/s)
  assert.match(css, /\.mini-warn\s*\{[^}]*flex:\s*0 0 auto;/s)
})

test('Opção B: card do bot usa pílula de tokens com separadores, ctx por teto real, barras e sem 250k/escala comum', () => {
  const tokensFn = frame.slice(
    frame.indexOf('function botTokensPill'),
    frame.indexOf('function botContextHealthLabel')
  )
  assert.ok(tokensFn.includes('botTokenUsageParts(tokens)'))
  assert.ok(tokensFn.includes('bot-tokens'))
  assert.ok(tokensFn.includes('Tokens acumulados da sessão ${scopeLabel} atual'))
  assert.equal(tokensFn.includes('formatTokenUsageWithCache'), false)
  const barsFn = frame.slice(
    frame.indexOf('function roundBarsHtml'),
    frame.indexOf('function botScopeLabel')
  )
  assert.ok(barsFn.includes('class="rounds-bars ${kind}"'))
  assert.ok(barsFn.includes('class="rr-bar${borderClass}"'))
  assert.ok(barsFn.includes('rr-bar-new'))
  assert.ok(barsFn.includes('formatRoundTooltip'))
  assert.ok(barsFn.includes('ctx-border-'))
  assert.ok(barsFn.includes('formatBrasiliaHourMinute(round.atMs)'))
  assert.ok(barsFn.includes('role="img"'))
  const ringFn = frame.slice(
    frame.indexOf('function botContextRingHtml'),
    frame.indexOf('function botMissBadge')
  )
  assert.ok(ringFn.includes('contextRingToneClass(ring.tier)'))
  assert.ok(ringFn.includes('contextRingDashArray(ring)'))
  assert.ok(ringFn.includes('bot-ctx-ring-progress'))
  assert.ok(ringFn.includes('bot-ctx-ring-val'))
  assert.ok(ringFn.includes('data-ctx-ring="${esc(bot.id)}"'))
  assert.ok(ringFn.includes('data-ctx-tier="${ring.tier ?? \'neutral\'}"'))
  assert.ok(ringFn.includes('data-ctx-has-data="${ring.hasData ? \'1\' : \'0\'}"'))
  assert.equal(ringFn.includes('ctx-recycle'), false)
  assert.equal(ringFn.includes('BOT_CONTEXT_ORANGE_TOKENS'), false)
  assert.equal(ringFn.includes('reciclar'), false)
  assert.equal(ringFn.includes('250k'), false)
  const threadTelemetryFn = frame.slice(
    frame.indexOf('function workerTelemetryHtml'),
    frame.indexOf('function workerHostDiffers')
  )
  assert.ok(threadTelemetryFn.includes('formatBotContextSummary(lastContext, cap)'))
  assert.ok(threadTelemetryFn.includes('botContextHealth(lastContext, cap)'))
  assert.ok(threadTelemetryFn.includes('ctx-tone-${health}'))
  assert.ok(threadTelemetryFn.includes('ctx-k'))
  assert.equal(frame.includes('function botHbarHtml'), false)
  assert.equal(frame.includes('bot-hbar-wrap'), false)
  const chartFn = frame.slice(
    frame.indexOf('function botChartHtml'),
    frame.indexOf('function botsLegendHtml')
  )
  assert.ok(chartFn.includes('bot-chart-area'))
  assert.ok(chartFn.includes('formatCapLabel(effectiveCap)'))
  assert.equal(chartFn.includes('bot-ref-line'), false)
  assert.equal(chartFn.includes('bot-ref-tag'), false)
  assert.equal(chartFn.includes('escala comum'), false)
  assert.equal(chartFn.includes('bot-chart-meta'), false)
  assert.ok(chartFn.includes('bot-seg-miss'))
  assert.ok(chartFn.includes('bot-seg-base'))
  assert.ok(chartFn.includes('bot-seg-delta'))
  assert.ok(chartFn.includes('formatBaseDeltaRoundTooltip'))
  assert.ok(chartFn.includes('cacheMiss'))
  assert.ok(chartFn.includes('firstTurn: roundNumber === 1'))
  assert.ok(chartFn.includes('formatRoundCount(series.total)'))
  assert.ok(chartFn.includes('med ${esc(formatRoundToken(series.medianContext))}'))
  assert.ok(chartFn.includes('pico ${esc(formatRoundToken(series.peakContext))}'))
  assert.ok(chartFn.includes('últimas ${shown}'))
  assert.ok(chartFn.includes('formatBrasiliaShortDateTime(round.atMs)'))
  assert.ok(chartFn.includes('${botsLegendHtml(true)}'))
  const legendFn = frame.slice(
    frame.indexOf('function botsLegendHtml'),
    frame.indexOf('function statusPill')
  )
  assert.ok(legendFn.includes('base'))
  assert.ok(legendFn.includes('+Δ novo'))
  assert.ok(legendFn.includes('cache miss'))
  assert.ok(legendFn.includes('bot-swatch base'))
  assert.ok(legendFn.includes('bot-swatch miss'))
  assert.equal(legendFn.includes('alerta 250k'), false)
  assert.equal(legendFn.includes('bot-swatch ref'), false)
  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('interface LegendState'))
  assert.ok(frame.includes('botEffectiveContextCap(bot)'))
  assert.ok(cardBlock.includes('buildContextRingModel(bot.chatRounds, effectiveCap)'))
  assert.ok(frame.includes('botContextRingHtml(bot, contextRing, contextTitle)'))
  assert.ok(frame.includes('pa-ctx-readout'))
  assert.equal(cardBlock.includes('botContextPill'), false)
  assert.equal(cardBlock.includes('botModelCapPill'), false)
  assert.equal(cardBlock.includes('model-cap'), false)
  assert.equal(cardBlock.includes('showRealWindow'), false)
  assert.equal(cardBlock.includes('botHbarHtml(lastContext, effectiveCap, health, recency.stale)'), false)
  assert.ok(cardBlock.includes('botChartHtml(bot, series, effectiveCap, recency.stale, {'))
  assert.ok(cardBlock.includes('botEmptyTelemetryTag(bot)'))
  assert.ok(frame.includes('botMissBadge(bot.chatRounds)'))
  const botsSectionBlock = frame.slice(frame.indexOf('function botsSection'), frame.indexOf('function currentViewKey'))
  assert.equal(botsSectionBlock.includes('botsLegendHtml'), false)
  assert.equal(botsSectionBlock.includes('contextLimit'), false)
  assert.equal(botsSectionBlock.includes('chartScale'), false)
  assert.equal(botsSectionBlock.includes('computeSharedChartScale'), false)
  assert.equal(botsSectionBlock.includes('bots-scale-caption'), false)
  assert.equal(frame.includes('contextLimitControlHtml'), false)
  assert.equal(frame.includes('CTX PADRÃO'), false)
  assert.equal(frame.includes('data-context-limit'), false)
  assert.equal(frame.includes('CONTEXT_LIMIT_OPTIONS'), false)
  assert.equal(frame.includes('loadSavedContextLimit'), false)
  assert.equal(frame.includes('saveContextLimit'), false)
  assert.equal(frame.includes('let contextLimit'), false)
  assert.equal(frame.includes('250k'), false)
  assert.equal(frame.includes('150k'), false)
  assert.equal(frame.includes('reciclar'), false)
  assert.equal(frame.includes('escala comum'), false)
  assert.equal(frame.includes('botContextHealthLabel(health)'), true)
  assert.match(frame, /function botContextHealthLabel\(health: BotContextHealth\): string \{[\s\S]*?if \(health === 'red'\) return 'crítico'[\s\S]*?if \(health === 'orange'\) return 'alerta'[\s\S]*?if \(health === 'yellow'\) return 'atenção'/)
  assert.ok(css.includes('--tf-token-cache: #b39bfa;'))
  assert.ok(css.includes('--tf-token-new: #5aa7ff;'))
  assert.ok(css.includes('--tf-ctx-yellow: #fbbf24;'))
  assert.ok(css.includes('--tf-ctx-orange: #fb923c;'))
  assert.match(css, /\.ctx-pill\.ctx-tone-green\s*\{[^}]*color:\s*var\(--tf-ctx-ok-ink\)/s)
  assert.match(css, /\.ctx-pill\.ctx-tone-yellow\s*\{[^}]*color:\s*var\(--tf-ctx-yellow-ink\)/s)
  assert.match(css, /\.ctx-pill\.ctx-tone-orange\s*\{[^}]*color:\s*var\(--tf-ctx-orange-ink\)/s)
  assert.match(css, /\.ctx-pill\.ctx-tone-red\s*\{[^}]*color:\s*var\(--tf-ctx-bad-ink\)/s)
  assert.equal(css.includes('.ctx-fill-red'), false)
  assert.ok(css.includes('.bot-seg-miss'))
  assert.ok(css.includes('--tf-ctx-bar-miss: var(--tf-token-miss);'))
  assert.equal(css.includes('.bot-scale-tag'), false)
  assert.equal(css.includes('.bot-ref-line'), false)
  assert.equal(css.includes('.bot-hbar-mark'), false)
  assert.equal(css.includes('.bot-hbar-wrap'), false)
  assert.equal(css.includes('.bot-hbar-label'), false)
  assert.equal(css.includes('.ctx-recycle'), false)
  assert.equal(css.includes('.ctx-limit-seg'), false)
  assert.ok(css.includes('.bots-legend'))
  assert.ok(css.includes('.bot-provider-badge'))
  assert.ok(css.includes('.bot-tokens'))
  assert.ok(css.includes('.bot-metrics-dim'))
})

test('Rodada a rodada: worker do Drawer exibe barras, ♻, contagem e mediana/pico coloridos', () => {
  const dispatchBlock = frame.slice(
    frame.indexOf('function dispatchUsageHtml'),
    frame.indexOf('function drawerUsageSummaryHtml')
  )
  assert.ok(dispatchBlock.includes('const series = usage.rounds'))
  assert.ok(dispatchBlock.includes('formatTokenUsageWithCache(tokens)'))
  assert.ok(dispatchBlock.includes('formatRoundCount(series.total)'))
  assert.ok(dispatchBlock.includes('const workerCap = effectiveContextCap(workerContextLimit ?? usage.modelContextLimit)'))
  assert.ok(dispatchBlock.includes('roundBarsHtml(series, workerCap, DEFAULT_ROUND_BARS, \'worker\')'))
  assert.ok(dispatchBlock.includes('contextTier(series.medianContext, workerCap)'))
  assert.ok(dispatchBlock.includes('contextTier(series.peakContext, workerCap)'))
  assert.equal(dispatchBlock.includes('DEFAULT_CONTEXT_LIMIT'), false)
  const execRowBlock = frame.slice(
    frame.indexOf('function drawerExecutionRow'),
    frame.indexOf('function drawerExecutions')
  )
  assert.ok(execRowBlock.includes('activeWorker?.modelContextLimit'))
  assert.ok(execRowBlock.includes('node?.modelContextLimit ?? dispatchUsage?.modelContextLimit'))
  assert.ok(execRowBlock.includes('dispatchUsageHtml(dispatchUsage, workerContextLimit)'))
  assert.ok(dispatchBlock.includes('exec-rounds'))
  assert.ok(dispatchBlock.includes('rr-stats'))
  assert.ok(dispatchBlock.includes('mediana'))
  assert.ok(dispatchBlock.includes('pico'))
  assert.ok(dispatchBlock.includes('ctx-text-${medianTier}'))
  assert.ok(dispatchBlock.includes('ctx-text-${peakTier}'))
  assert.ok(dispatchBlock.includes('ctx-tone-${peakTier}'))
  assert.ok(dispatchBlock.includes('contextTierLabel(peakTier)'))
  assert.ok(dispatchBlock.includes('formatContextPercent(series.peakContext, workerCap)'))
  assert.equal(dispatchBlock.includes('contextLimit'), false)
  assert.ok(css.includes('.exec-rounds'))
  assert.ok(css.includes('.rr-stats'))
  assert.ok(css.includes('.rounds-bars.worker'))
})

test('Refresh preserva UI aberta: reconciliacao de DOM em root/drawer/popover e chaves estaveis', () => {
  const renderBlock = frame.slice(frame.indexOf('function render(): void'), frame.indexOf('type InspectorIconName'))
  assert.ok(renderBlock.includes('patchContainerHtml('))
  assert.equal(renderBlock.includes('root.innerHTML ='), false)
  assert.ok(renderBlock.includes('if (selectedItem !== null || selectedDoneItem !== null) renderDrawer()'))
  const drawerBlock = frame.slice(
    frame.indexOf('function renderDrawer'),
    frame.indexOf('function closeDrawer')
  )
  assert.ok(drawerBlock.includes('patchContainerHtml('))
  assert.equal(drawerBlock.includes('drawer.innerHTML ='), false)
  assert.ok(drawerBlock.includes('drawer.hidden = false'))
  const popoverBlock = frame.slice(
    frame.indexOf('function patchTelemetryDom'),
    frame.indexOf('function render(): void')
  )
  assert.ok(popoverBlock.includes('morphElement(popover, next)'))
  assert.ok(frame.includes('data-dom-key="bot:${esc(bot.id)}"'))
  assert.ok(frame.includes('data-dom-key="thread:${esc(worker.dispatchId)}"'))
  assert.ok(frame.includes('data-dom-key="thread-body:${esc(worker.dispatchId)}"'))
  assert.ok(frame.includes('data-dom-key="thread-legend:${esc(worker.dispatchId)}"'))
  assert.ok(frame.includes('data-dom-key="thread-chart-panel:${esc(worker.dispatchId)}"'))
  assert.equal(frame.includes('data-dom-key="thread-telemetry:${esc(worker.dispatchId)}"'), false)
  assert.ok(frame.includes('data-dom-key="exec:${esc(id || \'unknown\')}"'))
  assert.ok(frame.includes('expandedThreads.has(worker.dispatchId)'))
  assert.ok(frame.includes('selectedItem = target.dataset.openItem'))
  assert.ok(frame.includes('boundHoverGrids.has(grid)'))
})

test('Item 121: Home sem subcard, 1 timer, status do item condicional, últimas só com total > 16 e hover de handoff', () => {
  const threadBlock = frame.slice(frame.indexOf('function workerThread'), frame.indexOf('function botCountSummary'))
  assert.ok(frame.includes('function isOwnHomeSession'))
  assert.ok(frame.includes('worker.homeChat === true'))
  assert.ok(frame.includes('function botParallelSubcards'))
  assert.ok(frame.includes('botParallelSubcards(bot)'))
  assert.ok(frame.includes('function botHomeLivePill'))
  assert.ok(frame.includes('function botHomePromptLine'))
  assert.ok(frame.includes('homeLivePill ||'))
  assert.ok(frame.includes('${homePromptLine}'))
  assert.ok(frame.includes('function botScopePill'))
  assert.equal(frame.includes('Somente Home'), false)
  assert.ok(frame.includes("workers === 1 ? 'worker ativo' : 'workers ativos'"))
  assert.ok(frame.includes("chats === 1 ? 'chat paralelo' : 'chats paralelos'"))
  assert.ok(threadBlock.includes('const activelyExecuting ='))
  assert.ok(threadBlock.includes('worker.state === \'working\' && !worker.permissionBlocked && attentionKind === \'ok\''))
  assert.ok(threadBlock.includes('reviewStatus && !activelyExecuting'))
  assert.ok(threadBlock.includes("Item #${linkedItem.number} · ${taskStatusLabel(linkedItem.status)}"))
  assert.equal(threadBlock.includes('workerUsageTimePill'), false)
  assert.ok(threadBlock.includes('totalDuration'))
  const modelBlock = frame.slice(frame.indexOf('function workerModelHtml'), frame.indexOf('function isThreadExpanded'))
  assert.equal(modelBlock.includes('compactPills'), false)
  assert.equal(modelBlock.includes('workerMetricsToggleHtml'), false)
  assert.equal(modelBlock.includes('workerUsageTokensPill'), false)
  const chartBlock = frame.slice(frame.indexOf('function botChartHtml'), frame.indexOf('function botsLegendHtml'))
  assert.ok(chartBlock.includes('const truncated = series.total > DEFAULT_ROUND_BARS'))
  assert.ok(chartBlock.includes('options.hideScopePrefix'))
  assert.ok(chartBlock.includes('options.rightLabel'))
  assert.ok(frame.includes('hideScopePrefix: true'))
  assert.ok(frame.includes('function updateHandoffHighlight'))
  assert.ok(frame.includes("root.addEventListener('mouseover'"))
  assert.ok(frame.includes("root.addEventListener('mouseout'"))
  assert.ok(frame.includes('card.classList.toggle(\'handoff-highlight\''))
})

test('Pilulas de tokens neutras e consistentes no drawer, no subcard e no CSS', () => {
  assert.match(css, /\.exec-tokens\s*\{[^}]*border:\s*1px solid #26303a;[^}]*color:\s*#c9d1d9;[^}]*background:\s*#121920;/s)
  assert.match(css, /\.mini-tokens\s*\{[^}]*border:\s*1px solid #26303a;[^}]*color:\s*#c9d1d9;[^}]*background:\s*#121920;/s)
  assert.match(css, /\.pill\.tks\s*\{[^}]*color:\s*#c9d1d9;[^}]*background:\s*#121920;[^}]*border:\s*1px solid #26303a;/s)
  assert.match(css, /\.usage-tokens\s*\{[^}]*border:\s*1px solid #26303a;[^}]*color:\s*#c9d1d9;[^}]*background:\s*#121920;/s)
  assert.equal(css.includes('tokens-warn'), false)
  assert.equal(css.includes('.usage-tokens.is-partial'), false)
  assert.equal(frame.includes('tokens-warn'), false)
  assert.equal(frame.includes('usage-tokens'), false)
  const itemBlock = frame.slice(frame.indexOf('function itemTokensValueHtml'), frame.indexOf('function drawerUsageSummaryHtml'))
  assert.ok(itemBlock.includes('class="exec-tokens"'))
  assert.ok(itemBlock.includes('formatCostUsdApprox(itemCostUsd(usage))'))
  assert.equal(itemBlock.includes('is-partial'), false)
  const badgeBlock = frame.slice(frame.indexOf('function drawerTelemetryBadgeHtml'), frame.indexOf('function itemTimeValueHtml'))
  assert.ok(badgeBlock.includes('class="pill usage-partial"'))
  assert.ok(badgeBlock.includes('itemTelemetryState(usage)'))
  assert.ok(badgeBlock.includes('drawer-telemetry-badge'))
  const dispatchBlock = frame.slice(frame.indexOf('function dispatchUsageHtml'), frame.indexOf('function drawerUsageSummaryHtml'))
  assert.ok(dispatchBlock.includes('class="exec-tokens"'))
  const principalBlock = frame.slice(frame.indexOf('function drawerPrincipalRowHtml'), frame.indexOf('function findActiveWorkerForDispatch'))
  assert.ok(principalBlock.includes('class="exec-tokens"'))
  const handoffBlock = frame.slice(frame.indexOf('function drawerDelegatedSessionRow'), frame.indexOf('function drawerDelegatedSessionsHtml'))
  assert.ok(handoffBlock.includes('class="exec-tokens"'))
  const workerPillBlock = frame.slice(frame.indexOf('function workerUsageTokensPill'), frame.indexOf('function workerTotalDurationText'))
  assert.ok(workerPillBlock.includes('class="mini-tokens"'))
  assert.ok(css.includes('.ctx-pill.ctx-tone-yellow'))
  assert.ok(css.includes('.ctx-pill.ctx-tone-green'))
  assert.ok(css.includes('.ctx-pill.ctx-tone-orange'))
  assert.ok(css.includes('.ctx-pill.ctx-tone-red'))
  assert.ok(css.includes('.usage-partial'))
  assert.ok(css.includes('.pill.miss-alert'))
  assert.ok(css.includes('.bot-tokens'))
})

test('Opção B: pílula do bot exibe só o modelo e mantém provedor · modelo no title', () => {
  assert.equal(shortProviderModelLabel('OpenCode Go · deepseek-v4.1-flash'), 'deepseek-v4.1-flash')
  assert.equal(shortProviderModelLabel('Antigravity · gemini-4-neon'), 'gemini-4-neon')
  assert.equal(shortProviderModelLabel('OpenCode Go — deepseek-v4.1-flash'), 'deepseek-v4.1-flash')
  assert.equal(shortProviderModelLabel('OpenCode Go'), 'OpenCode Go')
  assert.equal(shortProviderModelLabel(''), '')
  assert.equal(shortProviderModelLabel(null), '')
  const providerBlock = frame.slice(
    frame.indexOf('function botProviderBadgeHtml'),
    frame.indexOf('function isAntigravityProviderLabel')
  )
  assert.ok(providerBlock.includes('const shortLabel = shortProviderModelLabel(label) || label'))
  assert.ok(providerBlock.includes('Provedor e modelo selecionados agora no chat ${botScopeLabel(bot)}: ${label}'))
  assert.ok(providerBlock.includes('<span class="bot-provider-label">${esc(shortLabel)}</span>'))
  assert.equal(providerBlock.includes('<span class="bot-provider-label">${esc(label)}</span>'), false)
  assert.match(
    css,
    /\.bot-provider-badge\s*\{[^}]*padding:\s*2px 7px;[^}]*border-radius:\s*6px;[^}]*font-size:\s*10\.5px;[^}]*line-height:\s*1\.35;/s
  )
  assert.match(css, /\.bot-provider-icon\s*\{[^}]*width:\s*13px;[^}]*height:\s*13px;/s)
  assert.match(css, /\.bot-provider-icon\s+\.engine-icon\s*\{[^}]*width:\s*12px;[^}]*height:\s*12px;/s)
})

test('Opção B: esforço segue em pílula separada e compacta no bot e no worker; rótulo do worker em 10.5px', () => {
  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('interface LegendState'))
  assert.ok(cardBlock.includes('${providerBadge}${effortPill}'))
  const modelHtmlBlock = frame.slice(
    frame.indexOf('function workerModelHtml'),
    frame.indexOf('function isThreadExpanded')
  )
  assert.ok(modelHtmlBlock.includes('</span>${effortMiniPillHtml(worker.effort, worker.effortSource)}</span>'))
  assert.match(css, /\.thread-model\s*\{[^}]*font-size:\s*10\.5px;[^}]*line-height:\s*1\.35;/s)
  assert.match(
    css,
    /\.pill\.eff-neutral\s*\{[^}]*font-size:\s*9\.5px;[^}]*padding:\s*1\.5px 6px;[^}]*line-height:\s*1\.35;/s
  )
  assert.match(
    css,
    /\.mini-neutral\s*\{[^}]*font-size:\s*9\.5px;[^}]*padding:\s*1\.5px 6px;[^}]*line-height:\s*1\.35;/s
  )
  assert.match(
    css,
    /\.mini-warn\s*\{[^}]*font-size:\s*9\.5px;[^}]*padding:\s*1\.5px 6px;[^}]*line-height:\s*1\.35;/s
  )
})

test('Opção B sem regressão: cards sem esforço ou sem modelo continuam sem pílulas vazias', () => {
  const effortBlock = frame.slice(frame.indexOf('function botEffortPill'), frame.indexOf('function botContextHealthLabel'))
  assert.ok(effortBlock.includes("if (!effort) return ''"))
  const miniBlock = frame.slice(
    frame.indexOf('function effortMiniPillHtml'),
    frame.indexOf('function shortBrtTime')
  )
  assert.ok(miniBlock.includes("if (!info) return ''"))
  const providerBlock = frame.slice(
    frame.indexOf('function botProviderDisplay'),
    frame.indexOf('function botProviderBadgeHtml')
  )
  assert.ok(providerBlock.includes('const label = modelLabel || engineLabel(rawAgent || bot.agent)'))
  const badgeBlock = frame.slice(
    frame.indexOf('function botProviderBadgeHtml'),
    frame.indexOf('function isAntigravityProviderLabel')
  )
  assert.ok(badgeBlock.includes('const shortLabel = shortProviderModelLabel(label) || label'))
})

test('PR1: escala única de 4 cores no card/subcard/Drawer e workerCap real no Drawer', () => {
  const barsFn = frame.slice(frame.indexOf('function roundBarsHtml'), frame.indexOf('function botScopeLabel'))
  assert.ok(barsFn.includes('const tier = contextTier(round.context, limit)'))
  assert.ok(barsFn.includes("const borderClass = tier === 'green' ? '' : ` ctx-border-${tier}`"))
  assert.ok(barsFn.includes('data-ctx-tier="${tier}"'))
  for (const tone of ['green', 'yellow', 'orange', 'red']) {
    assert.ok(css.includes(`.ctx-tone-${tone} {`), `CSS deveria ter .ctx-tone-${tone}`)
    assert.ok(css.includes(`.ctx-text-${tone} {`), `CSS deveria ter .ctx-text-${tone}`)
    assert.ok(css.includes(`.ctx-pill.ctx-tone-${tone}`), `CSS deveria ter .ctx-pill.ctx-tone-${tone}`)
    assert.equal(css.includes(`.ctx-fill-${tone}`), false, `CSS órfã .ctx-fill-${tone} deveria ter saído`)
  }
  assert.ok(css.includes('.rr-bar.ctx-border-yellow'))
  assert.ok(css.includes('.rr-bar.ctx-border-orange'))
  assert.ok(css.includes('.rr-bar.ctx-border-red'))
  assert.equal(css.includes('.ctx-border-warn'), false)
  assert.equal(css.includes('.ctx-border-bad'), false)
  const dispatchFn = frame.slice(
    frame.indexOf('function dispatchUsageHtml'),
    frame.indexOf('function drawerUsageSummaryHtml')
  )
  assert.ok(dispatchFn.includes('effectiveContextCap(workerContextLimit ?? usage.modelContextLimit)'))
  assert.equal(dispatchFn.includes('DEFAULT_CONTEXT_LIMIT'), false)
  assert.equal(frame.includes('DEFAULT_CONTEXT_LIMIT'), false)
  const roundsSource = readFileSync(resolve(import.meta.dirname, 'data/usage-rounds.ts'), 'utf8')
  assert.ok(roundsSource.includes('export type ContextTier = BotContextHealth'))
  assert.ok(roundsSource.includes('return botContextHealth(context, limit)'))
})

test('PR1: autoscale visual nas barras do card/subcard mantendo cor sobre effectiveCap e detalhes #N/BRT', () => {
  const chartFn = frame.slice(frame.indexOf('function botChartHtml'), frame.indexOf('function botsLegendHtml'))
  assert.ok(chartFn.includes('const visualMax = Math.max(...barModels.map((bar) => Math.max(0, bar.context)), 1)'))
  assert.ok(chartFn.includes('(total / visualMax) * 100'))
  assert.ok(chartFn.includes('const health = botContextHealth(total, effectiveCap)'))
  assert.ok(chartFn.includes('bot-bar-col ctx-bar-${health}'))
  assert.ok(chartFn.includes('data-ctx-tier="${health}"'))
  assert.ok(chartFn.includes('data-round="${roundNumber}"'))
  assert.ok(chartFn.includes('formatBaseDeltaRoundTooltip(bot.name, bar, round, effectiveCap'))
  assert.ok(chartFn.includes('formatCapLabel(effectiveCap)'))
  assert.equal(frame.includes('function botHbarHtml'), false)
  assert.equal(frame.includes('bot-hbar-wrap'), false)
  for (const tone of ['green', 'yellow', 'orange', 'red']) {
    assert.ok(css.includes(`.bot-bar-col.ctx-bar-${tone} .bot-bar-stack`), `CSS deveria colorir barra ${tone}`)
  }
  const roundsSource = readFileSync(resolve(import.meta.dirname, 'data/usage-rounds.ts'), 'utf8')
  assert.ok(roundsSource.includes('`Rodada #${roundNumber}${when}`'))
  assert.ok(roundsSource.includes('↑ novo:'))
  assert.ok(roundsSource.includes('↻ cache:'))
  assert.ok(roundsSource.includes('↓ saída:'))
  assert.ok(roundsSource.includes('cache miss'))
  assert.ok(roundsSource.includes('ctx: '))
})

test('PR1: % cache hit aplica fórmula e guardas no card, subcard e Drawer (telemetria, 1ª rodada, parcial)', () => {
  const frameImports = frame.slice(0, frame.indexOf('const LIVE_LABEL'))
  assert.ok(frameImports.includes('cacheHitRate'))
  assert.ok(frameImports.includes('formatCacheHitLabel'))
  assert.ok(frameImports.includes('formatCacheHitTooltip'))
  const helper = frame.slice(frame.indexOf('function cacheHitPillHtml'), frame.indexOf('function botTokensPill'))
  assert.ok(helper.includes('formatCacheHitLabel(info)'))
  assert.ok(helper.includes('formatCacheHitTooltip(info, tokens, scopeLabel)'))
  assert.ok(helper.includes('cache-hit-pill'))
  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('interface LegendState'))
  assert.ok(cardBlock.includes('cacheHitRate(bot.chatTokens'))
  assert.ok(cardBlock.includes('roundCount: series.total'))
  assert.ok(cardBlock.includes('telemetryAvailable: bot.chatTelemetryAvailable'))
  assert.ok(cardBlock.includes('afterContextBoundary: series.contextBoundary === true'))
  assert.ok(cardBlock.includes('cacheHitPillHtml('))
  const telemetryBlock = frame.slice(frame.indexOf('function workerTelemetryHtml'), frame.indexOf('function workerHostDiffers'))
  assert.ok(telemetryBlock.includes('cacheHitRate(tokens'))
  assert.ok(telemetryBlock.includes('roundCount: series.total'))
  assert.ok(telemetryBlock.includes('partial: worker.usage?.tokensPartial === true'))
  assert.ok(telemetryBlock.includes('${cacheHitHtml}'))
  const dispatchFn = frame.slice(frame.indexOf('function dispatchUsageHtml'), frame.indexOf('function drawerUsageSummaryHtml'))
  assert.ok(dispatchFn.includes('cacheHitRate(tokens'))
  assert.ok(dispatchFn.includes('partial: usage.tokensPartial === true'))
  const principalFn = frame.slice(frame.indexOf('function drawerPrincipalRowHtml'), frame.indexOf('function findActiveWorkerForDispatch'))
  assert.ok(principalFn.includes('cacheHitPillHtml('))
  assert.ok(principalFn.includes('partial: usage.tokensPartial === true'))
  const handoffFn = frame.slice(frame.indexOf('function drawerDelegatedSessionRow'), frame.indexOf('function drawerDelegatedSessionsHtml'))
  assert.ok(handoffFn.includes('partial: session.tokensPartial === true'))
  assert.ok(css.includes('.cache-hit-pill'))
  const roundsSource = readFileSync(resolve(import.meta.dirname, 'data/usage-rounds.ts'), 'utf8')
  assert.ok(roundsSource.includes('const denominator = input + cacheRead'))
  assert.ok(roundsSource.includes('const percent = (cacheRead / denominator) * 100'))
  assert.equal(roundsSource.includes('cacheRead + cacheWrite'), false)
  assert.equal(roundsSource.includes('input + cacheWrite'), false)
  assert.ok(roundsSource.includes('if (options.telemetryAvailable === false) return null'))
  assert.ok(roundsSource.includes('if (!Number.isFinite(rounds) || rounds <= 1) return null'))
})

test('cache hit: classe visual segue o percentual e não o estado parcial (96% parcial não é âmbar)', () => {
  const helper = frame.slice(frame.indexOf('function cacheHitPillHtml'), frame.indexOf('function botTokensPill'))
  assert.ok(helper.includes('cache-hit-pill is-${info.tone}'))
  assert.ok(helper.includes("' is-partial'"))
  assert.match(css, /\.cache-hit-pill\.is-ok\s*\{[^}]*color:\s*var\(--tf-ctx-ok-ink\)/s)
  assert.match(css, /\.cache-hit-pill\.is-ok\s*\{[^}]*background:\s*color-mix\(in srgb, var\(--tf-ctx-ok\)/s)
  assert.match(css, /\.cache-hit-pill\.is-warn\s*\{[^}]*color:\s*var\(--tf-needs-ink\)/s)
  assert.match(css, /\.cache-hit-pill\.is-bad\s*\{[^}]*color:\s*var\(--tf-ctx-bad-ink\)/s)
  assert.equal(/\.cache-hit-pill[^{]*is-partial[^{]*\{[^}]*--tf-needs/s.test(css), false)
})

test('PR1: Drawer com topo em 1 linha, menu ⋯ Backlog discreto e fechamento por clique fora/Esc preservado', () => {
  const drawerBlock = frame.slice(frame.indexOf('function renderDrawer'), frame.indexOf('function closeDrawer'))
  assert.ok(drawerBlock.includes('<button class="close" data-close-drawer="1" title="Fechar" aria-label="Fechar">✕</button>'))
  assert.ok(drawerBlock.includes('data-toggle-drawer-menu="1"'))
  assert.ok(drawerBlock.includes('aria-expanded="${drawerMenuOpen ? \'true\' : \'false\'}"'))
  assert.ok(drawerBlock.includes('class="inspector-menu" role="menu" data-dom-key="drawer-menu"${drawerMenuOpen ? \'\' : \' hidden\'}'))
  assert.ok(drawerBlock.includes('${backlogButton}'))
  assert.ok(frame.includes('drawerMenuOpen: false'))
  assert.match(css, /\.inspector-top\s*\{[^}]*flex-wrap:\s*nowrap;/s)
  assert.match(css, /\.inspector-actions\s*\{[^}]*flex-wrap:\s*nowrap;/s)
  assert.match(css, /\.drawer \.close\s*\{[^}]*flex:\s*0 0 auto;/s)
  const drawerClick = frame.slice(frame.indexOf("drawer.addEventListener('click'"), frame.indexOf("backdrop.addEventListener('click'"))
  assert.ok(drawerClick.includes('data-toggle-drawer-menu'))
  assert.ok(drawerClick.includes('drawerMenuOpen = !drawerMenuOpen'))
  assert.ok(drawerClick.includes('if (target.dataset.backlogAction !== undefined) {'))
  assert.match(frame, /document\.addEventListener\('keydown', \(event\) => \{\s*if \(\(event as KeyboardEvent\)\.key !== 'Escape'\) return\s*if \(drawerMenuOpen\) \{/)
  assert.ok(frame.includes("const menuTarget = closestElementFromTarget(event.target, '.inspector-menu-wrap')"))
  const footer = frame.slice(frame.indexOf('function drawerFooter'), frame.indexOf('function dispatchNodeFor'))
  assert.ok(footer.includes('⎘ Copiar worker-show'))
})

test('PR1: EXECUÇÕES conta todos os blocos renderizados, ações ↗ à direita e modelo curto sem inventar', () => {
  const execBlock = frame.slice(frame.indexOf('function executionCountsLabel'), frame.indexOf('function drawerFooter'))
  assert.ok(execBlock.includes('Workers (${counts.workers})'))
  assert.ok(execBlock.includes('Bot principal (${counts.principal})'))
  assert.ok(execBlock.includes('Handoffs (${counts.handoffs})'))
  assert.ok(execBlock.includes('<span class="k">Execuções</span>'))
  assert.ok(execBlock.includes('executionHeadHtml({ workers: 0, principal: principalCount, handoffs: handoffCount })'))
  assert.equal(execBlock.includes('Execuções (${sessionCount})'), false)
  const rowBlock = frame.slice(frame.indexOf('function drawerExecutionRow'), frame.indexOf('function drawerExecutions'))
  assert.ok(rowBlock.includes('<span class="exec-actions">${openWorkspace}</span>'))
  const principalFn = frame.slice(frame.indexOf('function drawerPrincipalRowHtml'), frame.indexOf('function findActiveWorkerForDispatch'))
  assert.ok(principalFn.includes('<span class="exec-actions">${principalChatButton}</span>'))
  const handoffBlock = frame.slice(frame.indexOf('function drawerDelegatedSessionRow'), frame.indexOf('function drawerDelegatedSessionsHtml'))
  assert.ok(handoffBlock.includes('<span class="exec-actions">${chatButton}</span>'))
  assert.ok(css.includes('.exec-actions { grid-column: 5; justify-self: end;'))
  assert.ok(rowBlock.includes('const modelShort = resolvedModel.label'))
  assert.ok(rowBlock.includes('shortModelDisplayName(resolvedModel.label) || shortModelName(resolvedModel.short)'))
  assert.equal(rowBlock.includes('const modelShort = resolvedModel.short'), false)
  assert.ok(handoffBlock.includes('shortModelDisplayName(resolvedModel.label) || shortModelName(resolvedModel.short)'))
})

test('PR1: PRÓXIMO PASSO mapeia ctx via índice do Drawer com fallback curto e sem regex de PR', () => {
  const renderBlock = frame.slice(frame.indexOf('function renderDrawer'), frame.indexOf('function closeDrawer'))
  assert.ok(renderBlock.includes('const dispatchOrdinals = currentWorkerOrdinalIndexForItem(item)'))
  assert.ok(renderBlock.includes('humanizeDispatchText('))
  assert.ok(renderBlock.includes('dispatchOrdinals'))
  const builder = readFileSync(resolve(import.meta.dirname, 'data/graph-builder.ts'), 'utf8')
  assert.ok(builder.includes('function itemHasPrReference(item: RawItem): boolean {'))
  assert.ok(builder.includes('return Boolean(pr.url || pr.number != null || pr.state)'))
  assert.equal(/pull\\s\*request/i.test(builder), false)
  assert.equal(builder.includes('item.doneMeans ??') && builder.includes('PR(?='), false)
})

test('PR2 Estágio 1 bloco 1: bot ocioso compacto, expansão estável, Modo Foco e localStorage seguro', () => {
  assert.ok(frame.includes("const FOCUS_MODE_STORAGE_KEY = 'team-flow-cockpit:focus-mode:v1'"))
  assert.ok(frame.includes('function focusModeStorage'))
  assert.ok(frame.includes('function loadSavedFocusMode'))
  assert.ok(frame.includes('function saveFocusMode'))
  assert.ok(frame.includes('focusMode: loadSavedFocusMode()'))
  assert.ok(frame.includes('expandedIdleBots: new Set<string>()'))
  const storageBlock = frame.slice(frame.indexOf('function focusModeStorage'), frame.indexOf('interface PanelState'))
  assert.ok((storageBlock.match(/try \{/g) ?? []).length >= 3)
  assert.ok((storageBlock.match(/catch \{/g) ?? []).length >= 3)
  assert.ok(storageBlock.includes('storage.getItem(FOCUS_MODE_STORAGE_KEY)'))
  assert.ok(storageBlock.includes("storage.setItem(FOCUS_MODE_STORAGE_KEY, enabled ? '1' : '0')"))
  assert.ok(storageBlock.includes("typeof candidate.getItem !== 'function'"))
  assert.ok(storageBlock.includes('return null'))

  const idleBlock = frame.slice(frame.indexOf('function botHasActiveWorker'), frame.indexOf('function botCard(')) + '\n' + frame.slice(frame.indexOf('function botHomeIsClean'), frame.indexOf('function botContextColHtml'))
  assert.ok(idleBlock.includes('botHasActiveWorker(bot)'))
  assert.ok(idleBlock.includes('isBotWorking(bot)'))
  assert.ok(idleBlock.includes('botHomeIsClean(bot)'))
  assert.ok(idleBlock.includes('series.total ?? 0'))
  assert.ok(idleBlock.includes('series.lastContext ?? 0'))
  assert.ok(idleBlock.includes('hasTokenUsage(bot.chatTokens)'))
  assert.ok(idleBlock.includes('function botCompactCard'))
  assert.ok(idleBlock.includes('data-idle-compact="1"'))
  assert.ok(idleBlock.includes('data-toggle-idle-bot="${esc(bot.id)}"'))
  assert.ok(idleBlock.includes('avatarHtml(bot.avatar, bot.accentHex, bot.name, \'sm\')'))
  assert.ok(idleBlock.includes('const model = realBotModelText(bot)'))
  assert.ok(idleBlock.includes('const modelHtml = model'))
  assert.ok(idleBlock.includes('formatBrasiliaShortDateTime(lastAtMs)'))
  assert.ok(idleBlock.includes('último acesso'))
  assert.equal(idleBlock.includes('Home ↗'), false)
  assert.equal(idleBlock.includes('mini-btn bot-home'), false)
  assert.ok(idleBlock.includes('botHomeNameButton(bot, session)'))
  assert.ok(idleBlock.includes('${nameButton}'))
  assert.ok(idleBlock.includes('bot-drag-handle'))

  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('interface LegendState'))
  assert.ok(cardBlock.includes('const idleClean = isIdleCleanBot(bot)'))
  assert.ok(cardBlock.includes('if (idleClean && !expandedIdleBots.has(bot.id))'))
  assert.ok(cardBlock.includes('return botCompactCard(bot, hasSelectedBot, allowDrag, ownerLabel)'))
  assert.ok(cardBlock.includes('const collapseButton = idleClean'))
  assert.ok(cardBlock.includes('Recolher ▴'))
  assert.ok(cardBlock.includes('data-toggle-idle-bot="${esc(bot.id)}"'))
  assert.ok(cardBlock.includes('data-idle-expanded="${idleClean ? \'1\' : \'0\'}"'))

  const botsBlock = frame.slice(frame.indexOf('function botsSection'), frame.indexOf('function currentViewKey'))
  assert.ok(botsBlock.includes('visible.filter((bot) => isHiddenByFocusMode(bot))'))
  assert.ok(botsBlock.includes('const focusHiddenIds = focusMode'))
  assert.ok(botsBlock.includes('const displayedBots = visible.filter((bot) => !focusHiddenIds.has(bot.id))'))
  assert.ok(botsBlock.includes('const hiddenByFocusCount = focusHiddenIds.size'))
  assert.ok(botsBlock.includes('title="Modo Foco: oculta bots ociosos/inativos sem atividade recente"'))
  assert.ok(botsBlock.includes('data-toggle-focus-mode="1"'))
  assert.ok(botsBlock.includes('Modo Foco'))
  assert.ok(botsBlock.includes("${hiddenByFocusCount} ${hiddenByFocusCount === 1 ? 'oculto' : 'ocultos'}"))
  assert.ok(botsBlock.includes('data-bot-order-mode="activity"'))
  assert.ok(botsBlock.includes('data-bot-order-mode="manual"'))

  const viewKeyBlock = frame.slice(frame.indexOf('function currentViewKey'), frame.indexOf('function patchTelemetryDom'))
  assert.ok(viewKeyBlock.includes('focusMode,'))
  assert.ok(viewKeyBlock.includes('[...expandedIdleBots].sort(),'))
  assert.ok(viewKeyBlock.includes('legendPopoverOpen,'))

  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"), frame.indexOf('function emptyMemorySide'))
  assert.ok(clickBlock.includes('[data-toggle-focus-mode]'))
  assert.ok(clickBlock.includes('[data-toggle-idle-bot]'))
  assert.ok(clickBlock.includes('focusMode = !focusMode'))
  assert.ok(clickBlock.includes('saveFocusMode(focusMode)'))
  assert.ok(clickBlock.includes('expandedIdleBots.has(botId)'))
  assert.ok(clickBlock.includes('expandedIdleBots.delete(botId)'))
  assert.ok(clickBlock.includes('expandedIdleBots.add(botId)'))

  assert.ok(css.includes('.bot-card-compact'))
  assert.ok(css.includes('.bot-compact-row'))
  assert.ok(css.includes('.bot-compact-toggle'))
  assert.ok(css.includes('.bot-compact-model'))
  assert.ok(css.includes('.bot-compact-last-access'))
  assert.ok(css.includes('.focus-toggle'))
  assert.ok(css.includes('.focus-hidden'))
  assert.match(css, /@container\s+cockpit\s+\(max-width:\s*560px\)\s*\{\s*\.bots-grid\s*\{\s*grid-template-columns:\s*1fr;\s*\}\s*\}/s)
  assert.ok(css.includes('.bots-grid-mode-activity .bot-drag-handle { display: none; }'))
})

test('PR2 Estágio 1 bloco 2: metadados sem borda de pílula em linha única e pílulas só em estado/alerta', () => {
  const hostBlock = frame.slice(frame.indexOf('function hostPill'), frame.indexOf('function workerHostKind'))
  assert.ok(hostBlock.includes('class="bot-meta-text host-meta ${kind}"'))
  assert.equal(hostBlock.includes('class="pill host'), false)
  const emptyBlock = frame.slice(frame.indexOf('function botEmptyTelemetryTag'), frame.indexOf('function botRecencyTitle'))
  assert.ok(emptyBlock.includes('class="bot-meta-text bot-state-tag state-muted"'))
  assert.equal(emptyBlock.includes('class="pill bot-state-tag'), false)
  assert.ok(emptyBlock.includes('Home limpo · 0 rodadas'))
  assert.ok(emptyBlock.includes('sem telemetria local'))

  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('interface LegendState'))
  assert.equal(cardBlock.includes('bot-linked'), false)
  assert.equal(cardBlock.includes('GitHub'), false)
  assert.equal(cardBlock.includes('class="pill conn"'), false)
  assert.ok(cardBlock.includes('class="bot-meta-text bot-items pa-items-tag"'))
  assert.equal(cardBlock.includes('class="pill bot-items"'), false)
  assert.ok(cardBlock.includes('class="bot-meta-text bot-recency bot-recency-${recency.tone}"'))
  assert.equal(cardBlock.includes('class="pill bot-recency'), false)
  const scopeBlock = frame.slice(frame.indexOf('function botScopePill'), frame.indexOf('function botHomeLivePill'))
  assert.ok(scopeBlock.includes('class="bot-meta-text bot-scope-fixed bot-scope-count"'))
  assert.equal(scopeBlock.includes('class="pill bot-scope-fixed'), false)
  assert.equal(scopeBlock.includes('Somente Home'), false)
  const cacheBlock = frame.slice(frame.indexOf('function cacheHitPillHtml'), frame.indexOf('function botTokensPill'))
  assert.ok(cacheBlock.includes('bot-meta-text cache-hit-pill'))
  assert.equal(cacheBlock.includes('pill cache-hit-pill'), false)
  assert.ok(frame.includes('botContextRingHtml(bot, contextRing, contextTitle)'))
  assert.ok(frame.includes('botContextTitle(bot, effectiveCap)'))
  assert.ok(frame.includes('botMissBadge(bot.chatRounds)'))
  assert.ok(frame.includes('class="pill ctx-pill ctx-tone-${health}"'))
  assert.ok(frame.includes('class="pill miss-alert"'))
  assert.ok(cardBlock.includes('avatarHtml(bot.avatar, bot.accentHex, bot.name, \'sm\')'))
  assert.ok(frame.includes('engineIconTag(rawAgent)'))
  assert.ok(cardBlock.includes('providerBadge'))

  assert.match(css, /\.bot-meta-row\s*\{[^}]*flex-wrap:\s*wrap;[^}]*overflow:\s*visible;/s)
  assert.match(css, /\.bot-meta-text\s*\{[^}]*border:\s*0;[^}]*background:\s*transparent;[^}]*white-space:\s*normal;[^}]*overflow-wrap:\s*anywhere;/s)
  assert.equal(/\.bot-meta-row\s*\{[^}]*flex-wrap:\s*nowrap;/s.test(css), false)
  assert.equal(/\.bot-meta-row\s*\{[^}]*overflow:\s*hidden;/s.test(css), false)
  assert.match(css, /\.bot-recency\s*\{[^}]*border:\s*0;[^}]*background:\s*transparent;/s)
  assert.match(css, /\.bot-tokens\s*\{[^}]*border-radius:\s*0;[^}]*background:\s*transparent;[^}]*border:\s*0;/s)
  assert.match(css, /\.cache-hit-pill\.is-ok\s*\{[^}]*border:\s*1px solid/s)
  assert.match(css, /\.cache-hit-pill\.is-warn\s*\{[^}]*border:\s*1px solid/s)
  assert.match(css, /\.cache-hit-pill\.is-bad\s*\{[^}]*border:\s*1px solid/s)
  assert.match(css, /\.bot-provider-badge\s*\{[^}]*padding:\s*2px 7px;[^}]*border-radius:\s*6px;[^}]*font-size:\s*10\.5px;[^}]*line-height:\s*1\.35;/s)
  for (const tone of ['green', 'yellow', 'orange', 'red']) {
    assert.ok(css.includes(`.ctx-pill.ctx-tone-${tone}`))
  }
})

test('PR2 Estágio 1 bloco 3 / Item 157: header separa status e host com contadores globais e hostFilter independente', () => {
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  assert.ok(topBlock.includes('const orderedBots = applyBotOrder(snap.bots, customBotOrder)'))
  assert.ok(topBlock.includes('const scopedBots = botsInScope(orderedBots)'))
  assert.ok(topBlock.includes('const globalHostOptions = buildHostFilterOptions(orderedBots, orderedBots)'))
  assert.ok(topBlock.includes('const localCount = globalHostOptions.localCount'))
  assert.ok(topBlock.includes('const sshCount = globalHostOptions.sshCount'))
  assert.equal(topBlock.includes('buildHostFilterOptions(scopedBots'), false)
  assert.ok(topBlock.includes("chip('local', 'host-local', localCount"))
  assert.ok(topBlock.includes("chip('ssh', 'host-ssh', sshCount"))
  assert.ok(topBlock.includes('tac-chip-group tac-chip-group-status'))
  assert.ok(topBlock.includes('tac-chip-group tac-chip-group-host'))
  assert.ok(topBlock.indexOf('tac-chip-group-host') < topBlock.indexOf('tac-chip-group-status'))
  assert.ok(topBlock.includes('data-host-chip="${key}"'))
  assert.ok(topBlock.includes('isHostChipActive(key)'))
  const scopeBlock = frame.slice(frame.indexOf('function botsInScope'), frame.indexOf('function botFilterLabel'))
  assert.equal(scopeBlock.includes('botMatchesHostQuickFilter'), false)
  assert.equal(scopeBlock.includes("quickFilter === 'local'"), false)
  const contextBlock = frame.slice(frame.indexOf('function botsFilterContext'), frame.indexOf('function botsSection'))
  assert.ok(contextBlock.includes('filterBotsByHost(scopedBots, hostFilter)'))
  assert.ok(contextBlock.includes('buildHostFilterOptions(orderedBots, scopedBots)'))
  assert.match(css, /\.tac-chip-group\s*\{[^}]*display:\s*inline-flex;[^}]*flex-wrap:\s*nowrap;/s)
  assert.match(css, /\.tac-chip-group-host\s*\{[^}]*border-left:\s*1px solid/s)
  assert.equal(css.includes('.tac-sep'), false)
  assert.equal(frame.includes('tac-sep'), false)
})

test('PR2 Estágio 1 bloco 4: rodapé fino com ? Legenda em popover mantendo filtros e Diagnóstico', () => {
  assert.ok(frame.includes('legendPopoverOpen: false'))
  assert.ok(frame.includes('function legendPopoverHtml'))
  const footerBlock = frame.slice(frame.indexOf('function diagFooterHtml'), frame.indexOf('function humanGate'))
  assert.ok(footerBlock.includes('class="diag-footer"'))
  assert.ok(footerBlock.includes('class="footer-bar"'))
  assert.ok(footerBlock.includes('data-toggle-legend="1"'))
  assert.ok(footerBlock.includes('? Legenda'))
  assert.ok(footerBlock.includes('aria-controls="tac-legend-popover"'))
  assert.ok(footerBlock.includes('data-toggle-diag="1"'))
  assert.ok(footerBlock.includes('legendPopoverHtml(snap)'))
  assert.ok(footerBlock.includes('renderDiagnosticsPopoverHtml(snap, activeLocale)'))
  assert.ok(footerBlock.indexOf('? Legenda') < footerBlock.indexOf('data-toggle-diag="1"'))

  const renderBlock = frame.slice(frame.indexOf('function render()'), frame.indexOf('type InspectorIconName'))
  assert.equal(renderBlock.includes('${legend(snap)}'), false)
  assert.ok(renderBlock.includes('diagFooterHtml(snap, noticeLines)'))

  const popoverBlock = frame.slice(frame.indexOf('function legendPopoverHtml'), frame.indexOf('function orderedBotsForDisplay'))
  assert.ok(popoverBlock.includes('class="legend-popover"'))
  assert.ok(popoverBlock.includes('id="tac-legend-popover"'))
  assert.ok(popoverBlock.includes('legend(snap)'))
  const legendBlock = frame.slice(frame.indexOf('function legend('), frame.indexOf('function legendPopoverHtml'))
  assert.ok(legendBlock.includes('data-quick="${entry.quick}"'))
  assert.ok(legendBlock.includes('data-filter="${entry.filter}"'))

  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"), frame.indexOf('function emptyMemorySide'))
  assert.ok(clickBlock.includes('[data-toggle-legend]'))
  assert.ok(clickBlock.includes('legendPopoverOpen = !legendPopoverOpen'))
  assert.ok(clickBlock.includes('[data-quick]'))
  assert.ok(clickBlock.includes('[data-filter]'))

  const docClickStart = frame.indexOf("document.addEventListener('click'")
  const docClickBlock = frame.slice(docClickStart, frame.indexOf("root.addEventListener('click'", docClickStart))
  assert.ok(docClickBlock.includes('.legend-popover, .legend, [data-toggle-legend]'))
  assert.ok(docClickBlock.includes('closesLegend'))
  assert.ok(docClickBlock.includes('legendPopoverOpen = false'))
  assert.ok(docClickBlock.includes('.diag-popover, [data-toggle-diag]'))
  assert.ok(docClickBlock.includes('diagPopoverOpen = false'))
  assert.ok(docClickBlock.includes('#tac-sys-popover'))
  assert.equal((docClickBlock.match(/render\(\)/g) ?? []).length, 1)

  const escapeStart = frame.indexOf("document.addEventListener('keydown'")
  const escapeBlock = frame.slice(escapeStart, frame.indexOf("document.addEventListener('click'", escapeStart))
  assert.ok(escapeBlock.includes('legendPopoverOpen = false'))
  assert.ok(escapeBlock.includes('diagPopoverOpen = false'))
  assert.ok(escapeBlock.includes('closeSysPopover()'))
  const keydownBlock = frame.slice(
    frame.indexOf("root.addEventListener('keydown'"),
    frame.indexOf('const SYS_POPOVER_CLOSED')
  )
  assert.ok(keydownBlock.includes('[data-toggle-legend]'))
  assert.ok(keydownBlock.includes('legendPopoverOpen = !legendPopoverOpen'))

  assert.match(css, /\.footer-bar\s*\{[^}]*display:\s*flex;[^}]*border-top:\s*1px solid/s)
  assert.ok(css.includes('.footer-btn'))
  assert.ok(css.includes('.legend-popover'))
  assert.ok(css.includes('.diag-popover'))
})

test('Atividade: badges semânticos, atores separados, contagens nas pills e chevron com contraste', () => {
  assert.ok(frame.includes('activityBadgeLabel(event)'))
  assert.ok(frame.includes('activityBadgeTone(event)'))
  assert.ok(frame.includes('activityActorParts(event)'))
  assert.ok(frame.includes('actorParts.targetTruncatable'))
  assert.ok(frame.includes("'act-actors act-actors-target-long'"))
  assert.ok(frame.includes('<span class="${actorsClass}" title="${esc(actors)}">${actorsHtml}</span>'))
  assert.equal(frame.includes('<span class="act-actors act-actors-target-long" title'), false)
  assert.ok(frame.includes('countActivityFilters(snap.activityFeed)'))
  assert.ok(frame.includes('<span class="act-badge act-${esc(tone)}">${esc(badgeLabel)}</span>'))
  assert.ok(frame.includes('<span class="act-actor-from">${esc(actorParts.actor)}</span>'))
  assert.ok(frame.includes('<span class="act-actor-to">→ ${esc(actorParts.target)}</span>'))
  assert.ok(frame.includes('data-activity-count="${count}"'))
  assert.ok(frame.includes('aria-label="${esc(`${option.label} (${count})`)}"'))
  assert.equal(frame.includes('activityEventTone(event.category)'), false)
  assert.equal(frame.includes('activityKindLabel(event.kind)'), false)

  const actorsRule = /\.act-actors\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(actorsRule.includes('display: inline-flex;'))
  assert.ok(actorsRule.includes('align-items: baseline;'))
  assert.ok(actorsRule.includes('min-width: 0;'))
  assert.ok(actorsRule.includes('max-width: 58%;'))
  assert.ok(actorsRule.includes('overflow: hidden;'))
  assert.equal(actorsRule.includes('max-width: 32%'), false)
  const actorFromRule = /\.act-actor-from\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(actorFromRule.includes('flex: 0 1 auto;'))
  assert.ok(actorFromRule.includes('min-width: 0;'))
  assert.ok(actorFromRule.includes('overflow: hidden;'))
  assert.ok(actorFromRule.includes('text-overflow: ellipsis;'))
  assert.ok(actorFromRule.includes('white-space: nowrap;'))
  const actorToRule = /\.act-actor-to\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(actorToRule.includes('flex-shrink: 0;'))
  assert.ok(actorToRule.includes('white-space: nowrap;'))
  const longFromRule =
    /\.act-actors-target-long\s+\.act-actor-from\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(longFromRule.includes('flex-shrink: 0;'))
  assert.ok(longFromRule.includes('white-space: nowrap;'))
  const longToRule =
    /\.act-actors-target-long\s+\.act-actor-to\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(longToRule.includes('flex: 0 1 auto;'))
  assert.ok(longToRule.includes('min-width: 0;'))
  assert.ok(longToRule.includes('overflow: hidden;'))
  assert.ok(longToRule.includes('text-overflow: ellipsis;'))
  assert.ok(longToRule.includes('white-space: nowrap;'))
  const headRule = /\.act-row-head\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(headRule.includes('display: flex;'))
  assert.ok(headRule.includes('align-items: center;'))
  assert.ok(headRule.includes('min-width: 0;'))
  assert.ok(headRule.includes('overflow: hidden;'))
  const summaryRule = /\.act-summary\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.match(summaryRule, /flex:\s*1 1 /)
  assert.ok(summaryRule.includes('min-width: 0;'))
  assert.ok(summaryRule.includes('overflow: hidden;'))
  assert.ok(summaryRule.includes('text-overflow: ellipsis;'))
  assert.ok(summaryRule.includes('white-space: nowrap;'))

  for (const tone of ['handoff', 'done', 'canceled', 'error', 'question', 'reply']) {
    assert.match(css, new RegExp(`--tf-act-${tone}:\\s*#[0-9a-fA-F]{6};`))
    assert.match(
      css,
      new RegExp(
        `--tf-act-${tone}-ink:\\s*color-mix\\(in srgb, var\\(--tf-act-${tone}\\) [^;]*var\\(--tf-fg\\)\\);`
      )
    )
    assert.match(css, new RegExp(`\\.act-badge\\.act-${tone}\\s*\\{[^}]*var\\(--tf-act-${tone}-ink`))
  }
  for (const cls of ['worker', 'item', 'neutral']) {
    assert.match(css, new RegExp(`\\.act-badge\\.act-${cls}\\s*\\{`))
  }
  assert.match(css, /\.act-filter::after\s*\{[^}]*content:\s*" \(" attr\(data-activity-count\) "\)";/s)
  const caretRule = /\.act-caret\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.match(caretRule, /color:\s*color-mix\(in srgb, var\(--tf-fg\)/)
  assert.match(
    css,
    /\.act-row-link:hover \.act-caret,\s*\.act-row-expanded \.act-caret\s*\{[^}]*color:\s*var\(--tf-fg\);/s
  )
})

test('Estágio 2: i18n do chat mais recente/gráfico, estado visual único e toggle preservado', () => {
  assert.equal(translateUiTextToEnglish('Último chat · 1 rodada'), 'Latest chat · 1 round')
  assert.equal(translateUiTextToEnglish('Último chat · 3 rodadas'), 'Latest chat · 3 rounds')
  assert.equal(translateUiTextToEnglish('Home · 2 rodadas'), 'Home · 2 rounds')
  assert.equal(translateUiTextToEnglish('▸ Gráfico'), '▸ Chart')
  assert.equal(translateUiTextToEnglish('▾ Gráfico'), '▾ Chart')
  assert.ok(frame.includes('expandedBotCharts: new Set<string>()'))
  assert.ok(frame.includes('[...expandedBotCharts].sort()'))
  assert.ok(frame.includes('data-bot-chart-toggle="${esc(options.toggleId)}"'))
  assert.ok(frame.includes('expandedBotCharts.has(bot.id)'))
  assert.ok(frame.includes('resolveBotVisualState(bot'))
  assert.ok(frame.includes('const hostBadge = botHostBadgeHtml(bot)'))
  assert.ok(frame.includes('resolveBotHostEnvironment(bot)'))
  assert.ok(frame.includes("bot.telemetryChat?.isHome === false"))
  assert.ok(css.includes('.bot-chart-toggle'))
  assert.ok(css.includes('.bot-chart-collapsed'))
  assert.ok(css.includes('.bot-chart-scope'))

  const baseBot: BotNode = {
    id: 'bot-visual',
    folder: 'bot-visual',
    name: 'Bot Visual',
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode',
    rawAgent: 'opencode',
    liveProvider: 'opencode',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#1f6feb',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local'
  }
  const now = Date.UTC(2026, 11, 23, 12, 0, 0)
  const inactive = resolveBotVisualState(
    { ...baseBot, liveState: 'waiting' },
    { lastActivityAtMs: now - 20 * 3_600_000, now }
  )
  assert.equal(inactive.key, 'inactive')
  assert.equal(inactive.tone, 'idle')
  assert.equal(inactive.dotClass, 'st-idle')
  assert.equal(inactive.stateLabel, 'Inativa')
  assert.equal(inactive.isInactive, true)
  assert.equal(inactive.collapseChartByDefault, true)
  assert.equal(inactive.tone === 'wait' || inactive.dotClass === 'st-wait', false)

  const executing = resolveBotVisualState(
    {
      ...baseBot,
      activeWorkers: [
        {
          dispatchId: 'ctx_visual',
          taskId: 'task-visual',
          parentBotId: baseBot.id,
          parentBotName: baseBot.name,
          agent: 'opencode',
          agentIconSrc: null,
          modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
          host: 'Local',
          workspaceLabel: 'ws',
          state: 'working',
          startedAtMs: now - 10_000
        }
      ]
    },
    { lastActivityAtMs: now - 5_000, now }
  )
  assert.equal(executing.key, 'active')
  assert.equal(executing.tone, 'work')
  assert.equal(executing.dotClass, 'st-work')
  assert.equal(executing.stateLabel, 'Ativo')
  assert.equal(executing.isExecuting, true)
  assert.equal(executing.isActive, true)
  assert.equal(executing.collapseChartByDefault, false)

  const idleRecent = resolveBotVisualState(
    { ...baseBot, liveState: 'idle' },
    { lastActivityAtMs: now - 60_000, now }
  )
  assert.equal(idleRecent.key, 'idle')
  assert.equal(idleRecent.tone, 'idle')
  assert.equal(idleRecent.dotClass, 'st-idle')
  assert.equal(idleRecent.stateLabel, 'Ocioso')
  assert.equal(idleRecent.isInactive, false)
  assert.equal(idleRecent.collapseChartByDefault, true)
})

test('Item 141: cache hit e contadores saem da linha principal e entram no bloco expandido do Gráfico', () => {
  const chartFn = frame.slice(frame.indexOf('function botChartHtml'), frame.indexOf('function botsLegendHtml'))
  assert.ok(frame.includes('telemetryHtml?: string'))
  assert.ok(chartFn.includes('options.telemetryHtml'))
  assert.ok(chartFn.includes('class="bot-chart-telemetry"'))
  const collapsedBranch = chartFn.slice(
    chartFn.indexOf('if (options.collapsed) {'),
    chartFn.indexOf('const visible = series.rounds.slice')
  )
  assert.equal(collapsedBranch.includes('telemetryHtml'), false)
  assert.equal(collapsedBranch.includes('botsLegendHtml'), false)
  assert.ok(
    chartFn.indexOf('${toggleHtml}') < chartFn.indexOf('${telemetryHtml}'),
    'métricas devem ficar abaixo do toggle do gráfico'
  )
  assert.ok(
    chartFn.indexOf('${telemetryHtml}') < chartFn.indexOf('${botsLegendHtml(true)}'),
    'legenda inline deve ficar junto da telemetria dentro do gráfico'
  )
  assert.ok(
    chartFn.indexOf('${botsLegendHtml(true)}') < chartFn.indexOf('class="bot-chart-area"'),
    'legenda inline deve ficar acima das barras do gráfico'
  )
  assert.ok(
    chartFn.indexOf('${telemetryHtml}') < chartFn.indexOf('class="bot-chart-area"'),
    'métricas devem ficar acima das barras do gráfico'
  )

  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('interface LegendState'))
  assert.ok(cardBlock.includes('const chartTelemetryHtml = series'))
  assert.ok(cardBlock.includes('cacheHitPillHtml(cacheHit, bot.chatTokens'))
  assert.ok(cardBlock.includes('${botTokensPill(bot, scopeLabel)}'))
  assert.ok(cardBlock.includes('telemetryHtml: chartTelemetryHtml'))
  const metaLine = cardBlock.slice(
    cardBlock.indexOf('<div class="bot-chips bot-meta-row'),
    cardBlock.indexOf('<div class="pa-ctx-col')
  )
  assert.ok(metaLine.includes('${missBadge}'))
  assert.equal(metaLine.includes('cacheHitPill'), false)
  assert.equal(metaLine.includes('botTokensPill'), false)
  assert.equal(metaLine.includes('botContextPill'), false)
  assert.equal(cardBlock.includes('const telemetryPills = series'), false)

  const telemetryRule = /\.bot-chart-telemetry\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(telemetryRule.includes('display: flex;'))
  assert.ok(telemetryRule.includes('flex-wrap: wrap;'))
  assert.ok(telemetryRule.includes('align-items: center;'))
  assert.ok(telemetryRule.includes('min-width: 0;'))
})

test('Estágio 3: CSS Precision Ops, anel radial transparente, legenda inline e responsividade', () => {
  for (const selector of [
    '.pa-top-wrap',
    '.pa-filterbar',
    '.pa-belt-empty-inline',
    '.pa-belt-manual-bar',
    '.pc-ring-wrap.bot-ctx-ring',
    '.bot-ctx-ring-progress',
    '.bot-ctx-ring-val',
    '.pa-ctx-readout',
    '.bots-legend.bots-legend-inline',
    '.pa-row'
  ]) {
    assert.ok(css.includes(selector), `CSS deveria conter ${selector}`)
  }
  for (const tone of ['green', 'yellow', 'orange', 'red', 'neutral']) {
    assert.match(
      css,
      new RegExp(`\\.bot-ctx-ring\\.ctx-tone-${tone}\\s*\\{[^}]*background:\\s*transparent;[^}]*border:\\s*none;`, 's'),
      `anel ${tone} deveria ter fundo/borda transparentes`
    )
  }
  assert.match(css, /\.tac-bar\.pa-top-wrap\s*\{[^}]*background:\s*transparent;[^}]*border:\s*0;/s)
  assert.match(css, /\.pa-filterbar \.pa-seg\s*\{[^}]*border:\s*1px solid transparent;[^}]*background:\s*transparent;[^}]*color:/s)
  assert.match(css, /\.pa-belt-empty-inline\s*\{[^}]*display:\s*flex;[^}]*border-top:\s*1px solid/s)
  assert.match(css, /\.pa-bot-list \.bots-legend\.bots-legend-inline\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;/s)
  assert.ok(css.includes('@container cockpit (max-width: 600px)'))
  assert.ok(css.includes('@container cockpit (max-width: 440px)'))
})

test('Estágio 3: drag-and-drop manual e rodapé ? Legenda · Diagnóstico preservados', () => {
  assert.equal(BOT_CARD_DRAG_SELECTOR, '.bot-card[data-bot-card]')
  assert.equal(BOT_DRAG_GRIP_SELECTOR, '.bot-drag-handle')
  assert.ok(frame.includes('class="bot-card pa-row bot-row-precision'))
  assert.ok(frame.includes('data-bot-card="${esc(bot.id)}"'))
  assert.ok(frame.includes('class="bot-drag-handle"'))
  assert.ok(frame.includes('armBotCardFromTarget'))
  assert.ok(frame.includes('canStartBotDrag'))
  assert.ok(frame.includes('data-toggle-empty-belt'))
  assert.ok(frame.includes('data-belt-backlog-shortcut'))
  const footerBlock = frame.slice(frame.indexOf('function diagFooterHtml'), frame.indexOf('function humanGate'))
  assert.ok(footerBlock.includes('? Legenda'))
  assert.ok(footerBlock.includes('data-toggle-diag="1"'))
  assert.ok(footerBlock.indexOf('? Legenda') < footerBlock.indexOf('data-toggle-diag="1"'))
  assert.equal(getPanelStrings('pt-BR').diagBarLabel, 'Diagnóstico')
})

test('Esteira responsiva 520–640px: oculta cabeçalho e empilha linha em 2 faixas sem colisão', () => {
  assert.ok(css.includes('@container cockpit (max-width: 519px)'))
  const block = /@container cockpit \(min-width: 520px\) and \(max-width: 640px\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
  assert.ok(block.includes('.pipe-head { display: none; }'))
  assert.match(block, /\.pipe-row\s*\{[^}]*grid-template-columns:\s*auto minmax\(0,\s*1fr\) auto;/s)
  assert.match(block, /\.pipe-row\s*\{[^}]*grid-template-areas:\s*"stage item action"\s*"owner link age";/s)
  assert.match(block, /\.pipe-title\s*\{[^}]*white-space:\s*normal;[^}]*overflow-wrap:\s*anywhere;/s)
})

test('Item 148 Opção C / Item 155: Home limpa sem rótulo/ícone/tooltip, chat secundário worker-like, anti-duplicação e i18n', () => {
  assert.equal(translateUiTextToEnglish('Home limpa'), 'Home limpa')
  assert.equal(translateUiTextToEnglish('○ Agora'), '○ Just now')
  assert.equal(translateUiTextToEnglish('○ Há 5m'), '○ 5m ago')
  assert.equal(translateUiTextToEnglish('○ Há 2h'), '○ 2h ago')
  assert.equal(translateUiTextToEnglish('○ Há 1d'), '○ 1d ago')
  assert.equal(translateUiTextToEnglish('○ Sem atividade'), '○ No activity')
  assert.equal(translateUiTextToEnglish('42% · 12r'), '42% · 12r')
  assert.equal(translateUiTextToEnglish('ctx 32,0k · 2r'), 'ctx 32,0k · 2r')
  assert.equal(
    translateUiTextToEnglish('pós-/clear em 23/12/2026 18:00 BRT'),
    'pós-/clear em 23/12/2026 18:00 BRT'
  )
  assert.equal(
    translateUiTextToEnglish(
      'Abrir chat de Bot: Título · 42% · 12r · última atividade 23/12/2026 18:00 BRT · modelo OpenCode · sessão chat-1'
    ),
    'Open chat of Bot: Título · 42% · 12r · last activity 23/12/2026 18:00 BRT · model OpenCode · session chat-1'
  )

  const cleanBlock = frame.slice(frame.indexOf('function botCleanHome('), frame.indexOf('function parseBrtDateTimeMs'))
  assert.ok(cleanBlock.includes('bot.chatRounds?.clean === true'))
  assert.equal(cleanBlock.includes('botCleanHomeDetail'), false)
  assert.equal(cleanBlock.includes('pós-/clear em'), false)
  assert.equal(cleanBlock.includes('Home limpa'), false)
  assert.ok(cleanBlock.includes("if (botCleanHome(bot)) return { summary: '', title: '' }"))
  assert.ok(cleanBlock.includes('function botScopeSummary'))
  assert.ok(cleanBlock.includes('function botScopeSpanHtml'))
  assert.ok(frame.includes('function botChartSeries'))
  assert.ok(cleanBlock.includes('function recentNonHomeChatMeta'))
  assert.ok(cleanBlock.includes('`${rounds}r`'))
  assert.equal(cleanBlock.includes('Chat ativo'), false)
  assert.equal(cleanBlock.includes('bot-secondary-chat-btn'), false)
  assert.ok(cleanBlock.includes('function recentChatListedInSubcards'))
  assert.ok(cleanBlock.includes("if (sessionId && recentChatListedInSubcards(bot, sessionId)) return ''"))
  assert.ok(cleanBlock.includes('function chatAgoText'))
  assert.ok(cleanBlock.includes('chatParentTimeLabel('))
  assert.ok(cleanBlock.includes('chatParentBarHtml('))
  assert.ok(cleanBlock.includes('data-open-bot="${esc(bot.id)}"'))
  assert.ok(cleanBlock.includes('data-chat-id="${esc(sessionId)}"'))
  assert.ok(cleanBlock.includes('data-open-recent-chat="${esc(sessionId)}"'))
  assert.ok(cleanBlock.includes('resolveChatOrigin(chat, bots, locale)'))
  assert.ok(frame.includes('bot-secondary-chat-link'))
  assert.equal(cleanBlock.includes('bot-secondary-chat-open'), false)
  assert.equal(cleanBlock.includes('bot-secondary-chat-title-btn'), false)
  assert.ok(cleanBlock.includes('data-recent-chat-slot="${esc(bot.id)}"'))

  const chartFn = frame.slice(frame.indexOf('function botChartHtml'), frame.indexOf('function botsLegendHtml'))
  assert.equal(chartFn.includes('series.clean === true'), false)
  assert.equal(chartFn.includes('bot-chart-clean-state'), false)
  assert.equal(chartFn.includes('Home limpa · 0 rodadas'), false)

  const scopeFn = frame.slice(frame.indexOf('function botChartScopeInfo'), frame.indexOf('function botChartHtml'))
  assert.equal(scopeFn.includes('Home limpa'), false)
  assert.ok(scopeFn.includes('chat.isHome === false'))
  assert.ok(scopeFn.includes("label: 'Último chat'"))

  const ringFn = frame.slice(frame.indexOf('function botContextRingHtml'), frame.indexOf('function botMissBadge'))
  assert.ok(ringFn.includes('data-ctx-clean="${ring.clean ? \'1\' : \'0\'}"'))
  assert.ok(ringFn.includes('ring.clean ? \'is-clean\' : \'\''))

  const emptyFn = frame.slice(frame.indexOf('function botEmptyTelemetryTag'), frame.indexOf('function botRecencyTitle'))
  assert.ok(emptyFn.includes("if (botCleanHome(bot)) return ''"))
  assert.equal(emptyFn.includes('data-clean-home'), false)
  assert.equal(emptyFn.includes('Home limpa · 0 rodadas'), false)
  assert.ok(emptyFn.includes('Home limpo · 0 rodadas'))

  const patchBlock = frame.slice(frame.indexOf('function patchTelemetryDom'), frame.indexOf('function render(): void'))
  assert.ok(patchBlock.includes('updateTelemetrySlotsDom(snap)'))
  assert.ok(frame.includes("root.querySelectorAll<HTMLElement>('[data-recent-chat-slot]')"))
  assert.ok(frame.includes("root.querySelectorAll<HTMLElement>('[data-bot-state-slot]')"))
  assert.ok(frame.includes("root.querySelectorAll<HTMLElement>('[data-bot-miss-slot]')"))
  assert.ok(frame.includes("root.querySelectorAll<HTMLElement>('[data-bot-row-foot]')"))
  assert.ok(frame.includes("root.querySelectorAll<HTMLElement>('[data-bot-chart-slot]')"))
  assert.ok(frame.includes('function patchSlotHtml(slot: HTMLElement, html: string, translate = false): void'))
  assert.ok(frame.includes('const patchedSlotHtml = new WeakMap<object, string>()'))
  assert.ok(frame.includes('recentNonHomeChatHtml(bot, now)'))
  assert.ok(frame.includes('translatePanelDomToEnglish(slot)'))

  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('interface LegendState'))
  assert.ok(cardBlock.includes('data-bot-miss-slot="${esc(bot.id)}"'))
  assert.ok(cardBlock.includes('data-bot-state-slot="${esc(bot.id)}"'))
  assert.ok(cardBlock.includes('data-bot-row-foot="${esc(bot.id)}"'))
  assert.ok(cardBlock.includes('data-bot-chart-slot="${esc(bot.id)}"'))
  assert.ok(cardBlock.includes('recentNonHomeChatSlotHtml(bot, now)'))
  assert.equal(cardBlock.includes('bot-clean-home'), false)
  assert.ok(cardBlock.includes('botScopeSpanHtml(scope)'))
  assert.equal(cardBlock.includes('pós-/clear em'), false)
  const compactBlock = frame.slice(frame.indexOf('function botCompactCard'), frame.indexOf('function botCard('))
  assert.ok(compactBlock.includes('recentNonHomeChatSlotHtml(bot, now)'))

  const cssWithoutGanttPhase = css.replace(/\.exec-graph-gantt-phase\s*\{[^}]*\}/gs, '')
  assert.equal(cssWithoutGanttPhase.includes('dashed'), false)
  assert.equal(css.includes('.bot-secondary-chat-btn'), false)
  assert.equal(css.includes('.bot-chart-clean-state'), false)
  assert.ok(css.includes('.bot-secondary-chat-row'))
  assert.ok(css.includes('.bot-secondary-chat-link:focus-visible'))
  assert.equal(css.includes('.bot-secondary-chat-title-btn'), false)
  assert.equal(css.includes('.bot-secondary-chat-open'), false)
  assert.ok(css.includes('.bot-secondary-chat-title'))
  assert.ok(css.includes('.bot-secondary-chat-tag'))
  assert.ok(css.includes('.bot-secondary-chat-meta'))
  assert.ok(css.includes('.bot-secondary-chat-state'))
  assert.ok(css.includes('.bot-secondary-chat-time'))
  assert.ok(css.includes('.bot-chat-children[data-chat-kind="handoff"]'))
  assert.ok(css.includes('.bot-chat-children[data-chat-kind="chat"]'))
  assert.ok(css.includes('.chat-origin-avatar'))
  assert.ok(css.includes('.chat-origin-avatar-fallback'))
  assert.equal(css.includes('.bot-clean-home'), false)
  assert.ok(css.includes('.bot-recent-chat-slot:empty'))
  assert.ok(css.includes('.bot-state-slot:empty, .bot-miss-slot:empty, .bot-chart-slot:empty, .bot-recent-chat-slot:empty, .pa-row-foot:empty { display: none; }'))
  const titleRule = /(?:^|\n)\.bot-secondary-chat-title\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(titleRule.includes('min-width: 0;'))
  assert.ok(titleRule.includes('overflow: hidden;'))
  assert.ok(titleRule.includes('text-overflow: ellipsis;'))
  assert.ok(titleRule.includes('white-space: nowrap;'))
  const buttonRule = /\.bot-secondary-chat-row\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(buttonRule.includes('display: flex;'))
  assert.ok(buttonRule.includes('max-width: 100%;'))
  assert.ok(buttonRule.includes('min-width: 0;'))
  assert.equal(/position:\s*(absolute|fixed)/.test(buttonRule), false)
  const slotRule = /\.pa-bot-list \.bot-recent-chat-slot\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(slotRule.includes('min-width: 0;'))
  assert.ok(slotRule.includes('margin-left: 0;'))
  const metaRule = /\.bot-secondary-chat-meta\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(metaRule.includes('border-radius: 999px;'))
  assert.ok(metaRule.includes('border: 1px solid var(--tf-border);'))
  const map = readFileSync(resolve(import.meta.dirname, '..', 'docs', 'CODEBASE_MAP.md'), 'utf8')
  assert.ok(map.includes('recentNonHomeChat'))
  assert.ok(map.includes('Opção C'))
  assert.ok(map.includes('Home limpa'))
  assert.ok(map.includes('Passado por'))
  assert.ok(map.includes('Sent by'))
  assert.ok(map.includes('bot-secondary-chat-link'))
})

test('Item 170: legenda Worker/branch fora do dropdown sem thread-foot, chat-pai compacto e título clicável', () => {
  const threadBlock = frame.slice(frame.indexOf('function workerThread'), frame.indexOf('function botCountSummary'))
  assert.ok(threadBlock.includes('class="thread-legend"'))
  assert.ok(threadBlock.includes('data-dom-key="thread-legend:${esc(worker.dispatchId)}"'))
  assert.ok(threadBlock.includes('thread-title-row'))
  assert.ok(threadBlock.includes('thread-open-arrow'))
  assert.ok(threadBlock.includes('class="thread-title thread-title-link"'))
  assert.ok(threadBlock.includes('thread-chat-title'))
  assert.ok(threadBlock.includes('chatOpenTarget.attrs'))
  assert.equal(threadBlock.includes('Abrir chat ↗</button>'), false)
  assert.equal(threadBlock.includes('thread-chat-open'), false)
  assert.ok(threadBlock.includes('copyableWorkerDispatchId(worker.dispatchId)'))
  assert.ok(threadBlock.indexOf('${legendHtml}') < threadBlock.indexOf('${body}'))
  assert.equal(threadBlock.includes('thread-foot'), false)
  assert.equal(threadBlock.includes('workspaceFoot'), false)
  assert.ok(frame.includes('/^ctx_/i.test(id)'))
  const chatFn = frame.slice(frame.indexOf('function recentNonHomeChatHtml'), frame.indexOf('function recentNonHomeChatSlotHtml'))
  assert.equal(chatFn.includes('bot-secondary-chat-title-btn'), false)
  assert.equal(chatFn.includes('bot-secondary-chat-open'), false)
  assert.equal(chatFn.includes('Abrir chat ↗</button>'), false)
  assert.ok(chatFn.includes('chatParentBarHtml('))
  assert.ok(chatFn.includes('resolveChatOrigin('))
  assert.ok(chatFn.includes('data-open-recent-chat'))
  assert.equal(chatFn.includes('<button type="button" class="bot-secondary-chat-row"'), false)
  assert.ok(frame.includes('function chatParentBarHtml('))
  assert.ok(frame.includes('bot-secondary-chat-link'))
  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('interface LegendState'))
  assert.ok(cardBlock.includes('buildChatHierarchy('))
  assert.ok(cardBlock.includes('bot-chat-children'))
  assert.ok(cardBlock.indexOf('${threads}') < cardBlock.indexOf('${recentStandalone}'))
  const parallelFn = frame.slice(frame.indexOf('function botParallelSubcards'), frame.indexOf('function botScopePill'))
  assert.ok(parallelFn.includes('return [...workers, ...chats]'))
  assert.ok(css.includes('.thread-legend'))
  assert.ok(css.includes('.thread-legend-sep'))
  assert.ok(css.includes('.thread-title-row'))
  assert.ok(css.includes('.thread-open-arrow'))
  assert.equal(css.includes('.thread-chat-open'), false)
  assert.equal(css.includes('.bot-secondary-chat-title-btn'), false)
  assert.ok(css.includes('.bot-secondary-chat-link:focus-visible'))
  assert.equal(css.includes('.thread-foot'), false)
  assert.equal(css.includes('.bot-secondary-chat-row:hover'), false)
})

test('Item 154: bot-home-name abre a Home sem herdar chatId de chat paralelo', () => {
  const compactBlock = frame.slice(frame.indexOf('function botCompactCard'), frame.indexOf('function botCard('))
  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('interface LegendState'))
  assert.ok(compactBlock.includes('const session = botHomeSession(bot)'))
  assert.ok(compactBlock.includes('const nameButton = botHomeNameButton(bot, session)'))
  assert.ok(cardBlock.includes('const session = homeSession'))
  assert.ok(cardBlock.includes('const nameButton = botHomeNameButton(bot, session)'))
  assert.equal(compactBlock.includes("bot.activeWorkers.find((worker) => worker.kind === 'session')"), false)
  assert.equal(cardBlock.includes("bot.activeWorkers.find((worker) => worker.kind === 'session')"), false)
  assert.equal(frame.includes("const session = botHomeSession(bot) ?? bot.activeWorkers.find"), false)
  const attrsBlock = frame.slice(frame.indexOf('function botHomeOpenDataAttrs'), frame.indexOf('function botHomeNameButton'))
  assert.ok(attrsBlock.includes('const homeSession = session && isOwnHomeSession(session, bot) ? session : undefined'))
  assert.ok(attrsBlock.includes('homeSession?.chatId ? `data-chat-id="${esc(homeSession.chatId)}"` : \'\''))
  assert.ok(frame.includes('function isOwnHomeSession'))
  assert.ok(frame.includes('class="bot-name pa-name bot-home-name" ${botHomeOpenDataAttrs(bot, session)}'))
})

test('Item 154: pipe-row em 420px reserva coluna auto para a acao e preserva o layout padrao', () => {
  const narrowBlock =
    /@container cockpit \(max-width: 519px\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
  assert.ok(narrowBlock.includes('.pipe-row { grid-template-columns: 122px minmax(0, 1fr) auto max-content; gap: 6px; }'))
  assert.equal(narrowBlock.includes('48px'), false)
  assert.ok(narrowBlock.includes('.pipe-owner, .pipe-link { display: none; }'))
  assert.ok(css.includes('grid-template-columns: 122px minmax(0, 1fr) 128px 118px 92px auto;'))
  assert.ok(css.includes('.pipe-backlog-btn, .kb-backlog-btn, .backlog-bring-btn, .drawer-backlog-btn {'))
})

test('Item 152: regra única de clique e deduplicação de notas no workerThread', () => {
  const noteBlock = frame.slice(frame.indexOf('function normalizeWorkerNoteText'), frame.indexOf('function sessionChatIdOf'))
  assert.ok(noteBlock.includes('replace(/\\s+/g'))
  assert.ok(noteBlock.includes('{3,}'))
  assert.ok(noteBlock.includes('|…'))
  assert.ok(noteBlock.includes('))+$'))
  assert.ok(noteBlock.includes('if (progressNorm === messageNorm || messageNorm.includes(progressNorm)) return { message }'))
  assert.ok(noteBlock.includes('if (progressNorm.includes(messageNorm)) return { message: progress }'))
  assert.ok(noteBlock.includes('return { message, progress }'))
  const sessionBlock = frame.slice(frame.indexOf('function sessionChatIdOf'), frame.indexOf('function copyableWorkerDispatchId'))
  assert.ok(sessionBlock.includes("suffix.toLowerCase() !== 'home'"))
  const clickHandler = frame.slice(frame.indexOf("root.addEventListener('click'"))
  assert.match(clickHandler, /if \(target\.dataset\.toggleThread\) \{\s*event\.preventDefault\?\.\(\)\s*event\.stopPropagation\?\.\(\)/s)
  assert.match(clickHandler, /if \(target\.dataset\.openBot\) \{\s*event\.preventDefault\?\.\(\)\s*event\.stopPropagation\?\.\(\)/s)
  assert.match(clickHandler, /if \(target\.dataset\.openWorkspace[^\n]*\{\s*event\.preventDefault\?\.\(\)\s*event\.stopPropagation\?\.\(\)/s)
  assert.match(clickHandler, /if \(target\.dataset\.copyDispatchId\) \{\s*event\.preventDefault\?\.\(\)\s*event\.stopPropagation\?\.\(\)/s)
  assert.match(clickHandler, /else if \(target\.dataset\.openItem\) \{\s*event\.preventDefault\?\.\(\)\s*event\.stopPropagation\?\.\(\)/s)
})

test('Item 157: hostFilter segmentado na bots-toolbar, badge remoto universal, sanitização, i18n e aparência', () => {
  assert.ok(frame.includes('buildHostFilterOptions'))
  assert.ok(frame.includes('filterBotsByHost'))
  assert.ok(frame.includes('sanitizeHostFilter'))
  assert.ok(frame.includes('resolveBotHostEnvironment'))
  assert.ok(frame.includes('hostFilter: HOST_FILTER_ALL'))
  assert.ok(frame.includes('hostFilter = sanitizeHostFilter(hostFilter, snap.bots)'))
  assert.ok(frame.includes('hostFilter = sanitizeHostFilter(hostFilter, next.bots)'))
  assert.ok((frame.match(/sanitizeHostFilter\(hostFilter,/g) ?? []).length >= 3)
  assert.equal(frame.includes('botMatchesHostQuickFilter'), false)
  assert.equal(/quickFilter === 'local'|quickFilter === 'ssh'/.test(frame), false)

  // Controle segmentado ao lado da ordenação, com divisor e opções dinâmicas.
  const sectionBlock = frame.slice(frame.indexOf('function botsSection'), frame.indexOf('function currentViewKey'))
  assert.ok(sectionBlock.includes('const hostFilterControl = hostFilterGroupHtml(hostOptions, str)'))
  assert.ok(sectionBlock.includes('<span class="bots-toolbar-divider" aria-hidden="true"></span>'))
  assert.ok(sectionBlock.indexOf('${orderModeControl}') < sectionBlock.indexOf('${hostFilterControl}'))
  const controlBlock = frame.slice(frame.indexOf('function botHostFilterOptionIcon'), frame.indexOf('function botsFilterContext'))
  assert.ok(controlBlock.includes('data-host-filter="${esc(option.value)}"'))
  assert.ok(controlBlock.includes('data-host-filter-group="1"'))
  assert.ok(controlBlock.includes('aria-pressed="${active ? \'true\' : \'false\'}"'))
  assert.ok(controlBlock.includes('title="${esc(title)}" aria-label="${esc(title)}"'))
  assert.ok(controlBlock.includes('bots-host-btn-label'))
  assert.ok(controlBlock.includes('bots-host-btn-count'))
  assert.ok(controlBlock.includes("option.hostKind === 'local' ? '🖥' : '🌐'"))
  assert.ok(controlBlock.includes('str.hostFilterGroupLabel'))
  assert.ok(controlBlock.includes('str.hostFilterAllTitle'))
  assert.ok(controlBlock.includes('str.hostFilterEnvTitle(option.label)'))
  assert.ok(controlBlock.includes('str.hostFilterSshTitle'))

  // Composição AND: demais filtros antes do hostFilter; contadores refletem o recorte atual.
  const contextBlock = frame.slice(frame.indexOf('function botsFilterContext'), frame.indexOf('function botsSection'))
  assert.ok(contextBlock.includes('filterBotsByState(botsInScope(orderedBots), snap.items, botStateFilter)'))
  assert.ok(contextBlock.includes('visible: filterBotsByHost(scopedBots, hostFilter)'))
  assert.ok(contextBlock.includes('hostOptions: buildHostFilterOptions(orderedBots, scopedBots)'))
  assert.ok(contextBlock.includes('return botsFilterContext(snap).visible'))
  assert.ok(frame.includes('updateHostFilterDom(snap)'))
  assert.ok(frame.includes('patchSlotHtml(\n    group,\n    hostFilterButtonsHtml(hostOptions, panelStrings(snap))'))
  assert.ok(frame.includes('hostFilter,'))

  // Badge de host remoto usa nome universal/fallback e Local permanece oculto.
  const badgeBlock = frame.slice(frame.indexOf('function botHostBadgeHtml'), frame.indexOf('function isHostChipActive'))
  assert.ok(badgeBlock.includes('const host = resolveBotHostEnvironment(bot)'))
  assert.ok(badgeBlock.includes("if (host.hostKind !== 'ssh') return ''"))
  assert.ok(badgeBlock.includes('title="${esc(host.fullLabel)}"'))
  assert.ok(badgeBlock.includes('<span class="host-meta-name">${esc(host.label)}</span>'))
  assert.ok(badgeBlock.includes('class="bot-meta-text host-meta ssh"'))
  const compactBlock = frame.slice(frame.indexOf('function botCompactCard'), frame.indexOf('function botCard('))
  assert.ok(compactBlock.includes('const hostBadge = botHostBadgeHtml(bot)'))
  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('interface LegendState'))
  assert.ok(cardBlock.includes('const hostBadge = botHostBadgeHtml(bot)'))

  // Chips superiores sincronizam hostFilter sem disputar quickFilter; limpar filtros reseta.
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  assert.ok(topBlock.includes('const globalHostOptions = buildHostFilterOptions(orderedBots, orderedBots)'))
  assert.ok(topBlock.includes('data-host-chip="${key}"'))
  assert.ok(topBlock.includes('isHostChipActive(key)'))
  assert.ok(frame.includes('function topSshHostFilterTarget'))
  assert.ok(frame.includes('hostOptions.environmentCount === 1 && !hostOptions.hasFallbackSsh'))
  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"), frame.indexOf('function emptyMemorySide'))
  assert.ok(clickBlock.includes('[data-host-filter],[data-host-chip]'))
  assert.ok(clickBlock.includes('topSshHostFilterTarget(snapshot)'))
  assert.ok(clickBlock.includes('hostFilter = active ? HOST_FILTER_ALL : key'))
  assert.ok(clickBlock.includes('normalizeHostFilterValue(target.dataset.hostFilter)'))
  assert.ok(clickBlock.includes('hostFilter = HOST_FILTER_ALL'))
  assert.ok(sectionBlock.includes('hostFilter !== HOST_FILTER_ALL'))
  assert.ok(sectionBlock.includes('hasActiveFilters'))

  // CSS responsivo e limpo na linguagem de .bot-order-mode.
  assert.ok(css.includes('.bots-toolbar-divider'))
  assert.ok(css.includes('.bots-host-filter'))
  assert.ok(css.includes('.bots-host-btn'))
  assert.ok(css.includes('.bots-host-btn-label'))
  assert.ok(css.includes('.host-meta-name'))
  assert.ok(css.includes('.pa-sec-actions .bots-host-filter'))
  assert.ok(css.includes('.pa-sec-actions .bots-host-btn'))
  const hostLabelRule = /\.bots-host-btn-label\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(hostLabelRule.includes('min-width: 0;'))
  assert.ok(hostLabelRule.includes('overflow: hidden;'))
  assert.ok(hostLabelRule.includes('text-overflow: ellipsis;'))
  assert.ok(hostLabelRule.includes('white-space: nowrap;'))
  const hostMetaRule = /\.host-meta-name\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(hostMetaRule.includes('max-width:'))
  assert.ok(hostMetaRule.includes('text-overflow: ellipsis;'))
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*600px\)\s*\{[\s\S]*?\.bots-toolbar-divider\s*\{\s*display:\s*none;\s*\}/s)
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*440px\)\s*\{[\s\S]*?\.pa-sec-actions\s+\.bots-host-btn\s*\{[^}]*padding:\s*2px 6px;[^}]*font-size:\s*10px;[^}]*max-width:\s*132px;/s)

  // Invariantes: sem Exportar MD, sem alerta de modelo e ícones preservados.
  assert.equal(frame.includes('Exportar MD'), false)
  assert.equal(frame.includes('model-nonstandard'), false)
  assert.equal(frame.includes('model-unspecified'), false)
  assert.equal(css.includes('model-nonstandard'), false)
  assert.ok(frame.includes('engineIconTag'))
  assert.ok(agentIconFor('opencode') === 'assets/agent-icons/opencode.png')
  assert.ok(agentIconFor('antigravity') === 'assets/agent-icons/antigravity.png')
})
