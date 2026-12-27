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
  const helpers = readModuleSource('data/view-helpers')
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
  const helpers = readModuleSource('data/view-helpers')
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
  const helpers = readModuleSource('data/view-helpers')
  assert.ok(helpers.includes('thresholdMs = 180_000'))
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

test('Topo slim em 2 faixas: fila, Estado e Motor preservados com gavetas Filtros e Esteira no header', () => {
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
  assert.ok(topBlock.includes('data-toggle-filters="1"'))
  assert.ok(topBlock.includes('data-toggle-esteira="1"'))
  assert.ok(topBlock.includes('str.filtersDrawerLabel'))
  assert.ok(topBlock.includes('str.esteiraDrawerLabel'))
  assert.ok(topBlock.includes('data-header-needs-slot'))
  assert.ok(topBlock.includes('${filtersOpen ? `<div class="tac-row tac-row-2 open pa-filterbar"'))
  assert.equal(frame.includes('let filtersExpanded'), false)
  assert.equal(frame.includes('filtersExpanded ='), false)
  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"))
  assert.ok(clickBlock.includes('[data-toggle-filters]'))
  assert.ok(clickBlock.includes('[data-toggle-esteira]'))
  assert.ok(clickBlock.includes('filtersDrawerOpen = !filtersDrawerOpen'))
  assert.ok(clickBlock.includes('nextEsteiraVisibilityOnToggle(activeCount, esteiraVisibility)'))
  assert.match(css, /\.pa-top-wrap \.pa-filterbar\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*row;[^}]*flex-wrap:\s*wrap;/s)
  assert.match(css, /\.pa-filterbar \.pa-seg\s*\{[^}]*background:\s*transparent;/s)
  assert.match(css, /\.pa-segs-queue \.pa-seg\.has-count\.needs\s*\{/)
  assert.match(css, /\.pa-segs-queue \.pa-seg\.is-zero\s*\{/)
})

test('Topo slim: botão ↻ removido da topbar, sem 🏠 Bots e responsividade por container query 600px', () => {
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  assert.equal(topBlock.includes('data-home-bots'), false)
  assert.equal(topBlock.includes('🏠 Bots'), false)
  assert.equal(topBlock.includes('homeFallbackBot'), false)
  assert.equal(topBlock.includes('data-refresh="1"'), false)
  assert.equal(topBlock.includes('title="Atualizar agora"'), false)
  assert.equal(topBlock.includes('>↻</button>'), false)
  assert.equal(topBlock.includes('pa-refresh'), false)
  assert.ok(topBlock.includes('class="pa-hud tac-actions"'))
  assert.ok(topBlock.includes('class="pa-hud-group tac-chip-group tac-chip-group-host"'))
  assert.ok(topBlock.indexOf('pa-hud-group') < topBlock.indexOf('${sysChip(snap)}'))
  assert.ok(topBlock.indexOf('${sysChip(snap)}') < topBlock.indexOf('${alertsSnoozeControlHtml(snap, str)}'))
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
