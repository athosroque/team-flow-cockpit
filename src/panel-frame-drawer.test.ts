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
import { readPanelCss } from './panel-css-helper'

const frame = readPanelSource()
const css = readPanelCss()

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
  assert.ok(footerBlock.includes('⎘ ${esc(strings.drawerCopySummary)}'))
  assert.equal(footerBlock.includes('Copiar worker-show'), false)
  const renderStart = frame.indexOf('function renderDrawer')
  const renderEnd = frame.indexOf('function closeDrawer')
  const renderBlock = frame.slice(renderStart, renderEnd)
  assert.ok(renderBlock.includes('${drawerExecutions(item, bot, freshInsights)}'))
  assert.ok(renderBlock.includes('${drawerFooter(item, str)}'))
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

test('Item 180: helpers de Pedido/Retorno por agent mail foram removidos do card', () => {
  assert.equal(frame.includes('parseAgentMail'), false)
  assert.equal(frame.includes('findAgentMailSenderBot'), false)
  assert.equal(frame.includes('resolveAgentMailSenderSession'), false)
  assert.equal(frame.includes('resolveAgentMailSenderWorker'), false)
  assert.equal(frame.includes('agentMailSenderName'), false)
  assert.equal(frame.includes('agentMailAvatarHtml'), false)
  assert.equal(frame.includes('isDuplicatePedidoSubject'), false)
  assert.equal(frame.includes('stripRepeatedReturnPrefix'), false)
  assert.ok(frame.includes('chatParentBarHtml('))
  assert.ok(frame.includes('bot-chat-parent'))
  assert.ok(frame.includes('bot-chat-parent-tasks'))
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
  assert.ok(block.includes("expanded ? '▾ Recolher descrição' : '▸ Ver descrição completa'"))
  assert.ok(block.includes('class="drawer-collapse-toggle desc-toggle"'))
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
  assert.ok(drawerBlock.includes('const checksUrl = prChecksUrlFor(prInfo.url)'))
  assert.ok(drawerBlock.includes('const checksLink = checksUrl'))
  assert.ok(drawerBlock.includes('data-open-external="${esc(checksUrl)}"'))
  assert.ok(drawerBlock.includes('str.openChecks'))
  assert.ok(drawerBlock.includes("${checksNote}${checksLink}"))
  assert.ok(drawerBlock.includes('const prCiState = classifyItemPrCi(prSourceItem, prCiContext)'))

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
