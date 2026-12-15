import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { hostDisplayOfBot } from './data/view-helpers'
import type { BotNode, WorkerExecution } from './types'

const frame = readFileSync(resolve(import.meta.dirname, 'panel-frame.ts'), 'utf8')
const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')

test('barra unificada no topo em 2 linhas com grupos Estado e Motor e sem barra duplicada em BOTS DO TIME', () => {
  assert.ok(frame.includes('tac-row-1'))
  assert.ok(frame.includes('tac-row-2'))
  assert.ok(frame.includes('data-clear-state="1"'))
  assert.ok(frame.includes('Bloqueados ('))
  assert.ok(frame.includes('>Todos ('))
  assert.ok(frame.includes('✦ Antigravity'))
  assert.ok(frame.includes('⚡ OpenCode Go'))
  // seção BOTS DO TIME não deve renderizar filtros de estado (filtro fica no topo)
  const botsSection = frame.slice(frame.indexOf('function botsSection'))
  assert.equal(botsSection.includes('data-bot-filter="working"'), false)
  assert.equal(botsSection.includes('Aguardando revisão ('), false)
  assert.equal(botsSection.includes('Não ociosos ('), false)
  assert.ok(botsSection.includes('↺ Ordem padrão'))
  assert.ok(css.includes('.tac-sep'))
  assert.ok(css.includes('.tac-group-label'))
})

test('hover do subtítulo do bot usa fullRoleLabel no title e não herda title do bot-head', () => {
  assert.ok(frame.includes('bot.fullRoleLabel ?? bot.roleLabel'))
  assert.ok(frame.includes('function botSubtitleTitle'))
  assert.ok(frame.includes('class="bot-role"'))
  // bot-head não deve mais carregar o title de filtro
  assert.equal(/class="bot-head"[^>]*title=/.test(frame), false)
  assert.ok(frame.includes('Clique para filtrar por este bot'))
})

test('handler data-clear-state limpa estado, busca, motor e seleção', () => {
  const clearBlock = frame.slice(frame.indexOf("if (target.hasAttribute('data-clear-state'))"), frame.indexOf("if (target.dataset.filter)"))
  assert.ok(clearBlock.includes("botStateFilter = 'all'"))
  assert.ok(clearBlock.includes("quickFilter = 'all'"))
  assert.ok(clearBlock.includes("engineFilter = 'all'"))
  assert.ok(clearBlock.includes('selectedBotId = null'))
  assert.ok(clearBlock.includes('render()'))
})

test('painel não usa toLocale + String e mostra símbolos reais', () => {
  const panel = readFileSync(resolve(import.meta.dirname, 'panel.tsx'), 'utf8')
  const helpers = readFileSync(resolve(import.meta.dirname, 'data/view-helpers.ts'), 'utf8')
  assert.equal(frame.includes('toLocale' + 'String'), false)
  assert.equal(panel.includes('toLocale' + 'String'), false)
  assert.ok(frame.includes('✦ Antigravity'))
  assert.ok(frame.includes('⚡ OpenCode Go'))
  assert.ok(frame.includes('↺ Ordem padrão'))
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

test('topBar calcula contadores e Bloqueados a partir de botsInScope(applyBotOrder(...))', () => {
  const topBarStart = frame.indexOf('function topBar')
  const topBarEnd = frame.indexOf('function botFilterBanner')
  const topBarBlock = frame.slice(topBarStart, topBarEnd)
  assert.ok(topBarBlock.includes('const scopedBots = botsInScope(applyBotOrder(snap.bots, customBotOrder))'))
  assert.ok(topBarBlock.includes('const total = scopedBots.length'))
  assert.ok(topBarBlock.includes('countBotStateFilters(scopedBots, snap.items)'))
  assert.ok(topBarBlock.includes('const blockedCount = scopedBots.filter('))
})

test('sub-card do worker mostra Item clicável com data-open-item e linha Tarefa', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('data-open-item="${worker.itemNumber}"'))
  assert.ok(threadBlock.includes('#${worker.itemNumber}'))
  assert.ok(threadBlock.includes('worker.itemTitle'))
  assert.ok(threadBlock.includes("worker.title && !isSession"))
  assert.ok(threadBlock.includes('<span class="k">Tarefa</span>'))
  assert.ok(threadBlock.includes('workerModelHtml(worker)'))
  assert.equal(threadBlock.includes('<span class="k">Modelo</span>'), false)
  const clickStart = frame.indexOf("root.addEventListener('click'")
  const clickBlock = frame.slice(clickStart)
  assert.ok(clickBlock.includes('[data-open-item]'))
  assert.ok(clickBlock.includes('target.dataset.openItem'))
})

test('botão Item no sub-card do worker expõe title completo com número e título para hover quando truncado', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('data-open-item="${worker.itemNumber}"'))
  assert.ok(threadBlock.includes('title="${esc(`#${worker.itemNumber}${worker.itemTitle ? ` · ${worker.itemTitle}` : \'\'}`)}"'))
})

test('CSS do sub-card de worker contém contenção e truncamento para evitar estouro horizontal', () => {
  assert.match(css, /\.thread\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s)
  assert.match(css, /\.thread-body\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;/s)
  assert.match(css, /\.thread-line\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s)
  assert.match(css, /\.worker-actions[^{]*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s)
  assert.match(
    css,
    /\.thread-body\s+\.mini-btn\s*\{[^}]*max-width:\s*100%;[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;[^}]*flex:\s*0 1 auto;/
  )
  assert.match(css, /\.thread-line\s*>\s*:not\(\.k\)\s*\{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;[^}]*word-break:\s*break-word;/s)
})

test('sub-card do worker exibe Progresso apenas quando distinto do título da Tarefa', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('progressShort !== taskShort'))
  assert.ok(threadBlock.includes('progressFull !== taskFull'))
  assert.ok(threadBlock.includes('worker.fullProgressHint ?? worker.progressHint'))
})

test('Workspace remove refs/heads/ visualmente preservando data-workspace-branch e title completos', () => {
  assert.ok(frame.includes("replace(/^refs\\/heads\\//, '')"))
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('data-workspace-branch="${esc(worker.worktreeBranch ?? \'\')}"'))
  assert.ok(threadBlock.includes('>Abrir ↗</button>'))
  assert.ok(threadBlock.includes('<span class="k">Workspace:</span>'))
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
  assert.ok(threadBlock.includes('<div class="thread ${threadStatusClass(worker)}'))
  assert.ok(threadBlock.includes('class="worker-icon"') && threadBlock.includes('title="${esc(worker.modelLabel)}"'))
  for (const cls of ['st-work', 'st-wait', 'st-done', 'st-error', 'st-idle']) {
    assert.ok(css.includes(`.thread.${cls}::before`), `CSS deve estilizar .thread.${cls}::before`)
  }
  assert.ok(css.includes('.thread.session.st-work::before'))
  assert.ok(css.includes('.thread.permission::before'))
})

test('elementos truncados da Esteira, cards de bot e Drawer expõem title completo', () => {
  assert.ok(frame.includes('<span class="pipe-title" title="${esc(item.title)}">'))
  assert.ok(frame.includes('<span class="pipe-owner-name" title="${esc(item.ownerBotName)}">'))
  assert.ok(frame.includes('<span class="pipe-empty-link" title="${esc(stageLongLabel(item.currentStage))}">'))
  assert.ok(frame.includes('class="bot-name" data-select-bot="${esc(bot.id)}" title="Clique para filtrar por este bot: ${esc(bot.name)}"'))
  assert.ok(frame.includes('class="bot-role" title="${esc(botSubtitleTitle(bot))}"'))
  assert.ok(frame.includes('class="bot-chips"'))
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

test('painel components não mantém card "Ação" após abertura com sucesso', () => {
  const panel = readFileSync(resolve(import.meta.dirname, 'panel.tsx'), 'utf8')
  assert.equal(panel.includes('Abrindo workspace no Orca'), false)
  assert.equal(panel.includes('Abrindo ${bot.name} no Orca'), false)
  assert.ok(panel.includes("set(actionFeedback, result.ok ? null : openFailureFeedback('workspace', result))"))
  assert.ok(panel.includes("set(actionFeedback, result.ok ? null : openFailureFeedback('bot', result))"))
  assert.ok(panel.includes("set(actionFeedback, openErrorFeedback('workspace', cause))"))
  assert.ok(panel.includes("set(actionFeedback, openErrorFeedback('bot', cause))"))
  assert.ok(panel.includes("const openingAction = atom<string | null>('tf-opening-action', null)"))
  assert.ok(panel.includes("disabled={opening === openWorkspaceKey(workspaceTarget.workspaceId)}"))
  assert.ok(panel.includes("disabled={opening === openBotKey(bot.id, liveSession?.chatId ?? null)}"))
  assert.ok(panel.includes("'Abrindo…'"))
})

test('hostDisplayOfBot preserva SSH no bot quando bot.hostKind é ssh mesmo com activeWorkers[0] Local', () => {
  const localWorker: WorkerExecution = {
    dispatchId: 'ctx_nb',
    taskId: 'task-nb',
    parentBotId: 'bot-orca-dev',
    parentBotName: 'Orca-Dev',
    parentBotAvatar: { kind: 'fallback', src: null },
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceLabel: 'feat/notebook',
    state: 'working',
    startedAtMs: 1_700_000_000_000
  }
  const sshBot: BotNode = {
    id: 'bot-orca-dev',
    folder: 'orca-dev',
    name: 'Orca-Dev',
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
    hostId: 'runtime:xeon-1',
    hostKind: 'ssh',
    hostDetail: 'homelab-backend-tailscale'
  }
  assert.deepEqual(hostDisplayOfBot(sshBot), {
    host: 'SSH',
    hostKind: 'ssh',
    hostDetail: 'homelab-backend-tailscale'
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
  assert.ok(frame.includes('bot.hostId ?? session?.hostId'))
  const panel = readFileSync(resolve(import.meta.dirname, 'panel.tsx'), 'utf8')
  const botHostFn = panel.slice(panel.indexOf('function botHostKind'), panel.indexOf('function workerAttention'))
  assert.ok(botHostFn.indexOf('if (bot.hostKind)') < botHostFn.indexOf('bot.activeWorkers'))
  assert.ok(panel.includes('hostKindOf(worker.hostKind, worker.hostId ?? worker.host)'))
  assert.ok(panel.includes('hostId: bot.hostId ?? session?.hostId ?? null'))
})

test('identityKey propaga para botões data-open-workspace e para action:open-workspace', () => {
  assert.ok(frame.includes('data-workspace-identity="${esc(worker.worktreeIdentityKey)}"'))
  assert.ok(frame.includes('data-workspace-identity="${esc(node.worktreeIdentityKey)}"'))
  assert.ok(frame.includes('data-workspace-identity="${esc(workspaceTarget.identityKey)}"'))
  assert.ok(frame.includes('identityKey: target.dataset.workspaceIdentity || null'))
  const panel = readFileSync(resolve(import.meta.dirname, 'panel.tsx'), 'utf8')
  assert.ok(panel.includes('identityKey: target.identityKey ?? null'))
  assert.ok(panel.includes('worker.worktreeIdentityKey'))
  assert.ok(panel.includes('item.linkedWorkspaceIdentityKey'))
})

test('staleHint reserva 3 min para PTY e ignora worker estruturado sem PTY', () => {
  const staleStart = frame.indexOf('function staleHint')
  const staleEnd = frame.indexOf('function childrenHtml')
  const staleBlock = frame.slice(staleStart, staleEnd)
  assert.ok(staleBlock.includes('worker.structuredHostOwned === true'))
  assert.ok(staleBlock.includes('isStaleOutput(worker, now)'))
  assert.ok(frame.includes('isStaleOutput'))
})

test('modelo real aparece visível no subtítulo mono da thread e no card do bot com destaque de modelo fora do padrão', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('${workerModelHtml(worker)}'))
  const displayStart = frame.indexOf('function workerModelDisplay')
  const displayEnd = frame.indexOf('function workerModelHtml')
  const displayBlock = frame.slice(displayStart, displayEnd)
  assert.ok(displayBlock.includes('antigravity · padrão'))
  assert.ok(displayBlock.includes('⚠ OpenCode · sem --model'))
  assert.ok(displayBlock.includes("status === 'nonstandard'"))
  assert.ok(displayBlock.includes('is-warn'))
  assert.ok(frame.includes('function compactModelLabel'))
  assert.ok(frame.includes('function modelPill('))
  assert.ok(frame.includes('model-nonstandard'))
  assert.ok(frame.includes('model-unspecified'))
  const shortPillStart = frame.indexOf('function engineShortPill')
  const shortPillEnd = frame.indexOf('function statusPill')
  const shortPillBlock = frame.slice(shortPillStart, shortPillEnd)
  assert.ok(shortPillBlock.includes('esc(engineLabel(bot.agent))'))
  assert.equal(shortPillBlock.includes('modelo não especificado'), false)
  assert.ok(css.includes('.pill.model-nonstandard'))
  assert.ok(css.includes('.pill.model-unspecified'))
  const reader = readFileSync(resolve(import.meta.dirname, 'data/bot-fs-reader.ts'), 'utf8')
  assert.equal(reader.includes('DeepSeek V4.1 Flash'), false)
  const panel = readFileSync(resolve(import.meta.dirname, 'panel.tsx'), 'utf8')
  assert.equal(panel.includes('OpenCode · DeepSeek'), false)
  assert.ok(panel.includes('bot.modelLabel'))
  assert.ok(panel.includes('worker.modelStatus'))
  assert.ok(panel.includes('bot.modelStatus'))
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
  assert.ok(frame.includes('class="bot-card bot-state-${cardTone}'))
  assert.ok(frame.includes('function botCardTone'))
  assert.ok(frame.includes("worker.modelStatus === 'nonstandard'"))
  assert.ok(frame.includes("worker.agent === 'opencode' && worker.modelStatus === 'unspecified'"))
})

test('Proposta 3: cabeçalho do bot compacto em 2 linhas com Home e grip no topo e chips curtos', () => {
  const cardStart = frame.indexOf('function botCard')
  const cardEnd = frame.indexOf('interface LegendState')
  const cardBlock = frame.slice(cardStart, cardEnd)
  assert.ok(cardBlock.includes('<div class="bot-head">'))
  assert.ok(cardBlock.includes('<div class="bot-head-text">'))
  assert.ok(cardBlock.includes('${openButton}'))
  assert.ok(cardBlock.includes('class="bot-drag-handle"'))
  assert.ok(cardBlock.indexOf('${openButton}') < cardBlock.indexOf('class="bot-drag-handle"'))
  assert.ok(cardBlock.includes('<div class="bot-chips">'))
  assert.ok(cardBlock.indexOf('engineShortPill(bot)') < cardBlock.indexOf('hostPill('))
  assert.ok(cardBlock.includes('${linked}'))
  assert.ok(cardBlock.includes('filtro ativo'))
  assert.equal(cardBlock.includes('● Sessão'), false)
  assert.equal(cardBlock.includes('bot-summary-pill'), false)
  assert.ok(frame.includes('function botSubtitle'))
  assert.ok(frame.includes('return counts ? `${bot.roleLabel} · ${counts}` : bot.roleLabel'))
  assert.ok(css.includes('.bot-chips'))
  assert.ok(css.includes('.bot-home { margin-left: auto;'))
})

test('Proposta 3: thread com modelo mono abaixo do título, badge estado+tempo e host só quando difere', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('<div class="thread-head-main">'))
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
  assert.ok(css.includes('.thread-model.is-warn'))
  assert.ok(css.includes('font-family: var(--tf-mono)'))
})

test('Proposta 3: rodapé unificado com Workspace à esquerda, Abrir ↗ à direita e chip Ferramenta intacto', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botCountSummary')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('<div class="thread-foot">'))
  assert.ok(threadBlock.includes('<span class="k">Workspace:</span>'))
  assert.ok(threadBlock.includes('>Abrir ↗</button>'))
  for (const attr of ['data-open-workspace', 'data-workspace-identity', 'data-workspace-branch', 'data-workspace-host']) {
    assert.ok(threadBlock.includes(attr))
  }
  assert.ok(threadBlock.includes('<div class="thread-line"><span class="k">Ferramenta</span>${toolPillHtml(worker.toolName, worker.toolInput, worker.fullToolText)}</div>'))
  assert.ok(css.includes('.thread-foot .mini-btn'))
  assert.ok(css.includes('justify-content: space-between'))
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
  const panel = readFileSync(resolve(import.meta.dirname, 'panel.tsx'), 'utf8')
  assert.ok(panel.includes('Math.max(Date.now(), snap.generatedAtMs)'))
  assert.ok(panel.includes('setInterval('))
  assert.ok(panel.includes('clearInterval('))
  assert.ok(panel.includes('document.hidden'))
  assert.ok(panel.includes("removeEventListener('visibilitychange'"))
  assert.ok(panel.includes('formatBrasiliaDateTime(snap.generatedAtMs)'))
})
