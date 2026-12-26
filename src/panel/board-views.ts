import { ACTIVITY_FILTERS, activityActorParts, activityActorsText, activityBadgeLabel, activityBadgeTone, activityDateDividerLabel, countActivityFilters, filterActivityFeed, formatActivityFullDateTimeBrt, resolveActivityEventItemKey, resolveActivityEventOpenTarget, type ActivityEventOpenTarget } from '../data/activity-view'
import { decideBacklogPlacement, type BacklogDecision, type BacklogKind } from '../data/backlog-esteira'
import { doneHistoryItemToDrawerItem, filterDoneHistoryItems, formatDoneHistoryDuration, normalizeDoneHistoryWindow } from '../data/done-history'
import { buildHandoffCards, findActiveHandoffForItem, renderHandoffLinkPillHtml, type HandoffCard } from '../data/handoff-view'
import type { PanelStrings } from '../data/i18n'
import { resolveItemParticipants, type ItemParticipantRole } from '../data/item-flow'
import { groupItemsByStage, needsYouItems, type KanbanStageColumn } from '../data/kanban-esteira'
import { buildPrCiContext, classifyItemPrCi, resolveItemPrChecksDisplay, type PrCiContext } from '../data/pr-ci-filters'
import { friendlyDispatchLabel } from '../data/subcard-view'
import { formatTokenCount, formatTokenUsageBreakdown, hasTokenUsage } from '../data/usage-format'
import { ageBand, formatAgeCompact, formatBrasiliaDateTime, formatBrasiliaShortDateTime, formatUtcTimesToBrasilia, hostDisplayOfBot, hostKindOf, itemCompositeKey, prLabelForItem, prStateTone, stageLongLabel, taskStatusLabel, taskStatusPillLabel, translatePrChecks } from '../data/view-helpers'
import { type ActivityFeedEvent, type BotNode, type DoneHistoryItem, type TaskFlowItem, type TelemetrySnapshot } from '../types'
import { avatarHtml, backlogActionButtonHtml, classificationOfItem, currentWorkerOrdinalIndex, esc, itemOpenKey, itemQuestionPreview, needsYouGlyphHtml, panelStrings, prLabelShort, prPill, relativeNow, statusStageBadge, visibleItems } from './shared'
import { panelState } from './state'
import { elapsedCompact, relativeAgo } from './time-format'
import { findActiveWorkerForItem } from './worker-lookup'

export function pipelineRow(
  item: TaskFlowItem,
  snap: TelemetrySnapshot,
  handoffs: readonly HandoffCard[]
): string {
  const bot = snap.bots.find((candidate) => candidate.id === item.ownerBotId)
  const stageLabel = stageLongLabel(item.currentStage, snap.stageLabels)
  const openKey = itemOpenKey(item, snap)
  const prHtml = prPill(item)
  const activeHandoff = findActiveHandoffForItem(handoffs, item, openKey)
  const handoffPillHtml = activeHandoff ? renderHandoffLinkPillHtml(activeHandoff) : ''
  const link =
    prHtml || handoffPillHtml
      ? `${prHtml}${handoffPillHtml}`
      : `<span class="pipe-empty-link" title="${esc(stageLabel)}">${esc(stageLabel)}</span>`
  const inlinePr = prPill(item)
  const stateClass =
    item.status === 'needs-you' ? ' needs' : item.status === 'blocked' ? ' blocked' : ''
  const now = relativeNow(snap)
  const createdMs = item.createdAtMs ?? item.updatedAtMs
  const age = formatAgeCompact(createdMs, now)
  const band = ageBand(createdMs, now)
  const ageTitle = `${createdMs ? `Criado em ${formatBrasiliaDateTime(createdMs)}` : 'Data de criação desconhecida'} · Estágio: ${stageLabel}`
  const backlogBtn = backlogActionButtonHtml(item, openKey, false, 'pipe-backlog-btn')
  return `
    <div class="pipe-row${stateClass}" data-open-item="${esc(openKey)}" role="button" tabindex="0" data-dom-key="pipe:${esc(openKey)}" title="${esc(formatUtcTimesToBrasilia(item.fullNextStepLabel ?? item.nextStepLabel, item.updatedAtMs))}">
      <span class="pipe-stage">${statusStageBadge(item, snap.stageLabels)}</span>
      <span class="pipe-item">
        <span class="pipe-num">#${item.number}</span>
        <span class="pipe-title" title="${esc(item.title)}">${esc(item.title)}</span>
        ${inlinePr ? `<span class="pipe-pr-inline">${inlinePr}</span>` : ''}
      </span>
      <span class="pipe-owner">
        ${bot ? avatarHtml(bot.avatar, bot.accentHex, bot.name, 'xs') : ''}
        <span class="pipe-owner-name" title="${esc(item.ownerBotName)}">${esc(item.ownerBotName)}</span>
      </span>
      <span class="pipe-link">${link}</span>
      <span class="pipe-age age-${band}" data-pipe-age="${createdMs ?? ''}" title="${esc(ageTitle)}">
        <span class="pipe-age-text" data-relative-at="${createdMs ?? ''}" data-relative-kind="compact">${esc(age || '—')}</span>
        <span class="age-bar"><span class="age-fill"></span></span>
      </span>
      <span class="pipe-action">${backlogBtn}</span>
    </div>`
}

function doneParticipantRoleLabel(role: ItemParticipantRole, str: PanelStrings): string {
  if (role === 'owner') return str.participantRoleOwner
  if (role === 'executor') return str.participantRoleExecutor
  if (role === 'validator') return str.participantRoleValidator
  return str.participantRoleParticipant
}

export function doneHistoryRowHtml(
  item: DoneHistoryItem,
  snap: TelemetrySnapshot,
  str: PanelStrings,
  now: number
): string {
  const bot = snap.bots.find((candidate) => candidate.id === item.ownerBotId)
  const outcomeLabel = item.status === 'done' ? str.statusDone : str.statusCancelled
  const outcomeClass = item.status === 'done' ? 'is-done' : 'is-cancelled'
  const drawerItem = doneHistoryItemToDrawerItem(item, snap.bots)
  const prLabel = prLabelForItem(drawerItem)
  const prHtml = prLabel
    ? `<span class="pr-pill ${prStateTone(drawerItem.linkedPrState)}">${esc(prLabel)}</span>`
    : ''
  const timestampMs = item.closedAtMs ?? item.updatedAtMs
  const timeHtml =
    timestampMs && timestampMs > 0
      ? `<span class="done-row-time" title="${esc(formatBrasiliaDateTime(timestampMs))}"><span data-relative-at="${timestampMs}">${esc(relativeAgo(timestampMs, now))}</span> · ${esc(formatBrasiliaShortDateTime(timestampMs))}</span>`
      : ''
  const durationText = formatDoneHistoryDuration(item)
  const durationHtml = durationText
    ? `<span class="done-row-duration" data-done-duration="1" title="${esc(str.doneDurationTitle)}">${esc(durationText)}</span>`
    : ''
  const repoHtml = item.repoName
    ? `<span class="done-row-repo" title="Repositório: ${esc(item.repoName)}">${esc(item.repoName)}</span>`
    : ''
  const noteHtml = item.closeNote
    ? `<span class="done-row-note" title="${esc(item.closeNote)}">${esc(item.closeNote)}</span>`
    : ''
  const participants = resolveItemParticipants(item, snap.bots, snap.sessionBots)
  const participantTitle = participants
    .map(
      (participant) =>
        `${participant.botName} (${doneParticipantRoleLabel(participant.role, str)})`
    )
    .join(' · ')
  const ownerAvatar = bot ? avatarHtml(bot.avatar, bot.accentHex, bot.name, 'xs') : ''
  const avatarStackHtml =
    participants.length > 0
      ? `<span class="done-participant-stack" data-done-participants="${participants.length}" title="${esc(str.drawerParticipantsLabel + ': ' + participantTitle)}">${participants
          .map(
            (participant) =>
              `<span class="done-participant-avatar tone-${participant.tone}" data-participant-role="${participant.role}" data-participant-tone="${participant.tone}" title="${esc(`${participant.botName} (${doneParticipantRoleLabel(participant.role, str)})`)}">${avatarHtml(participant.avatar, participant.accentHex, participant.botName, 'xs')}</span>`
          )
          .join('')}</span>`
      : ownerAvatar
  const ownerTitle = participantTitle || item.ownerBotName
  const rowTitle = `#${item.number} · ${item.title}`
  return `<button type="button" class="done-row" data-dom-key="done:${esc(item.key)}" data-open-done-item="${esc(item.key)}" title="${esc(rowTitle)}">
        <span class="done-row-main">
          <span class="done-row-num">#${item.number}</span>
          <span class="done-row-title">${esc(item.title)}</span>
          <span class="pill done-outcome ${outcomeClass}">${esc(outcomeLabel)}</span>
        </span>
        <span class="done-row-meta">
          <span class="done-row-owner" title="${esc(ownerTitle)}">${avatarStackHtml}<span class="done-row-owner-name">${esc(item.ownerBotName)}</span></span>
          ${repoHtml}
          ${prHtml}
          ${durationHtml}
          ${timeHtml}
        </span>
        ${noteHtml}
      </button>`
}

export function doneHistoryPanelHtml(snap: TelemetrySnapshot, str: PanelStrings): string {
  const activeWindow = normalizeDoneHistoryWindow(panelState.doneHistoryWindow)
  const filtered = filterDoneHistoryItems(panelState.doneHistoryItems, {
    window: activeWindow,
    outcome: panelState.doneHistoryOutcome,
    botId: panelState.selectedBotId,
    now: Date.now()
  })
  const displayNow = relativeNow(snap)
  const refreshButton = `<button type="button" class="fbtn history-refresh${panelState.doneHistoryLoading ? ' spinning' : ''}" data-refresh-history="1" title="${esc(str.refreshButton)}" aria-busy="${panelState.doneHistoryLoading ? 'true' : 'false'}"><span class="refresh-glyph" aria-hidden="true">↻</span> ${esc(str.refreshButton)}</button>`
  let stateHtml = ''
  if (panelState.doneHistoryLoading) {
    stateHtml = `<div class="empty-hint history-loading">${esc(str.historyLoading)}</div>`
  } else if (panelState.doneHistoryError) {
    stateHtml = `<div class="empty-hint history-error" role="alert">${esc(str.historyError(panelState.doneHistoryError))}</div>`
  } else if (filtered.length === 0) {
    stateHtml = `<div class="empty-hint history-empty">${esc(str.historyEmpty)}</div>`
  } else {
    stateHtml = `<div class="done-history-list" role="list">${filtered
      .map((item) => doneHistoryRowHtml(item, snap, str, displayNow))
      .join('')}</div>`
  }
  const truncatedHtml = panelState.doneHistoryTruncated
    ? `<div class="history-truncated" role="status">${esc(str.historyTruncated)}</div>`
    : ''
  const windows: Array<{ key: '12h' | '24h' | '7d'; label: string }> = [
    { key: '12h', label: str.historyWindow12h },
    { key: '24h', label: str.historyWindow24h },
    { key: '7d', label: str.historyWindow7d }
  ]
  const windowButtons = windows
    .map((option) => {
      const active = activeWindow === option.key
      return `<button type="button" class="fbtn history-window${active ? ' active' : ''}" data-history-window="${option.key}" aria-pressed="${active ? 'true' : 'false'}">${esc(option.label)}</button>`
    })
    .join('')
  return `
    <div class="history-toolbar" role="group" aria-label="${esc(str.tabCompleted)}">
      <div class="history-control-group" role="group" aria-label="${esc(str.historyWindowGroup)}">
        ${windowButtons}
      </div>
      <div class="history-control-group" role="group" aria-label="${esc(str.historyOutcomeAll)}">
        <button type="button" class="fbtn history-outcome${panelState.doneHistoryOutcome === 'done' ? ' active' : ''}" data-history-outcome="done" aria-pressed="${panelState.doneHistoryOutcome === 'done' ? 'true' : 'false'}">${esc(str.historyOutcomeDone)}</button>
        <button type="button" class="fbtn history-outcome${panelState.doneHistoryOutcome === 'cancelled' ? ' active' : ''}" data-history-outcome="cancelled" aria-pressed="${panelState.doneHistoryOutcome === 'cancelled' ? 'true' : 'false'}">${esc(str.historyOutcomeCancelled)}</button>
      </div>
      ${refreshButton}
    </div>
    ${truncatedHtml}
    ${stateHtml}`
}

export function kanbanStatusTone(status: string): string {
  return status === 'needs-you'
    ? 'needs'
    : status === 'blocked'
      ? 'error'
      : status === 'reviewing'
        ? 'rev'
        : status === 'waiting'
          ? 'wait'
          : status === 'in-progress'
            ? 'work'
            : status === 'done'
              ? 'done'
              : 'idle'
}

export function kanbanPrCiInfo(
  item: TaskFlowItem,
  prCiContext: PrCiContext
): { tone: string; glyph: string; label: string } {
  const state = classifyItemPrCi(item, prCiContext)
  const display = resolveItemPrChecksDisplay(item)
  const checksLabel = translatePrChecks(item.linkedPrChecks)
  if (display.health === 'failing') {
    return { tone: 'fail', glyph: '✗', label: checksLabel || 'falharam' }
  }
  if (display.health === 'pending') {
    return { tone: 'pending', glyph: '…', label: checksLabel || 'pendentes' }
  }
  if (display.health === 'passed') {
    return {
      tone: 'ok',
      glyph: '✓',
      label: display.normalizedPending || display.merged ? 'aprovados' : checksLabel || 'aprovados'
    }
  }
  if (state === 'closed' || display.closed) return { tone: 'closed', glyph: '—', label: 'encerrado' }
  if (checksLabel === 'falharam') return { tone: 'fail', glyph: '✗', label: checksLabel }
  if (checksLabel === 'pendentes' || checksLabel === 'na fila' || checksLabel === 'em andamento') {
    if (display.merged || display.closed) return { tone: 'ok', glyph: '✓', label: 'aprovados' }
    return { tone: 'pending', glyph: '…', label: checksLabel }
  }
  if (checksLabel === 'aprovados') return { tone: 'ok', glyph: '✓', label: checksLabel }
  return { tone: 'unknown', glyph: '?', label: checksLabel || 'sem status' }
}

/** Pílula compacta `PR #N · CI <estado>` lida só do snapshot (sem polling). */
export function kanbanStatusBadgeHtml(item: TaskFlowItem): string {
  const isNeeds = item.status === 'needs-you'
  const tone = kanbanStatusTone(item.status)
  const statusText = isNeeds ? 'Precisa de você' : taskStatusLabel(item.status)
  const label = isNeeds ? `${needsYouGlyphHtml()} ${esc(statusText)}` : esc(taskStatusPillLabel(item.status))
  return `<span class="stage-badge sb-${tone}${isNeeds ? ' kb-card-needs-badge' : ''}" data-kb-status-badge="1" title="${esc(`Status do item: ${statusText}`)}">${label}</span>`
}

export function kanbanQuestionPreviewHtml(item: TaskFlowItem, openKey: string): string {
  const preview = itemQuestionPreview(item)
  if (!preview) return ''
  return `<div class="kb-card-question" data-dom-key="kb-question:${esc(openKey)}" data-kb-question-preview="${esc(openKey)}" title="${esc(preview)}">${needsYouGlyphHtml('tf-needs-q-sm')} <span class="kb-card-question-text">${esc(preview)}</span></div>`
}

export function kanbanPrCiPill(item: TaskFlowItem, prCiContext: PrCiContext): string {
  if (item.linkedPrNumber == null && !item.linkedPrRef && !item.linkedPrUrl) return ''
  const prShort = prLabelShort(item)
  const prFull = prLabelForItem(item) || prShort
  const info = kanbanPrCiInfo(item, prCiContext)
  const title = `${prFull} · CI: ${info.label}`
  return `<span class="kb-pill kb-pill-pr kb-pr-ci ${prStateTone(item.linkedPrState)} ci-${info.tone}" title="${esc(title)}" aria-label="${esc(`${prShort} · CI ${info.label}`)}">${esc(prShort)} · CI ${esc(info.glyph)}</span>`
}

export function kanbanCard(
  item: TaskFlowItem,
  snap: TelemetrySnapshot,
  ownerBot: BotNode | undefined,
  now: number,
  prCiContext: PrCiContext
): string {
  const openKey = itemOpenKey(item, snap)
  const activeWorker = findActiveWorkerForItem(item, ownerBot)
  const liveWorker =
    activeWorker && activeWorker.state === 'working' && !activeWorker.permissionBlocked
      ? activeWorker
      : undefined
  const createdMs = item.createdAtMs ?? item.updatedAtMs
  const tokens = item.usage?.tokens
  const tokenUsage = tokens && hasTokenUsage(tokens) ? tokens : undefined
  let timeHtml = ''
  if (liveWorker) {
    const ordinals = currentWorkerOrdinalIndex()
    const label = friendlyDispatchLabel(liveWorker.dispatchId, ordinals)
    const startedMs = liveWorker.startedAtMs
    const durationHtml =
      typeof startedMs === 'number' && Number.isFinite(startedMs) && startedMs > 0
        ? ` · <span data-relative-at="${startedMs}" data-relative-kind="elapsed">${esc(elapsedCompact(startedMs, now))}</span>`
        : ''
    timeHtml = `<span class="kb-live-pill" title="${esc(`Worker rodando ao vivo · ${label}`)}">● ${esc(label)}${durationHtml}</span>`
  } else {
    const age = formatAgeCompact(createdMs, now)
    const timePart = `<span class="kb-card-time" data-relative-at="${createdMs ?? ''}" data-relative-kind="compact" title="${esc(createdMs ? `Criado em ${formatBrasiliaDateTime(createdMs)}` : 'Tempo do item')}">${esc(age || '—')}</span>`
    if (tokenUsage) {
      const upTokens = tokenUsage.input > 0 ? tokenUsage.input : tokenUsage.output
      timeHtml = `<span class="kb-card-summary" title="${esc(`Tokens do item: ${formatTokenUsageBreakdown(tokenUsage)}`)}"><span class="kb-card-tokens">↑${esc(formatTokenCount(upTokens))}</span><span class="kb-sum-sep"> · </span>${timePart}</span>`
    } else {
      timeHtml = `<span class="kb-card-summary">${timePart}</span>`
    }
  }
  const meta: string[] = []
  const prCiPill = kanbanPrCiPill(item, prCiContext)
  if (prCiPill) meta.push(prCiPill)
  if (!(item.status === 'in-progress' && liveWorker)) {
    meta.push(kanbanStatusBadgeHtml(item))
  }
  const hostKind = ownerBot
    ? hostDisplayOfBot(ownerBot).hostKind
    : hostKindOf(undefined, item.linkedWorkspaceHostId)
  const host: { host: 'Local' | 'SSH'; hostKind: 'local' | 'ssh'; hostDetail?: string } = ownerBot
    ? hostDisplayOfBot(ownerBot)
    : {
        host: hostKind === 'ssh' ? 'SSH' : 'Local',
        hostKind,
        ...(item.linkedWorkspaceHostId ? { hostDetail: item.linkedWorkspaceHostId } : {})
      }
  const avatar = ownerBot ? avatarHtml(ownerBot.avatar, ownerBot.accentHex, ownerBot.name, 'xs') : ''
  const accentClass =
    item.status === 'needs-you' ? ' kb-card-needs' : liveWorker ? ' kb-card-live' : ''
  const questionPreviewHtml = kanbanQuestionPreviewHtml(item, openKey)
  const menuOpen = panelState.kanbanMenuOpenKey === openKey
  const backlogBtn = backlogActionButtonHtml(item, openKey, false, 'kb-backlog-btn kb-menu-item', true)
  const backlogMenu = `<div class="kb-menu-wrap" data-dom-key="kb-menu-wrap:${esc(openKey)}"><button type="button" class="kb-menu-toggle" data-toggle-kb-menu="${esc(openKey)}" aria-haspopup="menu" aria-expanded="${menuOpen ? 'true' : 'false'}" title="Mais ações do item" aria-label="Mais ações do item">⋯</button><div class="kb-menu" role="menu" data-kb-menu="1" data-dom-key="kb-menu:${esc(openKey)}"${menuOpen ? '' : ' hidden'}>${backlogBtn}</div></div>`
  const worktreeDetails = [
    item.repoName ? `Repositório: ${item.repoName}` : '',
    item.linkedWorkspaceLabel ? `Worktree: ${item.linkedWorkspaceLabel}` : '',
    item.linkedWorkspaceBranch ? `Branch: ${item.linkedWorkspaceBranch}` : ''
  ].filter(Boolean)
  const cardTitle = [item.title, ...worktreeDetails, 'Clique para abrir o Drawer'].join(' · ')
  const ownerTitle = [item.ownerBotName, host.host, host.hostDetail].filter(Boolean).join(' · ')
  return `
    <div class="kb-card${accentClass}" data-dom-key="kb-card:${esc(openKey)}" data-open-item="${esc(openKey)}" data-kb-item="${esc(openKey)}" data-kb-status="${esc(item.status)}" data-kb-needs="${item.status === 'needs-you' ? '1' : '0'}" role="button" tabindex="0" title="${esc(cardTitle)}">
      <div class="kb-card-top">
        <span class="kb-card-id">#${item.number}</span>
        ${timeHtml}
      </div>
      <div class="kb-card-title" title="${esc(item.title)}">${esc(item.title)}</div>
      ${questionPreviewHtml}
      <div class="kb-card-meta">${meta.join('')}</div>
      <div class="kb-card-foot">
        <span class="kb-owner" title="${esc(ownerTitle)}">${avatar}<span class="kb-owner-name" title="${esc(item.ownerBotName)}">${esc(item.ownerBotName)}</span></span>
        ${backlogMenu}
      </div>
    </div>`
}

export function kanbanNeedsStrip(needs: readonly TaskFlowItem[], snap: TelemetrySnapshot): string {
  if (needs.length === 0) return ''
  const rows = needs
    .map((item) => {
      const openKey = itemOpenKey(item, snap)
      const summary = `#${item.number} · ${item.title}`
      return `<div class="kb-needs-row" data-dom-key="kb-needs:${esc(openKey)}" data-open-item="${esc(openKey)}" role="button" tabindex="0" title="${esc(summary)}">
        <span class="kb-needs-text">#${item.number} · ${esc(item.title)}</span>
        <span class="kb-needs-cta">Decidir ↗</span>
      </div>`
    })
    .join('')
  return `<div class="kb-needs-strip" data-dom-key="kb-needs-strip" data-kb-needs-strip="1" role="region" aria-label="Needs you">
      <div class="kb-needs-head">
        <span class="kb-needs-badge">Needs you · ${needs.length}</span>
      </div>
      <div class="kb-needs-list">${rows}</div>
    </div>`
}

export function kanbanFunnel(columns: readonly KanbanStageColumn[]): string {
  const chips = columns
    .filter((column) => {
      const isHumanGate = column.stage === 'human-gate' || column.stages.includes('human-gate')
      return !isHumanGate || column.items.length > 0
    })
    .map((column) => {
      const count = column.items.length
      const state = count > 0 ? 'has' : 'empty'
      const countLabel = `${count} ${count === 1 ? 'item' : 'itens'}`
      return `<span class="kb-funnel-chip ${state}" data-dom-key="kb-funnel:${esc(column.id)}" data-kb-funnel="${esc(column.id)}" data-kb-funnel-count="${count}" role="listitem" aria-label="${esc(`${column.label} ${count}`)}" title="${esc(`${column.label} · ${countLabel}`)}"><span class="kb-dot kb-dot-${column.tone}" aria-hidden="true"></span><span class="kb-funnel-label">${esc(column.label)}</span><span class="kb-funnel-count">${count}</span></span>`
    })
    .join('')
  return `<div class="kb-funnel-strip" data-dom-key="kb-funnel" data-kb-funnel-strip="1" role="list" aria-label="Funil da esteira">${chips}</div>`
}

export function kanbanColumn(
  column: KanbanStageColumn,
  snap: TelemetrySnapshot,
  ownerByBotId: Map<string, BotNode>,
  now: number,
  prCiContext: PrCiContext
): string {
  const count = column.items.length
  const countLabel = `${count} ${count === 1 ? 'item' : 'itens'}`
  const titleAttr = `${column.label} · ${countLabel}`
  const cards = column.items
    .map((item) => kanbanCard(item, snap, ownerByBotId.get(item.ownerBotId), now, prCiContext))
    .join('')
  const headContent = `<span class="kb-col-title" title="${esc(titleAttr)}"><span class="kb-dot kb-dot-${column.tone}" aria-hidden="true"></span><span class="kb-col-label">${esc(column.label)}</span></span><span class="kb-col-count">${count}</span>`
  return `<div class="kb-col kb-tone-${column.tone}" data-dom-key="kb-col:${esc(column.id)}" data-kb-col="${esc(column.id)}" data-kb-count="${count}">
        <div class="kb-col-head">${headContent}</div>
        <div class="kb-col-body">${cards}</div>
      </div>`
}

export function kanbanBoard(filtered: readonly TaskFlowItem[], snap: TelemetrySnapshot): string {
  const needs = needsYouItems(filtered)
  const columns = groupItemsByStage(filtered, snap.stageLabels)
  const activeColumns = columns.filter((column) => column.items.length > 0)
  const ownerByBotId = new Map(snap.bots.map((bot) => [bot.id, bot]))
  const now = relativeNow(snap)
  const prCiContext = buildPrCiContext(snap.bots, snap.items)
  const emptyHint =
    filtered.length === 0
      ? '<div class="empty-hint kb-empty">Sem itens no filtro atual.</div>'
      : ''
  return `<div class="kb-wrap" data-dom-key="kb-wrap">
      ${kanbanNeedsStrip(needs, snap)}
      ${kanbanFunnel(columns)}
      ${emptyHint}
      <div class="kb-board" data-dom-key="kb-board" role="list" aria-label="Kanban da esteira">
        ${activeColumns.map((column) => kanbanColumn(column, snap, ownerByBotId, now, prCiContext)).join('')}
      </div>
    </div>`
}

export interface BacklogEntry {
  item: TaskFlowItem
  decision: BacklogDecision
}

export function backlogKindLabel(kind: BacklogKind | null): string {
  return kind === 'planned' ? 'Planejado' : 'Estacionado'
}

export function backlogKindTitle(kind: BacklogKind | null): string {
  return kind === 'planned'
    ? 'Status nativo planejado: entra automaticamente no Backlog enquanto não há worker ativo'
    : 'Estacionado manualmente no Backlog'
}

export function backlogRowHtml(
  entry: BacklogEntry,
  snap: TelemetrySnapshot,
  now: number
): string {
  const item = entry.item
  const bot = snap.bots.find((candidate) => candidate.id === item.ownerBotId)
  const openKey = itemOpenKey(item, snap)
  const kindLabel = backlogKindLabel(entry.decision.kind)
  const kindClass = entry.decision.kind === 'planned' ? 'is-planned' : 'is-stalled'
  const avatar = bot ? avatarHtml(bot.avatar, bot.accentHex, bot.name, 'xs') : ''
  const age = formatAgeCompact(item.createdAtMs ?? item.updatedAtMs, now)
  const bringButton = backlogActionButtonHtml(item, openKey, true, 'mini-btn backlog-bring-btn')
  const rowTitle = `#${item.number} · ${item.title}`
  return `<div class="backlog-row" data-dom-key="backlog:${esc(openKey)}" data-open-item="${esc(openKey)}" data-backlog-item="${esc(openKey)}" role="button" tabindex="0" title="${esc(rowTitle)}">
        <span class="backlog-num">#${item.number}</span>
        <span class="backlog-title" title="${esc(item.title)}">${esc(item.title)}</span>
        <span class="pill backlog-kind ${kindClass}" title="${esc(backlogKindTitle(entry.decision.kind))}">${esc(kindLabel)}</span>
        <span class="backlog-owner">${avatar}<span class="backlog-owner-name" title="${esc(item.ownerBotName)}">${esc(item.ownerBotName)}</span></span>
        <span class="backlog-age">${esc(age || '—')}</span>
        ${bringButton}
      </div>`
}

export function backlogPanelHtml(entries: readonly BacklogEntry[], snap: TelemetrySnapshot): string {
  if (entries.length === 0) {
    return `<div class="backlog-panel" data-dom-key="backlog-panel" role="list"><div class="empty-hint backlog-empty" data-dom-key="backlog-empty">Nenhum item no backlog.</div></div>`
  }
  const now = relativeNow(snap)
  return `<div class="backlog-panel" data-dom-key="backlog-panel" role="list">${entries
    .map((entry) => backlogRowHtml(entry, snap, now))
    .join('')}</div>`
}

export function pipeline(snap: TelemetrySnapshot): string {
  const str = panelStrings(snap)
  const visible = visibleItems(snap.items, snap.bots)
  const classified = visible.map((item) => {
    const classification = classificationOfItem(item, snap)
    const placement = decideBacklogPlacement(
      {
        status: item.status,
        key: itemOpenKey(item, snap),
        activeWorkerNow: classification.hasActiveWorker
      },
      panelState.backlogState
    )
    const effective =
      item.currentStage === classification.stage
        ? item
        : { ...item, currentStage: classification.stage }
    return { item: effective, classification, placement }
  })
  const activeItems = classified.filter((entry) => !entry.placement.inBacklog).map((entry) => entry.item)
  const backlogEntries: BacklogEntry[] = classified
    .filter((entry) => entry.placement.inBacklog)
    .map((entry) => ({ item: entry.item, decision: entry.placement }))
  const handoffs = buildHandoffCards(snap)
  const rows = activeItems.map((item) => pipelineRow(item, snap, handoffs)).join('')
  const activeTab = panelState.itemsTab === 'active'
  const backlogTab = panelState.itemsTab === 'backlog'
  const activityTab = activeTab && panelState.pipelineViewMode === 'activity'
  const activityEvents = activityTab ? filterActivityFeed(snap.activityFeed, panelState.activityFilter) : []
  const activeTable = `<div class="table-pipe" role="table" aria-label="Esteira de engenharia">
        <div class="pipe-head" role="row">
          <span role="columnheader">Status</span>
          <span role="columnheader">Item</span>
          <span role="columnheader">Dono</span>
          <span role="columnheader">Vínculo</span>
          <span role="columnheader">Aberto há</span>
          <span role="columnheader">Backlog</span>
        </div>
        ${rows || '<div class="empty-hint">Sem itens no filtro atual.</div>'}
      </div>`
  const tabGroup = `<div class="items-tab-group" role="group" aria-label="${esc(str.tabActive)} / Backlog / ${esc(str.tabCompleted)}">
          <button type="button" class="fbtn items-tab${activeTab ? ' active' : ''}" data-items-tab="active" aria-pressed="${activeTab ? 'true' : 'false'}">${esc(str.tabActive)} (${activeItems.length})</button>
          <button type="button" class="fbtn items-tab${backlogTab ? ' active' : ''}" data-items-tab="backlog" aria-pressed="${backlogTab ? 'true' : 'false'}">Backlog (${backlogEntries.length})</button>
          <button type="button" class="fbtn items-tab${panelState.itemsTab === 'completed' ? ' active' : ''}" data-items-tab="completed" aria-pressed="${panelState.itemsTab === 'completed' ? 'true' : 'false'}">${esc(str.tabCompleted)}</button>
        </div>`
  const viewToggle = activeTab
    ? `<div class="pipe-view-toggle" data-dom-key="pipe-view-toggle" role="group" aria-label="Modo de visualização">
          <button type="button" class="pipe-view-btn${panelState.pipelineViewMode === 'list' ? ' active' : ''}" data-pipe-view="list" aria-pressed="${panelState.pipelineViewMode === 'list' ? 'true' : 'false'}">Lista</button>
          <button type="button" class="pipe-view-btn${panelState.pipelineViewMode === 'kanban' ? ' active' : ''}" data-pipe-view="kanban" aria-pressed="${panelState.pipelineViewMode === 'kanban' ? 'true' : 'false'}">Kanban</button>
          <button type="button" class="pipe-view-btn${panelState.pipelineViewMode === 'activity' ? ' active' : ''}" data-pipe-view="activity" aria-pressed="${panelState.pipelineViewMode === 'activity' ? 'true' : 'false'}">Atividade</button>
        </div>`
    : ''
  const activeContent = activeTab
    ? panelState.pipelineViewMode === 'activity'
      ? activityFeedHtml(snap, activityEvents)
      : panelState.pipelineViewMode === 'kanban'
        ? kanbanBoard(activeItems, snap)
        : activeTable
    : backlogTab
      ? backlogPanelHtml(backlogEntries, snap)
      : doneHistoryPanelHtml(snap, str)
  const sectionTitle = activeTab
    ? panelState.pipelineViewMode === 'activity'
      ? 'Atividade recente (BRT)'
      : 'Itens ativos na esteira'
    : backlogTab
      ? 'Itens no backlog'
      : str.tabCompleted
  const activeEmpty = activeTab && panelState.pipelineViewMode !== 'activity' && activeItems.length === 0
  const backlogEmpty = backlogTab && backlogEntries.length === 0
  const collapsibleEmpty = activeEmpty || backlogEmpty
  const beltCollapsed = collapsibleEmpty && !panelState.beltExpandedEmpty
  const emptyStripText = activeEmpty
    ? str.emptyBeltActive(activeItems.length)
    : str.emptyBeltBacklog(backlogEntries.length)
  const backlogShortcut =
    activeEmpty && backlogEntries.length > 0
      ? `<button type="button" class="fbtn subtle tf-btn ghost pa-belt-link" data-items-tab="backlog" data-belt-backlog-shortcut="1" title="${esc(str.openBacklogShortcut(backlogEntries.length))}">${esc(str.openBacklogShortcut(backlogEntries.length))}</button>`
      : ''
  const collapsedFunnel =
    beltCollapsed && activeEmpty && panelState.pipelineViewMode === 'kanban'
      ? kanbanFunnel(groupItemsByStage(activeItems, snap.stageLabels))
      : ''
  const beltCollapsedBar = beltCollapsed
    ? `<div class="pa-belt-empty-inline" data-dom-key="belt-empty-inline" data-belt-empty-collapsed="1" role="status"${backlogEmpty ? ' title="Nenhum item no backlog."' : ''}>
        <span class="pa-belt-empty-text">${esc(emptyStripText)}</span>
        <div class="pa-belt-empty-actions">
          ${backlogShortcut}
          <button type="button" class="fbtn subtle tf-btn ghost pa-belt-expand" data-toggle-empty-belt="1" aria-expanded="false" title="Expandir a esteira vazia mostrando colunas e cabeçalho">${esc(str.expandColumns)}</button>
        </div>
      </div>${collapsedFunnel}`
    : ''
  const manualEmptyBar =
    collapsibleEmpty && panelState.beltExpandedEmpty
      ? `<div class="pa-belt-manual-bar" data-dom-key="belt-manual-bar">
          <span class="pa-belt-manual-count">${esc(activeEmpty ? `${activeItems.length} ${str.openCountSuffix}` : `${backlogEntries.length} no backlog`)}</span>
          <button type="button" class="fbtn subtle tf-btn ghost pa-belt-collapse" data-toggle-empty-belt="1" aria-expanded="true" title="Recolher a esteira vazia para uma faixa compacta">${esc(str.collapseEmptyBelt)}</button>
        </div>`
      : ''
  const sideCount = activeTab
    ? panelState.pipelineViewMode === 'activity'
      ? `<span class="sub">${activityEvents.length} evento${activityEvents.length === 1 ? '' : 's'}</span>`
      : `<span class="sub">${activeItems.length} aberto(s)</span>`
    : backlogTab
      ? `<span class="sub">${backlogEntries.length} no backlog</span>`
      : ''
  return `
    <div class="panel-box table-pipe-box pa-belt" data-dom-key="pipeline" data-belt-empty-collapsed="${beltCollapsed ? '1' : '0'}" data-belt-tab="${panelState.itemsTab}" data-belt-view="${panelState.pipelineViewMode}">
      <div class="section-head items-head pa-belt-bar">
        <div class="items-head-main">
          <div class="section-title">${esc(sectionTitle)}</div>
          ${activityTab ? '' : tabGroup}
        </div>
        <div class="items-head-side">
          ${viewToggle}
          ${sideCount}
        </div>
      </div>
      ${beltCollapsedBar}
      ${beltCollapsed ? '' : `<div class="pa-belt-body pa-belt-table">${manualEmptyBar}${activeContent}</div>`}
    </div>`
}

export function activityTimeText(event: ActivityFeedEvent): string {
  const time = (event.timeBrt ?? '').trim()
  if (!time) return ''
  return /brt/i.test(time) ? time : `${time} BRT`
}

export function activityTimeTitle(event: ActivityFeedEvent): string {
  const date = (event.dateBrt ?? '').trim()
  const time = activityTimeText(event)
  if (date && time) return `${date} ${time}`
  return date || time
}

export function activityLinkedItemNumber(
  event: ActivityFeedEvent,
  snap: TelemetrySnapshot,
  openKey: string | undefined
): number | undefined {
  if (typeof event.itemNumber === 'number' && Number.isFinite(event.itemNumber)) {
    return event.itemNumber
  }
  if (!openKey) return undefined
  const match = (snap.items ?? []).find(
    (item) => itemCompositeKey(item, snap.bots ?? []) === openKey
  )
  return match?.number
}

export function activityOpenTargetButtonHtml(target: ActivityEventOpenTarget | null): string {
  if (!target) return ''
  if (target.kind === 'workspace') {
    const attrs = [
      `data-open-workspace="${esc(target.workspaceId)}"`,
      `data-workspace-branch="${esc(target.branch ?? '')}"`,
      ...(target.identityKey ? [`data-workspace-identity="${esc(target.identityKey)}"`] : []),
      ...(target.hostId ? [`data-workspace-host="${esc(target.hostId)}"`] : []),
      ...(target.agentSessionId ? [`data-agent-session-id="${esc(target.agentSessionId)}"`] : [])
    ].join(' ')
    return `<button type="button" class="act-detail-btn" ${attrs} title="Abrir workspace/worker no Orca">Abrir worker/chat ↗</button>`
  }
  const attrs = [
    `data-open-bot="${esc(target.botId)}"`,
    `data-bot-name="${esc(target.botName ?? '')}"`,
    `data-bot-folder="${esc(target.folder ?? '')}"`,
    ...(target.chatId ? [`data-chat-id="${esc(target.chatId)}"`] : []),
    ...(target.hostId ? [`data-host-id="${esc(target.hostId)}"`] : [])
  ].join(' ')
  return `<button type="button" class="act-detail-btn" ${attrs} title="Abrir bot/chat no Orca">Abrir worker/chat ↗</button>`
}

export function activityDetailMetaHtml(
  event: ActivityFeedEvent,
  actors: string,
  target: ActivityEventOpenTarget | null
): string {
  const parts: string[] = []
  const fullDateTime = formatActivityFullDateTimeBrt(event)
  if (fullDateTime) {
    parts.push(`<span class="act-detail-time">${esc(fullDateTime)}</span>`)
  }
  if (actors) {
    parts.push(`<span class="act-detail-actors">${esc(actors)}</span>`)
  }
  if (event.workerLabel) {
    parts.push(`<span class="act-detail-meta">Worker: ${esc(event.workerLabel)}</span>`)
  }
  const branch =
    event.worktreeBranch ?? (target?.kind === 'workspace' ? target.branch : undefined)
  if (branch) {
    parts.push(`<span class="act-detail-meta">Branch: <code>${esc(branch)}</code></span>`)
  }
  const workspaceId =
    event.workspaceId ?? (target?.kind === 'workspace' ? target.workspaceId : undefined)
  if (workspaceId) {
    parts.push(
      `<span class="act-detail-meta">Workspace: <code>${esc(workspaceId)}</code></span>`
    )
  }
  return parts.join('')
}

export function activityEventHtml(event: ActivityFeedEvent, snap: TelemetrySnapshot): string {
  const openKey = resolveActivityEventItemKey(event, snap)
  const tone = activityBadgeTone(event)
  const badgeLabel = activityBadgeLabel(event)
  const actors = activityActorsText(event)
  const actorParts = activityActorParts(event)
  const actorsClass = actorParts.targetTruncatable
    ? 'act-actors act-actors-target-long'
    : 'act-actors'
  const actorFrom = actorParts.actor
    ? `<span class="act-actor-from">${esc(actorParts.actor)}</span>`
    : ''
  const actorTo = actorParts.hasTarget
    ? `<span class="act-actor-to">→ ${esc(actorParts.target)}</span>`
    : ''
  const actorsHtml = actorFrom || actorTo ? `${actorFrom}${actorTo}` : ''
  const summary = event.summary ?? ''
  const timeText = activityTimeText(event)
  const timeTitle = activityTimeTitle(event)
  const isExpanded = panelState.expandedActivityIds.has(event.id)
  const rawDetail = (event.detailText ?? '').trim()
  const cachedDetail = panelState.activityDetailsCache.get(event.id)
  const pendingDetail =
    event.hasDetail === true && cachedDetail === undefined
      ? panelStrings(snap).activityDetailLoading
      : ''
  const detailText =
    rawDetail ||
    (cachedDetail ?? '').trim() ||
    pendingDetail ||
    summary
  const domKey = `act:${esc(event.id)}`
  const head = `<div class="act-row-head act-row-link" data-toggle-activity="${esc(event.id)}" role="button" tabindex="0" aria-expanded="${isExpanded ? 'true' : 'false'}" title="${esc(isExpanded ? 'Recolher detalhes do evento' : 'Expandir detalhes do evento')}">
      <span class="act-caret" aria-hidden="true">${isExpanded ? '▾' : '▸'}</span>
      <span class="act-time" title="${esc(timeTitle)}">${esc(timeText)}</span>
      <span class="act-badge act-${esc(tone)}">${esc(badgeLabel)}</span>
      <span class="${actorsClass}" title="${esc(actors)}">${actorsHtml}</span>
      <span class="act-summary" title="${esc(summary)}">${esc(summary)}</span>
    </div>`
  if (!isExpanded) {
    return `<div class="act-row" data-dom-key="${domKey}" data-activity-id="${esc(event.id)}">${head}</div>`
  }
  const openNumber = activityLinkedItemNumber(event, snap, openKey)
  const openTarget = resolveActivityEventOpenTarget(event, snap)
  const openItemButton = openKey
    ? `<button type="button" class="act-detail-btn" data-open-item="${esc(openKey)}" title="Abrir item no Drawer">${esc(openNumber !== undefined ? `Abrir Item #${openNumber}` : 'Abrir Item')}</button>`
    : ''
  const openTargetButton = activityOpenTargetButtonHtml(openTarget)
  const actions =
    openItemButton || openTargetButton
      ? `<div class="act-detail-actions">${openItemButton}${openTargetButton}</div>`
      : ''
  const detail = `<div class="act-detail" data-dom-key="act-detail:${esc(event.id)}">
      <div class="act-detail-text">${esc(detailText)}</div>
      <div class="act-detail-meta">${activityDetailMetaHtml(event, actors, openTarget)}</div>
      ${actions}
    </div>`
  return `<div class="act-row act-row-expanded" data-dom-key="${domKey}" data-activity-id="${esc(event.id)}">${head}${detail}</div>`
}

export function activityFeedHtml(
  snap: TelemetrySnapshot,
  events: readonly ActivityFeedEvent[]
): string {
  const counts = countActivityFilters(snap.activityFeed)
  const filterButtons = ACTIVITY_FILTERS.map((option) => {
    const count = counts[option.id]
    const active = panelState.activityFilter === option.id
    return `<button type="button" class="act-filter${active ? ' active' : ''}" data-activity-count="${count}" aria-label="${esc(`${option.label} (${count})`)}" data-activity-filter="${esc(option.id)}" aria-pressed="${active ? 'true' : 'false'}">${esc(option.label)}</button>`
  }).join('')
  const now = relativeNow()
  let lastDateBrt = ''
  const rows = events
    .map((event) => {
      const dateBrt = (event.dateBrt ?? '').trim()
      let separator = ''
      if (dateBrt && dateBrt !== lastDateBrt) {
        const label = activityDateDividerLabel(dateBrt, now)
        separator = `<div class="act-date-sep" role="separator" aria-label="${esc(label)}"><span>${esc(label)}</span></div>`
        lastDateBrt = dateBrt
      }
      return `${separator}${activityEventHtml(event, snap)}`
    })
    .join('')
  const content = rows
    ? `<div class="activity-list" data-dom-key="activity-list">${rows}</div>`
    : `<div class="empty-hint activity-empty" data-dom-key="activity-empty">Nenhum evento recente neste filtro.</div>`
  return `<div class="activity-feed" data-dom-key="activity-feed" data-activity-filter-active="${esc(panelState.activityFilter)}">
      <div class="activity-filters" data-dom-key="activity-filters" role="group" aria-label="Filtros do feed de atividade">${filterButtons}</div>
      ${content}
    </div>`
}
