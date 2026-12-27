import { isRunningExecution } from '../../data/bot-card-activity'
import {
  chatParentActivityAtMs,
  chatParentContextLabel,
  chatParentMetaForWorker,
  chatParentTimeLabel
} from '../../data/chat-parent'
import { resolveChatOrigin, type ChatOriginSource } from '../../data/chat-origin'
import { getPanelStrings } from '../../data/i18n'
import { friendlyWorkerLabel, friendlyWorkerTag, resolveLinkedItemForWorker, reviewStatusForItem, technicalIdCopyTitle } from '../../data/subcard-view'
import { renderTerminalPeekHtml, shouldOfferTerminalPeek } from '../../data/terminal-peek-view'
import { formatDurationCoarse, itemEffectiveTime } from '../../data/usage-format'
import { botContextHealth } from '../../data/usage-rounds'
import { engineLabel, formatBrasiliaDateTime, formatBrasiliaHourMinute, isWorkerFinishedByReturn, isRedundantWorkspaceBranch, looksLikeWorkspaceSlugTitle, resolveThresholds, stripRedundantItemTitlePrefix, taskStatusLabel, workerAttentionKind, workerReadableTitle, workerTerminalOutcome } from '../../data/view-helpers'
import { type BotNode, type WorkerExecution } from '../../types'
import { chatParentBarHtml, chatParentOriginKind, chatParentOriginOpenAttrs } from '../chat-parent'
import { activePanelLocale, assetUrl, chatOriginAvatarHtml, cleanBranchRef, currentWorkerOrdinalIndex, esc, hostPill, itemOpenKey, workerAttentionSummary, workerHostKind } from '../shared'
import { panelState } from '../state'
import { elapsedCompact } from '../time-format'
import { childrenHtml, copyableWorkerDispatchId, isHomeSession, isThreadExpanded, resolveWorkerNoteBlocks, sessionChatIdOf, staleHint, threadStatusClass, threadStatusLabel, threadStatusTitle, toolPillHtml, workerChatOpenTarget, workerContextCap, workerHostDiffers, workerIsolatedSeries, workerMetricsToggleHtml, workerMissCompactHtml, workerModelHtml, workerTaskChecklistSlotHtml, workerTaskToggleHtml, workerTelemetryHtml, workerToolLogPanelHtml, workerToolLogToggleHtml, workerTotalDurationText, workerWorkspaceDataAttrs, workerWorkspaceTarget } from './worker-line'

export interface WorkerChatParentCollapse {
  collapsible?: boolean
  collapsed?: boolean
  collapseKey?: string
  activeWorkerCount?: number
  totalWorkerCount?: number
}

export function workerThread(
  worker: WorkerExecution,
  now: number,
  parentBot: BotNode,
  linkedToDisplayedChat = false,
  alignSessionTasks = false,
  chatChildrenHtml = '',
  chatParentCollapse?: WorkerChatParentCollapse
): string {
  const relatedWorkers = parentBot.activeWorkers ?? []
  const terminal = workerTerminalOutcome(worker)
  if (terminal) {
    worker = {
      ...worker,
      state: terminal === 'stopped' ? 'waiting' : terminal,
      rawState: terminal
    }
  } else if (isWorkerFinishedByReturn(worker, relatedWorkers)) {
    worker = { ...worker, state: 'succeeded', rawState: 'succeeded' }
  }
  const normalizedTerminal = workerTerminalOutcome(worker)
  const concludedWorker = normalizedTerminal === 'succeeded' || worker.state === 'succeeded'
  const activeLocale = activePanelLocale(panelState.snapshot)
  const str = getPanelStrings(activeLocale)
  const thresholds = resolveThresholds(panelState.snapshot?.thresholds)
  const staleThresholdMs = thresholds.staleOutputSeconds * 1000
  const workspaceTarget = workerWorkspaceTarget(worker)
  const workspaceAttrs = workspaceTarget
    ? workerWorkspaceDataAttrs(worker, workspaceTarget)
    : ''
  const workspaceOpenTitle = 'Abrir workspace do worker'
  const iconTitle = worker.modelLabel || engineLabel(worker.agent)
  const icon = worker.agentIconSrc
    ? `<img class="worker-icon" src="${esc(assetUrl(worker.agentIconSrc))}" alt="${esc(worker.modelLabel)}" title="${esc(iconTitle)}" loading="lazy" draggable="false" />`
    : `<span class="worker-icon worker-icon-fallback" title="${esc(iconTitle)}" aria-hidden="true">⚙</span>`
  const isSession = worker.kind === 'session'
  const isOwnHomeThread = isOwnHomeSession(worker, parentBot)
  const attentionKind = workerAttentionKind(worker)
  const activeChatSession =
    isSession && !isOwnHomeThread && isRunningExecution(worker) && attentionKind === 'ok'
  const activeWorkerThread =
    !isSession && isRunningExecution(worker) && attentionKind === 'ok'
  const activeThread = activeChatSession || activeWorkerThread
  const originBots = panelState.snapshot?.bots ?? []
  const sessionTitleRaw = worker.title ?? worker.fullTitle ?? 'Sessão viva'
  const sessionFullTitleRaw = worker.fullTitle ?? worker.title ?? 'Sessão viva'
  const chatOrigin = isSession
    ? resolveChatOrigin(
        { ...(worker as unknown as ChatOriginSource), title: sessionTitleRaw },
        originBots,
        activeLocale
      )
    : undefined
  const chatOriginFull =
    isSession && sessionFullTitleRaw !== sessionTitleRaw
      ? resolveChatOrigin(
          { ...(worker as unknown as ChatOriginSource), title: sessionFullTitleRaw },
          originBots,
          activeLocale
        )
      : chatOrigin
  const sessionSubject = chatOrigin?.subject ?? sessionTitleRaw
  const sessionSubjectFull = chatOriginFull?.subject ?? sessionFullTitleRaw
  const sessionKind = isSession ? chatParentOriginKind(chatOrigin, sessionTitleRaw) : undefined
  const rawBranch = (worker.worktreeBranch ?? '').trim()
  const branch = cleanBranchRef(rawBranch)
  const wsLabelDisplay = cleanBranchRef(worker.workspaceLabel)
  const linkedItem = resolveLinkedItemForWorker(worker, panelState.snapshot)
  const linkedItemKey = linkedItem ? itemOpenKey(linkedItem, panelState.snapshot) : ''
  const hasExplicitItemNumber = Boolean(linkedItem) || (typeof worker.itemNumber === 'number' && worker.itemNumber > 0)
  const workerFallbackTitle = workerReadableTitle(worker)
  const workerTitleItemNumber =
    linkedItem?.number ?? (typeof worker.itemNumber === 'number' ? worker.itemNumber : undefined)
  const workerTitle = hasExplicitItemNumber
    ? stripRedundantItemTitlePrefix(workerFallbackTitle, workerTitleItemNumber)
    : workerFallbackTitle
  const workerTitleFullCandidate = [worker.fullTitle, worker.usage?.taskTitle, worker.title]
    .map((value) => (value ?? '').trim())
    .find(
      (candidate) =>
        Boolean(candidate) &&
        !looksLikeWorkspaceSlugTitle(candidate, worker.workspaceLabel, worker.worktreeBranch)
    )
  const workerTitleFullSource = workerTitleFullCandidate || workerTitle
  const workerTitleFullRaw = hasExplicitItemNumber
    ? stripRedundantItemTitlePrefix(workerTitleFullSource, workerTitleItemNumber)
    : workerTitleFullSource
  const title = isSession ? '' : esc(workerTitle)
  const titleText = isSession
    ? `<span class="thread-title-text">${esc(sessionSubject)}</span>`
    : `<span class="thread-title-text">${title}</span>`
  const titleFull = isSession
    ? sessionSubjectFull
    : workerTitleFullRaw === worker.dispatchId
      ? worker.dispatchId
      : `${workerTitleFullRaw} · ${worker.dispatchId}`
  const expanded = isThreadExpanded(worker)
  const ordinals = currentWorkerOrdinalIndex()
  const friendlyLabel = friendlyWorkerLabel(worker, ordinals, { linkedItem: Boolean(linkedItem) })
  const copyableDispatchId = isSession ? '' : copyableWorkerDispatchId(worker.dispatchId)
  const technicalCopyTitle = copyableDispatchId ? technicalIdCopyTitle(copyableDispatchId) : ''
  const chatOpenTarget = isSession ? workerChatOpenTarget(worker, parentBot) : undefined
  const startedAt = worker.stateStartedAtMs ?? worker.startedAtMs
  const elapsed = workerTerminalOutcome(worker) ? '' : elapsedCompact(startedAt, now)
  const totalDuration = workerTotalDurationText(worker)
  const activeStateLabel = activeChatSession
    ? str.botCardChatStatus('')
    : activeWorkerThread
      ? str.botCardWorkerStatus('')
      : ''
  const activeStateVerb = activeStateLabel.replace(/^●\s*/, '')
  const stateTitle = activeThread
    ? `${activeStateVerb}${elapsed ? ` · ${elapsed}` : ''}${totalDuration ? ` · ${totalDuration}` : ''}`
    : `${threadStatusTitle(worker)}${elapsed ? ` · ${elapsed}` : ''}${totalDuration ? ` · ${totalDuration}` : ''}`
  const stateStartTitle = startedAt ? `Início: ${formatBrasiliaDateTime(startedAt)}` : ''
  const hasTool = !normalizedTerminal && Boolean(worker.toolName || worker.toolInput)
  const headToolHtml =
    !isSession && hasTool
      ? `<span class="thread-head-tool">${toolPillHtml(worker.toolName, worker.toolInput, worker.fullToolText)}</span>`
      : ''
  const headToolLineHtml = headToolHtml
    ? `<div class="thread-tool-line">${headToolHtml}</div>`
    : ''
  const toolLogToggleHtml = isSession ? '' : workerToolLogToggleHtml(worker)
  const toolLogPanelHtml = isSession ? '' : workerToolLogPanelHtml(worker)
  const stateTimeHtml = elapsed
    ? `<span data-relative-at="${startedAt}" data-relative-kind="elapsed"${stateStartTitle ? ` title="${esc(stateStartTitle)}"` : ''}>${esc(elapsed)}</span>`
    : ''
  const stateBody = activeThread
    ? `${esc(activeStateLabel)}${stateTimeHtml ? ` · ${stateTimeHtml}` : ''}`
    : isSession
      ? `● ${esc(threadStatusLabel(worker))}${elapsed ? ` · <span data-relative-at="${startedAt}" data-relative-kind="elapsed"${stateStartTitle ? ` title="${esc(stateStartTitle)}"` : ''}>${esc(elapsed)}</span>` : ''}`
      : elapsed
        ? `● <span class="thread-state-verb">${esc(threadStatusLabel(worker))} · </span>${stateTimeHtml}`
        : `● ${esc(threadStatusLabel(worker))}`
  const messageFull = worker.fullLastMessage ?? worker.lastMessage ?? ''
  const noteBlocks = resolveWorkerNoteBlocks(worker)
  const messageLine = noteBlocks.message
    ? `<div class="thread-line" data-dom-key="thread-message:${esc(worker.dispatchId)}"><span class="k">Última mensagem</span><span title="${esc(noteBlocks.message.full)}">${esc(noteBlocks.message.text)}</span></div>`
    : ''
  const activelyExecuting =
    worker.state === 'working' && !worker.permissionBlocked && attentionKind === 'ok'
  const attentionSummary = workerAttentionSummary(worker)
  const alertTitle = attentionSummary || messageFull
  const attentionAlert =
    attentionKind === 'permission'
      ? `<div class="thread-alert" data-dom-key="thread-attention:${esc(worker.dispatchId)}" title="${esc(alertTitle || 'Esperando permissão no Terminal')}">🔐 Esperando permissão no Terminal${worker.interrupted ? ' · interrompido' : ''}</div>`
      : attentionKind === 'credit'
        ? `<div class="thread-alert" data-dom-key="thread-attention:${esc(worker.dispatchId)}" title="${esc(alertTitle || 'Sem crédito')}">💳 Sem crédito${attentionSummary ? ` · ${esc(attentionSummary)}` : ''}</div>`
        : attentionKind === 'error'
          ? `<div class="thread-alert" data-dom-key="thread-attention:${esc(worker.dispatchId)}" title="${esc(alertTitle || 'Erro')}">⚠ Erro${attentionSummary ? ` · ${esc(attentionSummary)}` : ''}</div>`
          : ''
  const worktreeLabel = isSession ? branch : (wsLabelDisplay || branch)
  const branchRedundant = isSession ? Boolean(branch) : isRedundantWorkspaceBranch(wsLabelDisplay, branch)
  const wsTitle = [
    !isSession && wsLabelDisplay ? `Worktree: ${wsLabelDisplay}` : '',
    rawBranch ? `Branch: ${rawBranch}` : ''
  ]
    .filter(Boolean)
    .join(' · ')
  const showHost = workerHostDiffers(worker, parentBot)
  const reviewStatus = linkedItem ? reviewStatusForItem(linkedItem, worker) : null
  const itemBadgeTitle = linkedItem
    ? `Item #${linkedItem.number} · ${taskStatusLabel(linkedItem.status)}${linkedItem.title ? ` · ${linkedItem.title}` : ''}`
    : ''
  const titleAvatar = isSession && chatOrigin ? chatOriginAvatarHtml(chatOrigin) : ''
  const titleInner = `${titleAvatar}${titleText}<span class="thread-open-arrow" aria-hidden="true">↗</span>`
  const chatOpenTitle = chatOpenTarget
    ? `${chatOrigin?.sentByLabel ? `${chatOrigin.sentByLabel} · ` : ''}Abrir chat de ${parentBot.name}: ${titleFull}`
    : ''
  const chatTitleStaticTitle = chatOrigin?.sentByLabel
    ? `${chatOrigin.sentByLabel} · ${worker.parentBotName} · ${titleFull}`
    : `${worker.parentBotName} · ${titleFull}`
  const titleHtml = isSession
    ? chatOpenTarget
      ? `<button type="button" class="thread-title thread-title-link thread-chat-title" ${chatOpenTarget.attrs} title="${esc(chatOpenTitle)}" aria-label="${esc(chatOpenTitle)}">${titleInner}</button>`
      : `<span class="thread-title thread-title-static" title="${esc(chatTitleStaticTitle)}">${titleAvatar}${titleText}</span>`
    : workspaceTarget
      ? `<button type="button" class="thread-title thread-title-link" ${workspaceAttrs} title="${esc(`${workspaceOpenTitle}: ${titleFull}`)}" aria-label="${esc(`${workspaceOpenTitle}: ${titleFull}`)}">${titleInner}</button>`
      : `<span class="thread-title" title="${esc(`${worker.parentBotName} · ${titleFull}`)}">${title}</span>`
  const itemButtonHtml = linkedItem
    ? `<button type="button" class="mini-btn thread-item-link" data-open-item="${esc(linkedItemKey)}" title="${esc(`${itemBadgeTitle} · Abrir drawer do item`)}" aria-label="${esc(`Abrir Item #${linkedItem.number} no drawer`)}">Item #${esc(linkedItem.number)}</button>`
    : ''
  const workerIdentityHtml = isSession
    ? `<span class="thread-worker-name" title="${esc(linkedItem ? 'Chat de handoff vinculado ao item' : 'Chat')}">💬 ${esc(friendlyLabel)}</span>`
    : activeWorkerThread
      ? `<span class="thread-worker-name bot-worker-sub-tag" title="${esc(friendlyLabel)}">${esc(friendlyWorkerTag(worker, ordinals, str.botCardWorkerTag))}</span>`
      : `<span class="thread-worker-name">⚙ ${esc(friendlyLabel)}</span>`
  const copyButtonHtml = copyableDispatchId
    ? `<button type="button" class="thread-copy-id" data-copy-dispatch-id="${esc(copyableDispatchId)}" title="${esc(technicalCopyTitle)}" aria-label="${esc(technicalCopyTitle)}">⧉</button>`
    : ''
  const worktreeInline = worktreeLabel
    ? `<span class="thread-legend-sep" aria-hidden="true">·</span><span class="thread-ws" title="${esc(wsTitle || worker.workspaceId || worktreeLabel)}">🌿 <span class="thread-ws-name">${esc(worktreeLabel || '—')}</span>${branch && !branchRedundant ? ` <code title="${esc(rawBranch)}">${esc(branch)}</code>` : ''}</span>`
    : ''
  const legendHtml = `<div class="thread-legend" data-dom-key="thread-legend:${esc(worker.dispatchId)}">${workerIdentityHtml}${copyButtonHtml}${worktreeInline}</div>`
  const hideConcludedAwaiting =
    concludedWorker && /^⏳\s*Aguardando(?:\s|$)/u.test(reviewStatus?.label ?? '')
  const reviewStatusHtml =
    reviewStatus && !activelyExecuting && !hideConcludedAwaiting
      ? `<span class="pill thread-review-status ${reviewStatus.tone}" title="${esc(reviewStatus.title)}">${esc(reviewStatus.label)}</span>`
      : ''
  const progressLine = noteBlocks.progress
    ? `<div class="thread-line" data-dom-key="thread-progress:${esc(worker.dispatchId)}"><span class="k">Progresso</span><span title="${esc(noteBlocks.progress.full)}">${esc(noteBlocks.progress.text)}</span></div>`
    : ''
  const childrenMarkup = childrenHtml(worker)
  const bodyContentHtml = `${attentionAlert}${messageLine}${progressLine}${childrenMarkup}`
  const body = !isSession && expanded && bodyContentHtml.trim()
    ? `<div class="thread-body" data-dom-key="thread-body:${esc(worker.dispatchId)}">
        ${attentionAlert}
        ${messageLine}
        ${progressLine}
        ${childrenMarkup}
      </div>`
    : ''
  const chartPanelHtml = workerTelemetryHtml(worker, friendlyLabel)
  const chartSlotHtml = `<div class="thread-chart-slot" data-thread-chart-slot="${esc(worker.dispatchId)}">${chartPanelHtml}</div>`
  const metricsToggleHtml = workerMetricsToggleHtml(worker)
  const missCompactHtml = isSession ? '' : workerMissCompactHtml(worker)
  const taskToggleHtml = workerTaskToggleHtml(worker)
  const row3ToolHtml = isSession ? '' : headToolLineHtml
  const row3Sep = row3ToolHtml ? '<span class="thread-row-sep" aria-hidden="true">·</span>' : ''
  const peekState = worker.workspaceId ? panelState.openTerminalPeeks.get(worker.workspaceId) : undefined
  const peekButton = shouldOfferTerminalPeek(worker, now, staleThresholdMs)
    ? `<div class="thread-peek-trigger"><button type="button" class="mini-btn thread-peek-btn" data-peek-terminal="${esc(worker.workspaceId)}" data-peek-host="${esc(worker.hostId ?? '')}" title="${esc(getPanelStrings(activeLocale).terminalPeekTitle)}">Terminal</button></div>`
    : ''
  const peekHtml = peekState
    ? `<div class="thread-peek-slot">${renderTerminalPeekHtml(peekState, activeLocale)}</div>`
    : ''
  const threadStateClass = threadStatusClass(worker, isOwnHomeThread)
  const linkedThreadClass = !isSession && linkedToDisplayedChat ? ' is-worker-linked' : ''
  const activeThreadClass = activeChatSession
    ? ' is-chat-active'
    : activeWorkerThread
      ? ' is-worker-active'
      : ''
  const threadClass = `${threadStateClass}${attentionKind !== 'ok' ? ' permission' : ''}${isSession ? ' session' : ''}${activeThreadClass}${linkedThreadClass}`
  const staleMarkup = staleHint(worker, now)
  const threadMetaHtml = `<div class="thread-row-meta thread-head-meta">
      ${showHost ? hostPill(worker.host, worker.hostDetail, workerHostKind(worker)) : ''}
      <span class="pill thread-state ${threadStateClass}" title="${esc(stateTitle)}">${stateBody}</span>
      ${staleMarkup}
    </div>`
  const threadRowsHtml = `<div class="thread-head">
      <div class="thread-row thread-row-1">
        ${icon}
        <div class="thread-title-row">
          ${itemButtonHtml}
          ${titleHtml}
        </div>
        ${threadMetaHtml}
      </div>
      <div class="thread-row thread-row-2">
        ${legendHtml}
        <div class="thread-row-meta thread-row-2-meta">
          ${reviewStatusHtml}
          ${missCompactHtml}
          ${metricsToggleHtml}
        </div>
      </div>
      <div class="thread-row thread-row-3">
        ${workerModelHtml(worker)}
        ${row3Sep}
        ${row3ToolHtml}
        <div class="thread-row-meta thread-row-3-meta">
          ${toolLogToggleHtml}
          ${taskToggleHtml}
        </div>
      </div>
    </div>`
  if (isSession) {
    const chatKey = sessionChatIdOf(worker, parentBot) || worker.dispatchId
    const kind = sessionKind ?? chatParentOriginKind(chatOrigin, sessionTitleRaw)
    const metaLabel = chatParentContextLabel(chatParentMetaForWorker(worker))
    const series = workerIsolatedSeries(worker)
    const health = series ? botContextHealth(series.lastContext, workerContextCap(worker)) : 'neutral'
    const chartExpanded = panelState.expandedThreadCharts.has(worker.dispatchId)
    const metaTitle = [
      `${kind === 'handoff' ? 'Handoff' : 'Chat'} · métricas isoladas desta execução`,
      metaLabel,
      chartExpanded ? 'Clique para recolher o gráfico e a telemetria' : 'Clique para expandir o gráfico e a telemetria'
    ]
      .filter(Boolean)
      .join(' · ')
    const metaToggle = metaLabel
      ? { dispatchId: worker.dispatchId, expanded: chartExpanded, tone: health, title: metaTitle }
      : undefined
    const atMs = chatParentActivityAtMs(worker, undefined)
    const timeText = chatParentTimeLabel({ atMs, nowMs: now, locale: activeLocale, activeNow: activeChatSession })
    const timeTitle = activeChatSession
      ? 'Chat em execução agora'
      : atMs
        ? `Última atividade real do chat: ${formatBrasiliaDateTime(atMs)}`
        : 'Sem atividade registrada para este chat'
    const originOpenAttrs =
      kind === 'handoff'
        ? chatParentOriginOpenAttrs({
            origin: chatOrigin,
            originSessionId: worker.originSessionId,
            bots: originBots,
            hostId: worker.hostId ?? parentBot.hostId
          })
        : undefined
    const handoffTime = kind === 'handoff' ? itemEffectiveTime(linkedItem, now) : undefined
    const handoffElapsedText = handoffTime ? formatDurationCoarse(handoffTime.elapsedMs) : null
    const handoffElapsedTitle = handoffTime
      ? str.chatParentElapsedTitle(formatBrasiliaHourMinute(handoffTime.startedAtMs))
      : null
    const barHtml = chatParentBarHtml({
      locale: activeLocale,
      source: 'session',
      kind,
      origin:
        chatOrigin ?? { matched: false, subject: sessionTitleRaw, sentByLabel: '' },
      subject: sessionSubject,
      subjectFull: sessionSubjectFull,
      chatKey,
      openAttrs: chatOpenTarget?.attrs,
      originOpenAttrs,
      tooltip: chatOpenTitle || chatTitleStaticTitle,
      staticTitle: chatTitleStaticTitle,
      metaLabel,
      metaTitle,
      metaToggle,
      elapsedText: handoffElapsedText,
      elapsedStartAtMs: handoffTime?.startedAtMs ?? null,
      elapsedActive: handoffTime?.running === true,
      elapsedTitle: handoffElapsedTitle,
      timeText,
      timeAtMs: atMs,
      timeActive: activeChatSession,
      timeTitle,
      active: activeChatSession,
      domKey: `chat-parent:${worker.dispatchId}`,
      collapsible: chatParentCollapse?.collapsible,
      collapsed: chatParentCollapse?.collapsed,
      collapseKey: chatParentCollapse?.collapseKey,
      activeWorkerCount: chatParentCollapse?.activeWorkerCount,
      totalWorkerCount: chatParentCollapse?.totalWorkerCount
    })
    return `
    <div class="thread ${threadClass}" data-dom-key="thread:${esc(worker.dispatchId)}" data-thread-key="${esc(worker.dispatchId)}">
      ${barHtml}
      ${peekButton}
      ${chartSlotHtml}
    </div>
    ${chatChildrenHtml}
    ${peekHtml}`
  }
  return `
    <div class="thread ${threadClass}" data-dom-key="thread:${esc(worker.dispatchId)}" data-thread-key="${esc(worker.dispatchId)}">
      ${threadRowsHtml}
      ${workerTaskChecklistSlotHtml(worker, str)}
      ${peekButton}
      ${toolLogPanelHtml}
      ${chartSlotHtml}
      ${body}
    </div>
    ${peekHtml}`
}

/** Sessão Home do próprio bot: já aparece no topo do card e nunca vira subcard duplicado. */
export function isOwnHomeSession(worker: WorkerExecution, bot: BotNode): boolean {
  if (!isHomeSession(worker)) return false
  if (worker.homeChat === true) return true
  if (worker.dispatchId === `session:${bot.id}:home`) return true
  if (bot.chatUsageId && worker.chatId && worker.chatId === bot.chatUsageId) return true
  const title = (worker.title ?? '').trim()
  return title === 'Home' || title === `${bot.name} · Home`
}
