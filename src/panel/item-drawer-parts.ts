import { agentIconFor } from '../data/agent-icons'
import { deterministicAccentFor } from '../data/bot-registry'
import { formatDrawerFooterStamps, formatInlinePlain, renderDescriptionHtml, renderDoneCriteriaNumbered, renderNextStepFlow, resolveDescriptionOrigin, splitDoneCriteria } from '../data/drawer-text'
import type { ExecutionGraph, ExecutionGraphNode } from '../data/execution-graph'
import { translateUiTextToEnglish, type PanelStrings } from '../data/i18n'
import {
  findBotByIdentity,
  resolveItemParticipants,
  synthesizeItemParticipantSource,
  type ItemParticipantBot,
  type ItemParticipantRole
} from '../data/item-flow'
import { insightWorkerDisplay, insightWorkerMetaHtml } from '../data/item-insights-view'
import type { PrChecksDisplay } from '../data/pr-ci-filters'
import { friendlyDispatchLabel, technicalIdCopyTitle, type WorkerOrdinalIndex } from '../data/subcard-view'
import { formatDispatchDuration, formatDurationCoarse, formatItemCacheHitLabel, formatItemDuration, formatTokenCount, formatTokenUsageBreakdown, formatTokenUsageInline, formatCostUsdApprox, hasTokenUsage, itemCacheHitSummary, itemCostUsd, itemExecutionElapsedMs, itemExecutionStartedAtMs, itemQueueWaitMs, itemTelemetryState, summarizeDispatchDurations } from '../data/usage-format'
import { DEFAULT_ROUND_BARS, cacheHitRate, contextTier, contextTierLabel, effectiveContextCap, formatContextPercent, formatRoundCount, formatRoundToken, formatSeriesSummary, formatTokenUsageWithCache } from '../data/usage-rounds'
import { classifyEffort, engineLabel, formatBrasiliaDateTime, formatBrasiliaHourMinute, formatBrasiliaShortDateTime, formatUtcTimesToBrasilia, isValidTimestampMs, normalizeStatusKey, resolveExecutionModel, shortModelDisplayName, shortModelName, taskStatusLabel, translatePrChecks, workerAttentionKind, workerStateLabel, workerStateTone } from '../data/view-helpers'
import { type AvatarSource, type BotNode, type DelegatedSessionUsage, type DispatchUsage, type ItemInsightHandoff, type ItemInsightWorker, type ItemInsights, type ItemTimelineNode, type ItemUsage, type TaskFlowItem, type TokenUsageSummary } from '../types'
import { cacheHitPillHtml, dispatchUsageHtml, roundBarsHtml, type RoundDetailContext } from './charts'
import { buildDrawerExecutionGraph, renderExecutionGraphBlockHtml } from './execution-graph'
import { activePanelLocale, assetUrl, avatarHtml, botEngineName, currentDrawerItemKey, currentWorkerOrdinalIndexForItem, engineIconTag, esc, modelStatusHint, panelStrings, realBotModelText, relativeNow, statusPill } from './shared'
import { isTerminalItemStatus, panelState, resolveS5BotAvatar } from './state'
import { relativeAgo } from './time-format'
import { findActiveWorkerForDispatch } from './worker-lookup'

export type InspectorIconName =
  | 'status'
  | 'stage'
  | 'owner'
  | 'pr'
  | 'dispatch'
  | 'worker'
  | 'chat'
  | 'issue'
  | 'clock'
  | 'tokens'
  | 'file'
  | 'target'
  | 'external'
  | 'flow'

export const INSPECTOR_ICONS: Record<InspectorIconName, string> = {
  status: '<path d="M2 8h3l1.5-3 2 6L10 8h4"/>',
  stage: '<path d="M4 14V2.5"/><path d="M4 3h7l-1.5 2.5L11 8H4"/>',
  owner:
    '<circle cx="8" cy="5.5" r="2.5"/><path d="M3.5 13.5c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4"/>',
  pr: '<circle cx="4.5" cy="4" r="1.5"/><circle cx="4.5" cy="12" r="1.5"/><circle cx="11.5" cy="6" r="1.5"/><path d="M4.5 5.5v5M11.5 7.5c0 2-1.5 3-4 3H6"/>',
  dispatch: '<path d="M3 4.5 5.5 7 3 9.5"/><path d="M8 10.5h5"/>',
  worker: '<path d="M3 8.5 6 11.5 13 4.5"/>',
  chat: '<path d="M3 3.5h10v7H8l-3 2.5v-2.5H3z"/>',
  issue:
    '<circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/>',
  clock: '<circle cx="8" cy="8" r="5.5"/><path d="M8 4.5V8l2.5 1.5"/>',
  tokens: '<ellipse cx="8" cy="5" rx="4.5" ry="2.2"/><path d="M3.5 5v3c0 1.2 2 2.2 4.5 2.2s4.5-1 4.5-2.2V5"/><path d="M3.5 8v3c0 1.2 2 2.2 4.5 2.2s4.5-1 4.5-2.2V8"/>',
  file: '<path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3"/>',
  target: '<circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="2.5"/>',
  external: '<path d="M6.5 3.5h-3v9h9v-3"/><path d="M9 3.5h4v4M13 3.5 7.5 9"/>',
  flow: '<path d="M2.5 5h8.5"/><path d="M9 3l2 2-2 2"/><path d="M13.5 11H5"/><path d="M7 9l-2 2 2 2"/>'
}

export function inspectorIcon(name: InspectorIconName): string {
  return `<span class="drawer-meta-icon" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${INSPECTOR_ICONS[name]}</svg></span>`
}

/**
 * Avatar do bot no Drawer: cache S5 (`assets:bots`) por id/nome vence; depois o
 * fallback real do snapshot/objeto; sem imagem real, cai para as iniciais.
 */
export function drawerBotAvatar(
  botId: string | undefined,
  botName: string | undefined,
  fallback?: AvatarSource | null
): AvatarSource {
  const cached = resolveS5BotAvatar(botId, botName)
  if (cached) return cached
  const fallbackSrc = typeof fallback?.src === 'string' ? fallback.src.trim() : ''
  if (fallbackSrc) {
    return {
      kind: fallback?.kind ?? (fallbackSrc.startsWith('data:') ? 'data' : 'asset'),
      src: fallbackSrc
    }
  }
  return { kind: 'fallback', src: null }
}

/** Hidrata os avatares do snapshot aberto a partir do cache S5 já carregado. */
export function hydrateDrawerSnapshotAvatars(): void {
  const snapshot = panelState.snapshot
  if (!snapshot?.bots?.length) return
  for (const bot of snapshot.bots) {
    const cached = resolveS5BotAvatar(bot.id, bot.name)
    if (cached && bot.avatar?.src !== cached.src) bot.avatar = cached
  }
}

export interface DrawerMetaCellOptions {
  className?: string
  title?: string
  heading?: string
  badgeHtml?: string
}

/** Célula compacta do grid de metadados do Drawer (substitui a tabela verbosa antiga). */
export function prChecksTerm(rawChecks: string | undefined, str: PanelStrings): string {
  const key = (rawChecks ?? '').trim().toLowerCase()
  if (key === 'queued') return str.prChecksQueued
  if (key === 'in_progress' || key === 'running') return str.prChecksRunning
  if (key === 'cancelled' || key === 'canceled') return str.prChecksCancelled
  if (key === 'skipped') return str.prChecksSkipped
  if (key === 'neutral') return str.prChecksNeutral
  if (key === 'success' || key === 'succeeded' || key === 'passed' || key === 'passing') {
    return str.prChecksPassed
  }
  if (
    key === 'failure' ||
    key === 'failed' ||
    key === 'failing' ||
    key === 'error' ||
    key === 'timed_out' ||
    key === 'action_required'
  ) {
    return str.prChecksFailed
  }
  if (key === 'pending') return str.prChecksPending
  return translatePrChecks(rawChecks) || str.prChecksPending
}

export function drawerPrChecksPillHtml(display: PrChecksDisplay, str: PanelStrings): string {
  if (display.health === 'passed') {
    return `<span class="ci-pill is-passing" data-ci-health="passed" data-ci-normalized="${display.normalizedPending ? '1' : '0'}" title="${esc(str.prCiApproved)}">✓ ${esc(str.prCiApproved)}</span>`
  }
  if (display.health === 'failing') {
    const term = prChecksTerm(display.rawChecks, str)
    return `<span class="ci-pill is-failing" data-ci-health="failing" title="${esc(`checks: ${term}`)}">✗ checks: ${esc(term)}</span>`
  }
  if (display.health === 'pending') {
    const term = prChecksTerm(display.rawChecks, str)
    return `<span class="ci-pill is-pending" data-ci-health="pending" title="${esc(`checks: ${term}`)}">… checks: ${esc(term)}</span>`
  }
  return ''
}

export function drawerMetaCell(
  name: InspectorIconName,
  label: string,
  value: string,
  options: DrawerMetaCellOptions = {}
): string {
  const className = options.className ? ` ${options.className}` : ''
  const heading = options.heading ?? label
  return `<div class="drawer-meta-cell${className}" data-dom-key="prop:${esc(name)}:${esc(label)}" role="group"${options.title ? ` title="${esc(options.title)}"` : ''}><div class="drawer-meta-head">${inspectorIcon(name)}<span class="drawer-meta-label">${esc(heading)}</span>${options.badgeHtml ?? ''}</div><div class="drawer-meta-value">${value}</div></div>`
}

export type DrawerStageIndex = 1 | 2 | 3 | 4
export type DrawerStageStepState = 'done' | 'current' | 'pending'

/**
 * Estágio real do item no stepper compacto de 4 estágios:
 * 1·Aberto → 2·Execução → 3·Revisão → 4·Concluído. Item concluído sempre chega em 4/4.
 */
export function drawerStageIndex(
  item: Pick<TaskFlowItem, 'status' | 'currentStage'>
): DrawerStageIndex {
  const status = normalizeStatusKey(item.status)
  if (status === 'done' || status === 'cancelled' || status === 'completed') return 4
  if (status === 'reviewing' || status === 'needs-you') return 3
  const stage = String(item.currentStage ?? '')
  if (stage === 'auditor' || stage === 'integration' || stage === 'release' || stage === 'human-gate') {
    return 3
  }
  if (stage === 'spec') return status === 'planned' || status === 'waiting' ? 1 : 2
  if (stage === 'autor' || stage === 'review-local') return 2
  if (status === 'planned') return 1
  return 2
}

export function drawerStageDoneStepCount(item: Pick<TaskFlowItem, 'status' | 'currentStage'>): number {
  const active = drawerStageIndex(item)
  return normalizeStatusKey(item.status) === 'done' ? 4 : active
}

export function drawerStageStepState(
  item: Pick<TaskFlowItem, 'status' | 'currentStage'>,
  index: DrawerStageIndex
): DrawerStageStepState {
  const active = drawerStageIndex(item)
  if (normalizeStatusKey(item.status) === 'done') return 'done'
  if (index < active) return 'done'
  if (index === active) return 'current'
  return 'pending'
}

export function drawerStageStepperHtml(
  item: Pick<TaskFlowItem, 'status' | 'currentStage'>,
  str: PanelStrings
): string {
  const steps: Array<{ index: DrawerStageIndex; label: string }> = [
    { index: 1, label: str.drawerStageOpen },
    { index: 2, label: str.drawerStageExecution },
    { index: 3, label: str.drawerStageReview },
    { index: 4, label: str.drawerStageDone }
  ]
  const active = drawerStageIndex(item)
  const doneAll = normalizeStatusKey(item.status) === 'done'
  const stateLabel: Record<DrawerStageStepState, string> = {
    done: str.stepStateDone,
    current: str.stepStateCurrent,
    pending: str.stepStatePending
  }
  const rendered = steps
    .map((step) => {
      const state = drawerStageStepState(item, step.index)
      const title = `${step.label} · ${stateLabel[state]}`
      return `<span class="drawer-stage-step is-${state}" data-drawer-step="${step.index}" data-drawer-step-state="${state}"${state === 'current' ? ' aria-current="step"' : ''} title="${esc(title)}">${esc(step.label)}</span>`
    })
    .join('<span class="drawer-stage-arrow" aria-hidden="true">→</span>')
  const activeLabel = steps[active - 1]?.label ?? str.drawerStageExecution
  const ariaLabel = doneAll
    ? `${str.drawerStageStepperLabel}: ${activeLabel} (4/4)`
    : `${str.drawerStageStepperLabel}: ${activeLabel} (${active}/4)`
  return `<div class="drawer-stage-stepper" data-dom-key="drawer-stage-stepper" data-drawer-stepper="1" data-flow-stage="${esc(item.currentStage)}" data-drawer-active-step="${active}" data-drawer-progress="${doneAll ? '4/4' : `${active}/4`}" role="list" aria-label="${esc(ariaLabel)}" title="${esc(ariaLabel)}">${rendered}</div>`
}

export function participantRoleLabel(role: ItemParticipantRole, str: PanelStrings): string {
  if (role === 'owner') return str.participantRoleOwner
  if (role === 'executor') return str.participantRoleExecutor
  if (role === 'validator') return str.participantRoleValidator
  return str.participantRoleParticipant
}

export function participantsTooltip(
  participants: readonly ItemParticipantBot[],
  str: PanelStrings
): string {
  return participants
    .map((participant) => `${participant.botName} (${participantRoleLabel(participant.role, str)})`)
    .join(' · ')
}

export function participantChipTitle(
  participant: ItemParticipantBot,
  str: PanelStrings,
  ownerBot?: BotNode
): string {
  const roleLabel = participantRoleLabel(participant.role, str)
  const parts = [`${participant.botName} (${roleLabel})`]
  if (participant.isOwner && ownerBot) {
    parts.push(`Motor ${botEngineName(ownerBot)}`)
    const model = (ownerBot.modelLabel ?? '').trim() || realBotModelText(ownerBot) || ''
    if (model) parts.push(`Modelo ${model}`)
  }
  if (participant.chatId) parts.push(`chat ${participant.chatId}`)
  return parts.join(' · ')
}

export function drawerParticipantChipHtml(
  participant: ItemParticipantBot,
  str: PanelStrings,
  ownerBot?: BotNode
): string {
  const title = participantChipTitle(participant, str, ownerBot)
  const key = participant.botId || participant.botName
  const avatar = drawerBotAvatar(
    participant.botId || undefined,
    participant.botName || undefined,
    participant.matched ? participant.avatar : undefined
  )
  const inner = `${avatarHtml(avatar, participant.accentHex, participant.botName, 'xs')}<span class="drawer-flow-name">${esc(participant.botName)}</span>`
  if (participant.chatId && participant.botId) {
    return `<button type="button" class="drawer-flow-bot drawer-participant drawer-participant-link is-${participant.role}" data-dom-key="participant:${esc(key)}" data-participant-role="${participant.role}" data-participant-tone="${participant.tone}" data-open-bot="${esc(participant.botId)}" data-bot-name="${esc(participant.botName)}" data-bot-folder="${esc(participant.folder ?? '')}" data-chat-id="${esc(participant.chatId)}"${participant.hostId ? ` data-host-id="${esc(participant.hostId)}"` : ''} title="${esc(title)}">${inner}</button>`
  }
  return `<span class="drawer-flow-bot drawer-participant is-${participant.role}" data-dom-key="participant:${esc(key)}" data-participant-role="${participant.role}" data-participant-tone="${participant.tone}" title="${esc(title)}">${inner}</span>`
}

export function drawerParticipantsFor(
  item: TaskFlowItem,
  insights?: ItemInsights
): ItemParticipantBot[] {
  const participants = resolveItemParticipants(
    synthesizeItemParticipantSource(item, insights?.handoffs ?? []),
    panelState.snapshot?.bots ?? [],
    panelState.snapshot?.sessionBots ?? null
  )
  return participants.map((participant) => ({
    ...participant,
    avatar: drawerBotAvatar(
      participant.botId || undefined,
      participant.botName || undefined,
      participant.matched ? participant.avatar : undefined
    )
  }))
}

export function drawerParticipantsHtml(
  item: TaskFlowItem,
  ownerBot: BotNode | undefined,
  str: PanelStrings,
  ownerHtml = '',
  sessionHtml = '',
  insights?: ItemInsights
): string {
  const participants = drawerParticipantsFor(item, insights)
  const tooltip = participantsTooltip(participants, str)
  const compact = participants.length >= 4
  const chain =
    participants.length > 0
      ? participants
          .map((participant, index) => {
            const key = participant.botId || participant.botName
            const ownerTitle = participantChipTitle(participant, str, ownerBot)
            const canOpenOwner = participant.chatId && participant.botId && ownerBot && ownerHtml
            const avatar = drawerBotAvatar(
              participant.botId || undefined,
              participant.botName || undefined,
              participant.matched ? participant.avatar : undefined
            )
            const ownerInner = `${avatarHtml(avatar, participant.accentHex, participant.botName, 'xs')}<span class="drawer-flow-name">${esc(participant.botName)}</span>`
            const chip =
              participant.isOwner && ownerBot && ownerHtml
                ? canOpenOwner
                  ? `<button type="button" class="drawer-participant drawer-participant-owner is-owner drawer-participant-link" data-dom-key="participant:${esc(key)}" data-participant-role="owner" data-participant-tone="${participant.tone}" data-open-bot="${esc(participant.botId)}" data-bot-name="${esc(participant.botName)}" data-bot-folder="${esc(participant.folder ?? ownerBot.folder ?? '')}" data-chat-id="${esc(participant.chatId)}"${participant.hostId ? ` data-host-id="${esc(participant.hostId)}"` : ''} title="${esc(ownerTitle)}">${ownerInner}</button>`
                  : `<span class="drawer-participant drawer-participant-owner is-owner" data-dom-key="participant:${esc(key)}" data-participant-role="owner" data-participant-tone="${participant.tone}" title="${esc(ownerTitle)}">${ownerInner}</span>`
                : drawerParticipantChipHtml(participant, str, ownerBot)
            if (compact) return chip
            const arrow =
              index < participants.length - 1
                ? '<span class="next-arrow drawer-participant-arrow" aria-hidden="true">→</span>'
                : ''
            return `<span class="drawer-participant-step" data-dom-key="participant-step:${esc(key)}">${chip}${arrow}</span>`
          })
          .join('')
      : ownerHtml
  void sessionHtml
  const className = `drawer-flow drawer-participants${compact ? ' drawer-participants-compact' : ''}`
  return `<span class="${className}" data-dom-key="drawer-participants" data-participant-count="${participants.length}" data-participants-layout="${compact ? 'compact' : 'chain'}"${tooltip ? ` title="${esc(`${str.drawerParticipantsLabel}: ${tooltip}`)}"` : ''}>${chain || '<span class="muted">—</span>'}</span>`
}

export function descriptionOrigin(item: TaskFlowItem): { requester?: string; via?: string } {
  return resolveDescriptionOrigin(item.originRequester, item.originVia, item.ownerBotName)
}

export function descriptionHeading(item: TaskFlowItem): string {
  const { requester } = descriptionOrigin(item)
  if (requester) return `Descrição · Pedido de ${requester}`
  if (item.originDirect) return 'Descrição · Pedido direto'
  return 'Descrição'
}

export function descriptionOriginBadge(item: TaskFlowItem): string {
  const { via } = descriptionOrigin(item)
  if (!via) return ''
  return `<span class="pill desc-origin" title="Delegado via ${esc(via)}">↗ Via ${esc(via)}</span>`
}

export function descriptionBlock(
  description?: string,
  heading = 'Descrição',
  originBadge = '',
  expanded = false
): string {
  if (!description) return ''
  const previewText = formatInlinePlain(description)
  const long = description.length > 180
  const head = `<div class="desc-head"><span class="k">${esc(heading)}</span>${originBadge}</div>`
  if (!long) {
    return `<div class="block desc-block" data-dom-key="drawer-description">${head}<div class="desc-full desc-short">${renderDescriptionHtml(description)}</div></div>`
  }
  const body = expanded
    ? `<div class="desc-full">${renderDescriptionHtml(description)}</div>`
    : `<p class="desc-preview" title="${esc(previewText)}">${esc(previewText)}</p>`
  const toggle = `<button type="button" class="desc-toggle" data-toggle-description="1" aria-expanded="${expanded ? 'true' : 'false'}" title="${esc(previewText)}">${expanded ? 'Recolher descrição ▴' : 'Ver descrição completa ▾'}</button>`
  return `<div class="block desc-block" data-dom-key="drawer-description">${head}${body}${toggle}</div>`
}

export function originBadgeHtml(item: TaskFlowItem): string {
  if (item.originRequester) {
    const via =
      item.originVia && item.originVia.toLowerCase() !== item.originRequester.toLowerCase()
        ? ` via ${esc(item.originVia)}`
        : ''
    return `<span class="pill drawer-badge origin" title="Origem: ${esc(item.originLabel ?? `Pedido de ${item.originRequester}`)}">👤 Pedido de ${esc(item.originRequester)}${via}</span>`
  }
  if (item.originDirect) {
    const via = item.originVia ? ` via ${esc(item.originVia)}` : ''
    return `<span class="pill drawer-badge origin" title="Origem: ${esc(item.originLabel ?? 'Pedido direto')}">👤 Pedido direto${via}</span>`
  }
  if (item.originVia) {
    return `<span class="pill drawer-badge origin" title="Origem: Via ${esc(item.originVia)}">↗ Via ${esc(item.originVia)}</span>`
  }
  return ''
}

export function ownerDisplayHtml(item: TaskFlowItem, bot: BotNode | undefined): string {
  if (!bot) return esc(item.ownerBotName)
  const rawEngine = (bot.rawAgent ?? '').trim()
  const engineBadge = rawEngine
    ? `${engineIconTag(rawEngine)}${esc(engineLabel(rawEngine))}`
    : `${engineIconTag(bot.agent)}${esc(engineLabel(bot.agent))}`
  const modelText = realBotModelText(bot)
  const effort = classifyEffort(bot.effort)
  const title = modelText
    ? `Motor ${botEngineName(bot)} · ${bot.modelLabel}${effort ? ` · esforço: ${effort.text}` : ''} · ${modelStatusHint(bot.modelStatus)}`
    : `Motor ${botEngineName(bot)} · ${modelStatusHint(bot.modelStatus)}`
  const cls = bot.agent === 'antigravity' ? 'ag' : bot.agent === 'opencode' ? 'oc' : 'other'
  const modelHtml = modelText
    ? `<div class="owner-model is-default" title="${esc(`Modelo real: ${bot.modelLabel}${effort ? ` · esforço: ${effort.text}` : ''}`)}">${esc(modelText)}</div>`
    : ''
  const avatar = drawerBotAvatar(bot.id, bot.name, bot.avatar)
  return `<span class="owner-chip">${avatarHtml(avatar, bot.accentHex, bot.name, 'xs')}<span class="owner-ident"><span class="owner-name" title="${esc(bot.fullRoleLabel ?? bot.roleLabel)}">${esc(item.ownerBotName)}</span>${modelHtml}</span><span class="pill owner-engine ${cls}" title="${esc(title)}">${engineBadge}</span></span>`
}

export function sessionValueHtml(item: TaskFlowItem): string {
  const chatId = item.chatId ?? ''
  if (!chatId) return ''
  const title = (item.chatTitle ?? '').trim()
  const fallbackLabel = item.chatIsHome !== false ? 'Home Chat' : 'Chat dedicado'
  const friendly = title || fallbackLabel
  const label = friendly.startsWith('💬') ? friendly : `💬 ${friendly}`
  const shortId = chatId.length > 8 ? chatId.slice(0, 8) : chatId
  return `<span class="session-name" title="${esc(label)}">${esc(label)}</span><button type="button" class="chip-copy session-copy" data-copy-text="${esc(chatId)}" title="Copiar ID completo: ${esc(chatId)}">${esc(shortId)} ⎘</button>`
}

/** Ícone do nó do Grafo: usa o ícone real vindo do worker quando presente. */
export function timelineAgentIcon(node: Pick<ItemTimelineNode, 'agent' | 'agentIconSrc'>): string | null {
  if (node.agentIconSrc) return node.agentIconSrc
  return agentIconFor(node.agent ?? undefined)
}

export function latestDispatchIdOf(item: TaskFlowItem): string {
  const last = item.linkedDispatches[item.linkedDispatches.length - 1]
  if (last) return last
  const workerNodes = (item.timelineNodes ?? []).filter(
    (node) => node.kind === 'worker' && node.dispatchId
  )
  return workerNodes[workerNodes.length - 1]?.dispatchId ?? ''
}

export function drawerExecutionState(
  node: ItemTimelineNode | undefined,
  failed: boolean,
  workerState?: string | null
): { label: string; tone: string; title: string } {
  const badge = (node?.badge ?? '').trim()
  if (badge === 'Executando') {
    return { label: '● Executando', tone: 'st-work', title: 'Estado do worker: Executando' }
  }
  if (badge === 'Concluído' || badge === 'Concluido') {
    return { label: 'Concluído', tone: 'st-done', title: 'Estado do worker: Concluído' }
  }
  if (badge === 'Interrompido') {
    return { label: 'Interrompido', tone: 'st-error', title: 'Estado do worker: Interrompido' }
  }
  if (badge === 'Falhou' || badge === 'Erro') {
    return { label: 'Falhou', tone: 'st-error', title: 'Estado do worker: Falhou' }
  }
  // Falha explícita vence um badge genérico de espera (link já liquidado/falho).
  if (failed) return { label: 'Falhou', tone: 'st-error', title: 'Estado do worker: Falhou' }
  if (badge === 'Aguardando') {
    return { label: 'Aguardando', tone: 'st-wait', title: 'Estado do worker: Aguardando' }
  }
  if (!badge && workerState?.trim()) {
    const normalized = workerState.trim().toLowerCase()
    const label = workerStateLabel(workerState)
    return {
      label: normalized === 'working' || normalized === 'running' ? `● ${label}` : label,
      tone: `st-${workerStateTone(workerState)}`,
      title: `Estado do worker: ${label}`
    }
  }
  return {
    label: badge || '—',
    tone: 'st-idle',
    title: badge ? `Estado do worker: ${badge}` : 'Estado do worker desconhecido'
  }
}

export function itemUsageStamps(usage: ItemUsage): string {
  const parts: string[] = []
  if (typeof usage.createdAtMs === 'number' && usage.createdAtMs > 0) {
    parts.push(`criado ${formatBrasiliaShortDateTime(usage.createdAtMs)}`)
  }
  if (typeof usage.closedAtMs === 'number' && usage.closedAtMs > 0) {
    parts.push(`fechado ${formatBrasiliaShortDateTime(usage.closedAtMs)}`)
  }
  return parts.join(' → ')
}

export function drawerTelemetryBadgeHtml(
  usage: ItemUsage | null | undefined,
  str: PanelStrings,
  options: { terminal?: boolean } = {}
): string {
  const state = itemTelemetryState(usage)
  if (state === 'live' && options.terminal) return ''
  if (state === 'live') {
    return `<span class="drawer-telemetry-badge is-live" data-telemetry-badge="live" title="${esc(str.drawerTelemetryLiveTitle)}">${esc(str.drawerTelemetryLive)}</span>`
  }
  if (state === 'partial') {
    return `<span class="pill usage-partial" data-telemetry-badge="partial" title="${esc(str.drawerTelemetryPartialTitle)}">${esc(str.drawerTelemetryPartial)}</span>`
  }
  return ''
}

export function itemTimeValueHtml(item: TaskFlowItem): string {
  const usage = item.usage
  if (usage && usage.timeStatus !== 'unknown' && typeof usage.createdAtMs === 'number') {
    const now = relativeNow()
    const startedAtMs = itemExecutionStartedAtMs(usage)
    const elapsedMs = itemExecutionElapsedMs(usage, now)
    const queueMs = itemQueueWaitMs(usage)
    const queueHtml =
      queueMs > 0
        ? `<span class="drawer-kpi-sub drawer-time-queue" data-time-queue="1">+ ${esc(formatDurationCoarse(queueMs))} em fila (criado ${esc(formatBrasiliaShortDateTime(usage.createdAtMs))})</span>`
        : ''
    if (usage.timeStatus === 'running') {
      if (startedAtMs !== undefined && elapsedMs !== undefined) {
        const title = `Em execução · desde ${formatBrasiliaDateTime(startedAtMs)} (criado ${formatBrasiliaDateTime(usage.createdAtMs)})`
        return `<span class="drawer-kpi-main"><span class="usage-duration" data-usage-duration="item-running" data-usage-start="${startedAtMs}" title="${esc(title)}">${esc(formatDurationCoarse(elapsedMs))}</span><span class="prop-note">desde ${esc(formatBrasiliaHourMinute(startedAtMs))}</span></span>${queueHtml}`
      }
      const duration = formatItemDuration(usage, now)
      const title = `Em andamento · criado ${formatBrasiliaDateTime(usage.createdAtMs)}`
      const fallbackStart = isValidTimestampMs(usage.createdAtMs) ? usage.createdAtMs : undefined
      const runningAttrs =
        fallbackStart !== undefined
          ? ` data-usage-duration="item-running" data-usage-start="${fallbackStart}"`
          : ''
      return `<span class="drawer-kpi-main"><span class="usage-duration"${runningAttrs} title="${esc(title)}">${esc(duration)}</span><span class="prop-note">criado ${esc(formatBrasiliaShortDateTime(usage.createdAtMs))}</span></span>${queueHtml}`
    }
    if (usage.timeStatus !== 'closed' || typeof usage.closedAtMs !== 'number') {
      return '<span class="muted" title="Sem dado local de fechamento">—</span>'
    }
    const duration =
      startedAtMs !== undefined && elapsedMs !== undefined
        ? formatDurationCoarse(elapsedMs)
        : formatItemDuration(usage, now)
    if (duration === '—') {
      return '<span class="muted" title="Sem dado local de fechamento">—</span>'
    }
    const stamps =
      startedAtMs !== undefined
        ? `desde ${formatBrasiliaHourMinute(startedAtMs)} → fechado ${formatBrasiliaShortDateTime(usage.closedAtMs)}`
        : itemUsageStamps(usage)
    return `<span class="drawer-kpi-main"><span class="usage-duration" title="${esc(`Finalizado · ${stamps}`)}">${esc(duration)}</span></span>${stamps ? `<span class="drawer-kpi-sub">${esc(stamps)}</span>` : ''}${queueHtml}`
  }
  if (item.status === 'done' && typeof item.createdAtMs === 'number' && isValidTimestampMs(item.createdAtMs)) {
    const end =
      typeof item.closedAtMs === 'number' && isValidTimestampMs(item.closedAtMs)
        ? item.closedAtMs
        : typeof item.updatedAtMs === 'number' && isValidTimestampMs(item.updatedAtMs)
          ? item.updatedAtMs
          : undefined
    if (end !== undefined && end >= item.createdAtMs) {
      const stamps = `criado ${formatBrasiliaShortDateTime(item.createdAtMs)} → fechado ${formatBrasiliaShortDateTime(end)}`
      return `<span class="drawer-kpi-main"><span class="usage-duration" title="${esc(`Finalizado · ${stamps}`)}">${esc(formatDurationCoarse(end - item.createdAtMs))}</span></span><span class="drawer-kpi-sub">${esc(stamps)}</span>`
    }
  }
  return '<span class="muted" title="Sem dado local de criação/fechamento">—</span>'
}

export function usageCacheVisibleNote(
  tokens: TokenUsageSummary,
  options: { omitCacheRead?: boolean } = {}
): string {
  const locale = activePanelLocale()
  const parts: string[] = []
  if (!options.omitCacheRead && Number.isFinite(tokens.cacheRead) && tokens.cacheRead > 0) {
    parts.push(
      `${locale === 'en' ? 'cache read' : 'cache lido'} ${formatTokenCount(tokens.cacheRead)}`
    )
  }
  if (Number.isFinite(tokens.cacheWrite) && tokens.cacheWrite > 0) {
    parts.push(
      `${locale === 'en' ? 'cache written' : 'cache escrito'} ${formatTokenCount(tokens.cacheWrite)}`
    )
  }
  return parts.join(' · ')
}

export function itemTokensValueHtml(item: TaskFlowItem): string {
  const usage = item.usage
  const tokens = usage?.tokens
  if (!usage || !tokens || !hasTokenUsage(tokens)) {
    return '<span class="muted" title="Sem tokens locais para este item">—</span>'
  }
  const titleParts = [formatTokenUsageBreakdown(tokens)]
  if (usage.principal?.chatId) titleParts.push(`bot principal: chat ${usage.principal.chatId}`)
  if (usage.principal?.tokens && hasTokenUsage(usage.principal.tokens)) {
    titleParts.push(`bot principal: ${formatTokenUsageInline(usage.principal.tokens)}`)
  }
  const handoffCount = Array.isArray(usage.delegatedSessions)
    ? usage.delegatedSessions.length
    : 0
  if (handoffCount > 0) {
    titleParts.push(`${handoffCount} sessão(ões) de handoff incluída(s) no total, sem duplicação`)
  }
  const cacheHitLabel = formatItemCacheHitLabel(
    itemCacheHitSummary(tokens),
    activePanelLocale()
  )
  const cacheNote = usageCacheVisibleNote(tokens, { omitCacheRead: Boolean(cacheHitLabel) })
  const costLabel = formatCostUsdApprox(itemCostUsd(usage))
  const tokenSeparator = '<span class="exec-token-sep" aria-hidden="true"> · </span>'
  const tokenSegments = [
    `<span class="exec-token-seg">${esc(`↑ ${formatTokenCount(tokens.input)}`)}</span>`,
    `<span class="exec-token-seg">${esc(`↓ ${formatTokenCount(tokens.output)}`)}</span>`
  ].join(tokenSeparator)
  const mainParts = [
    `<span class="exec-tokens" title="${esc(titleParts.join(' · '))}">${tokenSegments}</span>`
  ]
  if (costLabel) {
    mainParts.push(
      `<span class="drawer-cost" title="${esc(`Custo estimado do item: ${costLabel}`)}">${esc(costLabel)}</span>`
    )
  }
  const subParts: string[] = []
  if (cacheHitLabel) {
    subParts.push(
      `<span class="prop-note item-cache-hit" title="${esc(cacheHitLabel)}">${esc(cacheHitLabel)}</span>`
    )
  }
  if (cacheNote) subParts.push(`<span class="prop-note">${esc(cacheNote)}</span>`)
  return `<span class="drawer-kpi-main">${mainParts.join('')}</span>${subParts.length > 0 ? `<span class="drawer-kpi-sub">${subParts.join('')}</span>` : ''}`
}

export function drawerUsageSummaryHtml(item: TaskFlowItem): string {
  const dispatches = item.usage?.dispatches
  if (!dispatches) return ''
  const summary = summarizeDispatchDurations(Object.values(dispatches))
  const total = summary.completedCount + summary.runningCount + summary.noEndCount
  if (total === 0) return ''
  const parts: string[] = [`${total} worker(s)`]
  if (summary.completedCount > 0) {
    parts.push(
      `${summary.completedCount} concluído(s) (${formatDurationCoarse(summary.completedMs)} somados)`
    )
  }
  if (summary.runningCount > 0) parts.push(`${summary.runningCount} em andamento (parcial)`)
  if (summary.noEndCount > 0) {
    parts.push(`${summary.noEndCount} sem fim registrado (não soma tempo)`)
  }
  return `<div class="exec-summary" title="A soma dos workers é exibida separada do tempo total do item">${esc(parts.join(' · '))}</div>`
}

function drawerRoundDetailContext(
  scopeKey: string,
  providerSource: unknown,
  sessionId: unknown
): RoundDetailContext {
  const raw = String(providerSource ?? '').toLowerCase()
  const provider: 'opencode' | 'antigravity' =
    raw.includes('antigravity') || raw.includes('gemini') ? 'antigravity' : 'opencode'
  return { provider, sessionId: String(sessionId ?? '').trim(), scopeKey }
}

export function drawerPrincipalRowHtml(item: TaskFlowItem, ownerBot: BotNode | undefined): string {
  const usage = item.usage
  const principal = usage?.principal
  if (!usage || !principal) return ''
  const tokens = principal.tokens
  const series =
    principal.rounds && principal.rounds.total > 0 && principal.rounds.rounds.length > 0
      ? principal.rounds
      : undefined
  const principalCap = effectiveContextCap(
    principal.modelContextLimit ??
      (typeof ownerBot?.modelContextLimit === 'number' &&
      Number.isFinite(ownerBot.modelContextLimit) &&
      ownerBot.modelContextLimit > 0
        ? ownerBot.modelContextLimit
        : undefined)
  )
  const countLabel = series ? ` · ${formatRoundCount(series.total)}` : ''
  const tokensHtml =
    tokens && hasTokenUsage(tokens)
      ? `<span class="exec-tokens" title="${esc(`Tokens do bot principal na janela do item: ${formatTokenUsageBreakdown(tokens)}`)}">${esc(`${formatTokenUsageWithCache(tokens)}${countLabel}`)}</span>`
      : '<span class="muted exec-time" title="Sem sessão nativa/tokens do bot principal nesta janela">—</span>'
  const cacheHitHtml = series
    ? cacheHitPillHtml(
        cacheHitRate(tokens, {
          roundCount: series.total,
          partial: usage.tokensPartial === true
        }),
        tokens,
        'Cache hit do bot principal na janela do item'
      )
    : ''
  let roundsHtml = ''
  if (series) {
    const medianTier = contextTier(series.medianContext, principalCap)
    const peakTier = contextTier(series.peakContext, principalCap)
    const summary = formatSeriesSummary(series, principalCap)
    const principalRoundDetail = drawerRoundDetailContext(
      `drawer:principal:${item.number}:${principal.chatId ?? ''}`,
      ownerBot?.liveProvider ?? ownerBot?.rawAgent ?? ownerBot?.agent,
      principal.chatId
    )
    const barsHtml = roundBarsHtml(
      series,
      principalCap,
      DEFAULT_ROUND_BARS,
      'worker',
      principalRoundDetail
    )
    roundsHtml = `<span class="exec-rounds" title="${esc(`Contexto por rodada do bot principal: ${summary}`)}">${barsHtml}<span class="rr-stats">mediana <b class="ctx-text-${medianTier}">${esc(formatRoundToken(series.medianContext))}</b> · pico <b class="ctx-text-${peakTier}">${esc(formatRoundToken(series.peakContext))} · ${esc(formatContextPercent(series.peakContext, principalCap))}</b> <span class="rr-badge ctx-tone-${peakTier}">${esc(contextTierLabel(peakTier))}</span></span></span>`
  }
  const start =
    typeof usage.createdAtMs === 'number' ? formatBrasiliaShortDateTime(usage.createdAtMs) : ''
  const end =
    typeof usage.closedAtMs === 'number'
      ? formatBrasiliaShortDateTime(usage.closedAtMs)
      : 'agora'
  const windowLabel = start ? `${start} → ${end}` : ''
  const chatId = principal.chatId ?? ''
  const shortChat = chatId.length > 8 ? chatId.slice(0, 8) : chatId
  const ownerName = ownerBot?.name ?? item.ownerBotName
  const principalBotId = ownerBot?.id ?? item.ownerBotId
  const principalBotFolder = ownerBot?.folder ?? ''
  const principalHostId = ownerBot?.hostId ?? item.linkedWorkspaceHostId
  const principalChatButton = chatId
    ? `<button type="button" class="mini-btn exec-open" data-open-bot="${esc(principalBotId)}" data-bot-name="${esc(ownerName)}" data-bot-folder="${esc(principalBotFolder)}" data-chat-id="${esc(chatId)}"${principalHostId ? ` data-host-id="${esc(principalHostId)}"` : ''} title="Abrir chat ${esc(chatId)} de ${esc(ownerName)} no Orca">Abrir chat ↗</button>`
    : ''
  return `<div class="exec-row exec-principal" data-dom-key="principal:${esc(item.number)}">
    <span class="exec-icon-slot" title="Bot principal que tocou o item"><span class="exec-bot-dot" aria-hidden="true"></span></span>
    <span class="exec-principal-name" title="Bot principal · ${esc(ownerName)}">Bot principal · ${esc(ownerName)}</span>
    <span class="exec-sub" title="${esc(chatId ? `Chat ${chatId}` : 'Chat sem sessão nativa')}">${chatId ? `chat ${esc(shortChat)}` : 'chat sem sessão'}</span>
    <span class="exec-actions">${principalChatButton}</span>
    <span class="exec-usage">${tokensHtml}${cacheHitHtml}${roundsHtml}${windowLabel ? `<span class="exec-window" title="${esc(`Janela do item em BRT: ${start} → ${end}`)}">${esc(windowLabel)}</span>` : ''}</span>
  </div>`
}

export function delegatedSessionBotTarget(sessionId: string): {
  botId: string
  botName: string
  folder: string
  accentHex?: string
  hostId?: string
} | undefined {
  const key = (sessionId ?? '').trim().toLowerCase()
  if (!key) return undefined
  const ref = panelState.snapshot?.sessionBots?.[key]
  const bot = ref ? panelState.snapshot?.bots?.find((candidate) => candidate.id === ref.botId) : undefined
  const botName = (ref?.botName ?? bot?.name ?? '').trim()
  if (!ref?.botId || !botName) return undefined
  const hostId = (bot?.hostId ?? '').trim()
  const accentHex = (bot?.accentHex ?? ref?.accentHex ?? '').trim()
  return {
    botId: ref.botId,
    botName,
    folder: bot?.folder ?? '',
    ...(accentHex ? { accentHex } : {}),
    ...(hostId ? { hostId } : {})
  }
}

export function delegatedSessionBotName(sessionId: string): string | undefined {
  const key = (sessionId ?? '').trim().toLowerCase()
  if (!key) return undefined
  const ref = panelState.snapshot?.sessionBots?.[key]
  const name = (ref?.botName ?? '').trim()
  return name || undefined
}

export function drawerDelegatedSessionRow(
  session: DelegatedSessionUsage,
  item: TaskFlowItem,
  now: number,
  ownerBot?: BotNode
): string {
  const sessionId = (session.sessionId ?? '').trim()
  const shortId = sessionId.length > 8 ? sessionId.slice(0, 8) : sessionId
  const botName = delegatedSessionBotName(sessionId)
  const label = botName ? `Handoff · ${botName}` : 'Handoff'
  const depth = typeof session.depth === 'number' && session.depth > 1 ? `nível ${session.depth}` : ''
  const subject = (session.subject ?? '').trim()
  const modelLabel = (session.modelLabel ?? session.model ?? '').trim()
  const resolvedModel = resolveExecutionModel(
    modelLabel ? [{ modelLabel, modelStatus: 'standard' }] : []
  )
  const modelShort = resolvedModel.label
    ? shortModelDisplayName(resolvedModel.label) || shortModelName(resolvedModel.short)
    : ''
  const tokens = session.tokens
  const series =
    session.rounds && session.rounds.total > 0 && session.rounds.rounds.length > 0
      ? session.rounds
      : undefined
  const sessionCap = effectiveContextCap(
    session.modelContextLimit ??
      (typeof ownerBot?.modelContextLimit === 'number' &&
      Number.isFinite(ownerBot.modelContextLimit) &&
      ownerBot.modelContextLimit > 0
        ? ownerBot.modelContextLimit
        : undefined)
  )
  const countLabel = series ? ` · ${formatRoundCount(series.total)}` : ''
  const tokensHtml =
    tokens && hasTokenUsage(tokens)
      ? `<span class="exec-tokens" title="${esc(`Tokens do chat de handoff na janela do item: ${formatTokenUsageBreakdown(tokens)}`)}">${esc(`${formatTokenUsageWithCache(tokens)}${countLabel}`)}</span>`
      : '<span class="muted exec-time" title="Sem tokens locais desta sessão de handoff">—</span>'
  const cacheHitHtml = series
    ? cacheHitPillHtml(
        cacheHitRate(tokens, {
          roundCount: series.total,
          partial: session.tokensPartial === true
        }),
        tokens,
        'Cache hit do chat de handoff na janela do item'
      )
    : ''
  let roundsHtml = ''
  if (series) {
    const medianTier = contextTier(series.medianContext, sessionCap)
    const peakTier = contextTier(series.peakContext, sessionCap)
    const summary = formatSeriesSummary(series, sessionCap)
    const sessionRoundDetail = drawerRoundDetailContext(
      `drawer:handoff:${sessionId}`,
      ownerBot?.liveProvider ?? ownerBot?.rawAgent ?? ownerBot?.agent,
      sessionId
    )
    const sessionBarsHtml = sessionId
      ? roundBarsHtml(series, sessionCap, DEFAULT_ROUND_BARS, 'worker', sessionRoundDetail)
      : roundBarsHtml(series, sessionCap, DEFAULT_ROUND_BARS, 'worker')
    roundsHtml = `<span class="exec-rounds" title="${esc(`Contexto por rodada do chat de handoff: ${summary}`)}">${sessionBarsHtml}<span class="rr-stats">mediana <b class="ctx-text-${medianTier}">${esc(formatRoundToken(series.medianContext))}</b> · pico <b class="ctx-text-${peakTier}">${esc(formatRoundToken(series.peakContext))} · ${esc(formatContextPercent(series.peakContext, sessionCap))}</b> <span class="rr-badge ctx-tone-${peakTier}">${esc(contextTierLabel(peakTier))}</span></span></span>`
  }
  const startMs =
    typeof session.createdAtMs === 'number' ? session.createdAtMs : item.usage?.createdAtMs
  const endMs = typeof item.usage?.closedAtMs === 'number' ? item.usage.closedAtMs : now
  const windowLabel =
    typeof startMs === 'number' && startMs > 0
      ? `${formatBrasiliaShortDateTime(startMs)} → ${formatBrasiliaShortDateTime(endMs)}`
      : ''
  const subParts = [
    session.messageId,
    shortId ? `chat ${shortId}` : '',
    depth
  ].filter(Boolean)
  const subTitle = [subject, session.messageId, sessionId, depth].filter(Boolean).join(' · ')
  const target = delegatedSessionBotTarget(sessionId)
  const targetAvatar = target
    ? avatarHtml(
        drawerBotAvatar(target.botId, target.botName),
        target.accentHex ?? deterministicAccentFor(target.botId || target.botName),
        target.botName,
        'xs'
      )
    : ''
  const iconSlot = targetAvatar
    ? `<span class="exec-icon-slot" title="${esc(depth || 'Chat de handoff delegado')}">${targetAvatar}</span>`
    : `<span class="exec-icon-slot" title="${esc(depth || 'Chat de handoff delegado')}"><span class="exec-bot-dot" aria-hidden="true"></span></span>`
  const chatButton = target
    ? `<button type="button" class="mini-btn exec-open" data-open-bot="${esc(target.botId)}" data-bot-name="${esc(target.botName)}" data-bot-folder="${esc(target.folder)}" data-chat-id="${esc(sessionId)}"${target.hostId ? ` data-host-id="${esc(target.hostId)}"` : ''} title="Abrir chat ${esc(sessionId)} de ${esc(target.botName)} no Orca">Abrir chat ↗</button>`
    : ''
  return `<div class="exec-row exec-principal exec-delegated-session" data-dom-key="delegated:${esc(sessionId)}" data-delegated-session="${esc(sessionId)}" data-delegated-msg="${esc(session.messageId)}">
    ${iconSlot}
    <span class="exec-principal-name" title="${esc(`${label}${subject ? ` · ${subject}` : ''}`)}">${esc(label)}</span>
    <span class="exec-sub" title="${esc(subTitle)}">${esc(subParts.join(' · ') || 'handoff')}</span>
    <span class="pill exec-state st-rev" title="${esc(`Sessão de handoff delegada${subject ? `: ${subject}` : ''}`)}">Handoff</span>
    <span class="exec-actions">${chatButton}</span>
    <span class="exec-usage">${modelShort ? `<span class="exec-window exec-model" title="${esc(`Modelo da sessão: ${resolvedModel.label}`)}">${esc(modelShort)}</span>` : ''}${tokensHtml}${cacheHitHtml}${roundsHtml}${windowLabel ? `<span class="exec-window" title="${esc(`Janela do handoff em BRT: ${windowLabel}`)}">${esc(windowLabel)}</span>` : ''}</span>
  </div>`
}

export function drawerDelegatedSessionsHtml(
  item: TaskFlowItem,
  now: number,
  ownerBot?: BotNode
): string {
  const sessions = item.usage?.delegatedSessions
  if (!Array.isArray(sessions) || sessions.length === 0) return ''
  return sessions
    .map((session) => drawerDelegatedSessionRow(session, item, now, ownerBot))
    .join('')
}

export function drawerExecutionRow(
  node: ItemTimelineNode | undefined,
  dispatchId: string,
  ownerBot: BotNode | undefined,
  now: number,
  failureNode: ItemTimelineNode | undefined,
  dispatchUsage?: DispatchUsage,
  ordinals?: WorkerOrdinalIndex,
  insightWorker?: ItemInsightWorker,
  strings?: PanelStrings,
  nested = false
): string {
  const activeWorker = findActiveWorkerForDispatch(dispatchId, ownerBot)
  const iconSource = node ?? activeWorker
  const iconSrc = iconSource ? timelineAgentIcon(iconSource) : null
  const iconHtml = iconSrc
    ? `<img class="exec-icon" src="${esc(assetUrl(iconSrc))}" alt="" loading="lazy" draggable="false" />`
    : '<span class="exec-icon exec-icon-fallback" title="Motor desconhecido" aria-hidden="true">⚙</span>'
  const failed =
    Boolean(failureNode) ||
    node?.tone === 'failure' ||
    activeWorker?.state === 'failed' ||
    (activeWorker ? workerAttentionKind(activeWorker) === 'error' : false)
  const state =
    node || activeWorker || !insightWorker
      ? drawerExecutionState(node, failed, activeWorker?.state)
      : drawerInsightExecutionState(insightWorker)
  const resolvedModel = resolveExecutionModel([
    { agent: node?.agent, modelLabel: node?.modelLabel, modelStatus: node?.modelStatus },
    {
      agent: activeWorker?.agent,
      modelLabel: activeWorker?.modelLabel,
      modelStatus: activeWorker?.modelStatus
    }
  ])
  const modelLabel = resolvedModel.label
  const modelShort = resolvedModel.label
    ? shortModelDisplayName(resolvedModel.label) || shortModelName(resolvedModel.short)
    : ''
  const workerContextLimit =
    typeof activeWorker?.modelContextLimit === 'number' &&
    Number.isFinite(activeWorker.modelContextLimit) &&
    activeWorker.modelContextLimit > 0
      ? activeWorker.modelContextLimit
      : node?.modelContextLimit ?? dispatchUsage?.modelContextLimit
  const host = node?.host ?? activeWorker?.host ?? ''
  const hostDetail = node?.hostDetail ?? activeWorker?.hostDetail ?? ''
  const timestampMs = node?.timestampMs
  const timeRel = timestampMs ? relativeAgo(timestampMs, now) : ''
  const id = dispatchId || node?.dispatchId || ''
  const baseLabel = friendlyDispatchLabel(id, ordinals)
  const insightDisplay = insightWorker ? insightWorkerDisplay(insightWorker, baseLabel) : null
  const friendlyLabel = insightDisplay?.label || baseLabel
  const stageLabel = insightDisplay?.stageLabel ?? ''
  const taskTitle = insightDisplay?.title ?? ''
  const workerLabelText = stageLabel ? `${friendlyLabel} · ${stageLabel}` : friendlyLabel
  const subParts: string[] = []
  if (taskTitle) subParts.push(esc(taskTitle))
  if (modelShort) subParts.push(esc(modelShort))
  if (host) subParts.push(esc(host))
  if (timestampMs) {
    subParts.push(`<span data-relative-at="${timestampMs}">${esc(timeRel)}</span>`)
  }
  const subTitle = [
    modelLabel ? `Modelo: ${modelLabel}` : '',
    host ? `Host: ${host}${hostDetail ? ` · ${hostDetail}` : ''}` : '',
    timestampMs ? formatBrasiliaDateTime(timestampMs) : ''
  ]
    .filter(Boolean)
    .join(' · ')
  const workspaceId = node?.workspaceId ?? activeWorker?.workspaceId
  const worktreeBranch = node?.worktreeBranch ?? activeWorker?.worktreeBranch ?? ''
  const identityKey = node?.worktreeIdentityKey ?? activeWorker?.worktreeIdentityKey
  const hostId = node?.hostId ?? activeWorker?.hostId
  const workspaceLabel = node?.workspaceLabel ?? activeWorker?.workspaceLabel ?? ''
  const copyTitle = technicalIdCopyTitle(id)
  const executionActive = Boolean(activeWorker)
  const reportOpen =
    Boolean(id) &&
    panelState.openWorkerReport?.dispatchId === id &&
    panelState.openWorkerReport.itemKey === currentDrawerItemKey()
  const showWorktree = Boolean(workspaceId) && executionActive
  const workspaceDetail = [workspaceLabel || workspaceId, worktreeBranch ? `branch: ${worktreeBranch}` : '']
    .filter(Boolean)
    .join(' · ')
  const workspaceOpenTitle = `Abrir worktree da execução no Orca — execução ativa${id ? ` (${id})` : ''}${workspaceDetail ? ` · ${workspaceDetail}` : ''}`
  const openWorkspace = showWorktree
    ? `<button type="button" class="mini-btn exec-open drawer-open-btn" data-open-workspace="${esc(workspaceId)}" data-workspace-branch="${esc(worktreeBranch)}" ${identityKey ? `data-workspace-identity="${esc(identityKey)}"` : ''} ${hostId ? `data-workspace-host="${esc(hostId)}"` : ''} data-open-dispatch="${esc(id)}" data-open-exec-state="active" title="${esc(workspaceOpenTitle)}">Worktree ↗</button>`
    : ''
  const workerDetail = [taskTitle, workspaceDetail].filter(Boolean).join(' · ')
  const workerNameControl =
    executionActive && workspaceId
      ? `<button type="button" class="exec-worker-name exec-worker-open" data-open-workspace="${esc(workspaceId)}" data-workspace-branch="${esc(worktreeBranch)}" ${identityKey ? `data-workspace-identity="${esc(identityKey)}"` : ''} ${hostId ? `data-workspace-host="${esc(hostId)}"` : ''} data-open-dispatch="${esc(id)}" data-open-exec-state="active" title="${esc(`Abrir/focar sessão do ${workerLabelText} no Orca${workerDetail ? ` · ${workerDetail}` : ''}`)}">${esc(workerLabelText)}</button>`
      : `<button type="button" class="exec-worker-name exec-worker-open" data-toggle-worker-report="${esc(id)}" aria-expanded="${reportOpen ? 'true' : 'false'}" title="${esc(`Abrir relatório final do ${workerLabelText}${id ? ` (${id})` : ''}${taskTitle ? ` · ${taskTitle}` : ''}`)}">${esc(workerLabelText)}</button>`
  const failSummary =
    failureNode?.subtitle || failureNode?.reasonSummary || node?.reasonSummary || ''
  const failTitle = failureNode?.title || ''
  const failTitleAttr = [failTitle, failureNode?.reasonRaw].filter(Boolean).join(' · ') || failSummary
  const failHtml = failed
    ? `<div class="exec-fail" title="${esc(failTitleAttr)}">⚠ ${esc(failSummary || failTitle || 'Falha no dispatch')}</div>`
    : ''
  const rawDetails =
    failed && failureNode?.reasonRaw && failureNode.reasonRaw !== failureNode.subtitle
      ? `<details class="exec-raw"><summary title="${esc(failureNode.reasonRaw)}">Mensagem técnica</summary><code title="${esc(failureNode.reasonRaw)}">${esc(failureNode.reasonRaw)}</code></details>`
      : ''
  const dispatchDurationShown =
    Boolean(dispatchUsage) && formatDispatchDuration(dispatchUsage, relativeNow()) !== '—'
  const dispatchPeakShown = Boolean(
    dispatchUsage?.rounds && dispatchUsage.rounds.rounds.length > 0
  )
  const insightMetaHtml =
    insightWorker && strings
      ? insightWorkerMetaHtml(insightWorker, strings, {
          omitModel: Boolean(modelShort),
          omitDuration: dispatchDurationShown,
          omitPeakContext: dispatchPeakShown
        })
      : ''
  const fullTitle = insightDisplay?.fullTitle || node?.title || friendlyLabel
  const rowTitle = [taskTitle, subTitle].filter(Boolean).join(' · ')
  const execSessionId = activeWorker?.chatId ?? activeWorker?.agentSessionId ?? ''
  const dispatchRoundDetail = dispatchUsage && execSessionId
    ? drawerRoundDetailContext(
        `drawer:exec:${id}`,
        activeWorker?.agent ?? node?.agent,
        execSessionId
      )
    : undefined
  return `<div class="exec-row${failed ? ' is-failed' : ''}${nested ? ' is-nested' : ''}" data-dom-key="exec:${esc(id || 'unknown')}" data-exec-dispatch="${esc(id)}"${nested ? ' data-exec-nested="1"' : ''}>
    <span class="exec-icon-slot" title="${esc(engineLabel(node?.agent ?? activeWorker?.agent))}">${iconHtml}</span>
    <span class="exec-id exec-worker-id" title="${esc(fullTitle)}" data-exec-dispatch="${esc(id)}">${workerNameControl}${id ? `<button type="button" class="exec-copy-id" data-copy-dispatch-id="${esc(id)}" title="${esc(copyTitle)}" aria-label="${esc(copyTitle)}">⧉</button>` : ''}</span>
    <span class="exec-sub"${rowTitle ? ` title="${esc(rowTitle)}"` : ''}>${subParts.join(' · ') || '<span class="muted">—</span>'}</span>
    <span class="pill exec-state ${state.tone}" title="${esc(state.title)}">${esc(state.label)}</span>
    <span class="exec-actions">${openWorkspace}</span>
    ${dispatchRoundDetail ? dispatchUsageHtml(dispatchUsage, workerContextLimit, dispatchRoundDetail) : dispatchUsageHtml(dispatchUsage, workerContextLimit)}
    ${insightMetaHtml ? `<span class="exec-usage exec-usage-insights">${insightMetaHtml}</span>` : ''}
    ${failHtml}
    ${rawDetails}
  </div>`
}

export interface ExecutionSectionCounts {
  workers: number
  principal: number
  handoffs: number
}

/** Contagem factual coerente com todos os blocos renderizados (workers, principal e handoffs). */
export function executionCountsLabel(counts: ExecutionSectionCounts): string {
  const parts: string[] = []
  if (counts.workers > 0) parts.push(`Workers (${counts.workers})`)
  if (counts.principal > 0) parts.push(`Bot principal (${counts.principal})`)
  if (counts.handoffs > 0) parts.push(`Handoffs (${counts.handoffs})`)
  return parts.join(' · ')
}

export function executionHeadHtml(counts: ExecutionSectionCounts): string {
  const summary = executionCountsLabel(counts)
  const str = panelStrings(panelState.snapshot)
  const view = panelState.execGraphView === 'list' ? 'list' : 'graph'
  const summaryLabel = str.locale === 'en' ? translateUiTextToEnglish(summary) : summary
  const titleHtml = str.locale === 'en' ? `<span class="k">${esc(str.executionsTitle)}</span>` : '<span class="k">Execuções</span>'
  const countsTitle = str.locale === 'en' ? 'Blocks rendered in this section' : 'Blocos renderizados nesta seção'
  const viewToggle = `<div class="exec-view-toggle" role="group" aria-label="${esc(str.execViewLabel)}"><button type="button" class="exec-view-btn" data-exec-view="graph" aria-pressed="${view === 'graph' ? 'true' : 'false'}" title="${esc(str.execGraphView)}">${esc(str.execGraphView)}</button><button type="button" class="exec-view-btn" data-exec-view="list" aria-pressed="${view === 'list' ? 'true' : 'false'}" title="${esc(str.execListView)}">${esc(str.execListView)}</button></div>`
  return `<div class="exec-head" data-exec-view-active="${view}">${titleHtml}<span class="exec-head-tools">${summary ? `<span class="exec-counts" title="${esc(countsTitle)}">${esc(summaryLabel)}</span>` : ''}${viewToggle}</span></div>`
}

export interface DrawerWorkerEntry {
  dispatchId: string
  node?: ItemTimelineNode
  usage?: DispatchUsage
  insight?: ItemInsightWorker
}

export interface DrawerHandoffTarget {
  botId: string
  botName: string
  displayName: string
  folder: string
  hostId?: string
  avatar: AvatarSource
  accentHex: string
}

export function drawerHandoffTargetBot(handoff: ItemInsightHandoff): DrawerHandoffTarget {
  const botId = (handoff.targetBotId ?? handoff.botId ?? '').trim()
  const botName = (handoff.targetBotName ?? '').trim()
  const matched = findBotByIdentity(panelState.snapshot?.bots ?? [], botId || undefined, botName || undefined)
  const resolvedId = matched?.id ?? botId
  const resolvedName = matched?.name ?? botName
  const folder = matched?.folder ?? (handoff.targetBotFolder ?? '').trim()
  const hostId = matched?.hostId ?? handoff.targetBotHostId ?? handoff.hostId
  const key = resolvedId || resolvedName || handoff.id
  return {
    botId: resolvedId,
    botName: resolvedName,
    displayName: resolvedName || resolvedId,
    folder,
    ...(hostId ? { hostId } : {}),
    avatar: drawerBotAvatar(resolvedId, resolvedName, matched?.avatar),
    accentHex: matched?.accentHex ?? deterministicAccentFor(key)
  }
}

function inspectorNodeRunning(node: ExecutionGraphNode | undefined, item: TaskFlowItem): boolean {
  if (!node || isTerminalItemStatus(item.status)) return false
  if (node.kind === 'worker') {
    return (
      node.inProgress === true ||
      node.statusTone === 'st-work' ||
      /executando|working|running/i.test(node.statusLabel)
    )
  }
  return node.statusTone === 'st-work'
}

function guardInspectorLiveHtml(
  html: string,
  item: TaskFlowItem,
  graph: ExecutionGraph
): string {
  const selectedId = panelState.execGraphSelectedNodeId
  const selectedNode = graph.nodes.find((node) => node.id === selectedId)
  if (inspectorNodeRunning(selectedNode, item)) return html
  return html.replace(
    /<span class="exec-inspector-telemetry is-live"[^>]*>[\s\S]*?<\/span>/g,
    ''
  )
}

export function drawerExecutions(
  item: TaskFlowItem,
  ownerBot: BotNode | undefined,
  insights?: ItemInsights
): string {
  if (panelState.execGraphView !== 'list') {
    const graph = buildDrawerExecutionGraph(item, ownerBot, insights)
    const str = panelStrings(panelState.snapshot)
    const workersCount = graph.nodes.filter((node) => node.kind === 'worker').length
    const handoffsCount = graph.nodes.filter(
      (node) => node.kind !== 'root' && node.kind !== 'worker'
    ).length
    const principalCount = graph.rootId ? 1 : 0
    const graphHtml = renderExecutionGraphBlockHtml({
      item,
      ownerBot,
      graph,
      str,
      headHtml: executionHeadHtml({ workers: workersCount, principal: principalCount, handoffs: handoffsCount })
    })
    return guardInspectorLiveHtml(graphHtml, item, graph)
  }
  const nodes = item.timelineNodes ?? []
  const workerNodes = nodes
    .filter((node) => node.kind === 'worker')
    .slice()
    .sort((a, b) => (b.timestampMs ?? 0) - (a.timestampMs ?? 0) || b.order - a.order)
  const failureNodes = nodes.filter((node) => node.kind === 'failure-branch')
  const now = relativeNow()
  const ordinals = currentWorkerOrdinalIndexForItem(item)
  const dispatchUsages = item.usage?.dispatches ?? {}
  const summaryHtml = drawerUsageSummaryHtml(item)
  const principalHtml = drawerPrincipalRowHtml(item, ownerBot)
  const str = panelStrings(panelState.snapshot)

  const insightWorkersByDispatch = new Map<string, ItemInsightWorker>()
  const registerInsightWorker = (worker: ItemInsightWorker | undefined): void => {
    const key = (worker?.dispatchId ?? '').trim().toLowerCase()
    if (key && worker && !insightWorkersByDispatch.has(key)) {
      insightWorkersByDispatch.set(key, worker)
    }
  }
  for (const worker of Array.isArray(insights?.workers?.items) ? insights.workers.items : []) {
    registerInsightWorker(worker)
  }
  const handoffs = Array.isArray(insights?.handoffs) ? insights.handoffs : []
  for (const handoff of handoffs) {
    for (const worker of Array.isArray(handoff.workers) ? handoff.workers : []) {
      registerInsightWorker(worker)
    }
  }
  const insightWorkerFor = (dispatchId: string): ItemInsightWorker | undefined =>
    insightWorkersByDispatch.get((dispatchId ?? '').trim().toLowerCase())

  const claimedDispatchIds = new Set<string>()
  for (const handoff of handoffs) {
    for (const dispatchId of Array.isArray(handoff.workerDispatchIds)
      ? handoff.workerDispatchIds
      : []) {
      const key = (dispatchId ?? '').trim().toLowerCase()
      if (key) claimedDispatchIds.add(key)
    }
    for (const worker of Array.isArray(handoff.workers) ? handoff.workers : []) {
      const key = (worker?.dispatchId ?? '').trim().toLowerCase()
      if (key) claimedDispatchIds.add(key)
    }
  }
  const isClaimed = (dispatchId: string): boolean =>
    claimedDispatchIds.has((dispatchId ?? '').trim().toLowerCase())

  const findUsage = (dispatchId: string): DispatchUsage | undefined => {
    if (dispatchUsages[dispatchId]) return dispatchUsages[dispatchId]
    const key = dispatchId.trim().toLowerCase()
    return Object.entries(dispatchUsages).find(([id]) => id.trim().toLowerCase() === key)?.[1]
  }

  const renderWorkerRow = (entry: DrawerWorkerEntry, nested: boolean): string => {
    const dispatchId = entry.dispatchId
    const failureNode =
      failureNodes.find((failure) => failure.dispatchId === dispatchId) ??
      (entry.node?.tone === 'failure'
        ? failureNodes.find((failure) => !failure.dispatchId)
        : undefined)
    return drawerExecutionRow(
      entry.node,
      dispatchId,
      ownerBot,
      now,
      failureNode,
      entry.usage ?? findUsage(dispatchId),
      ordinals,
      entry.insight,
      str,
      nested
    )
  }

  const handoffBlocks: string[] = []
  const coveredSessionIds = new Set<string>()
  const renderedNestedIds = new Set<string>()
  let nestedWorkerCount = 0
  for (const handoff of handoffs) {
    const target = drawerHandoffTargetBot(handoff)
    const chatId = (handoff.chatId ?? handoff.sessionId ?? '').trim()
    if (handoff.sessionId) coveredSessionIds.add(handoff.sessionId.trim().toLowerCase())
    if (handoff.chatId) coveredSessionIds.add(handoff.chatId.trim().toLowerCase())
    if (handoff.id) coveredSessionIds.add(handoff.id.trim().toLowerCase())
    const label = target.displayName ? `Handoff → ${target.displayName}` : 'Handoff'
    const chatOpen =
      target.botId && target.botName && chatId
        ? `<button type="button" class="mini-btn exec-open" data-open-bot="${esc(target.botId)}" data-bot-name="${esc(target.botName)}" data-bot-folder="${esc(target.folder)}" data-chat-id="${esc(chatId)}"${target.hostId ? ` data-host-id="${esc(target.hostId)}"` : ''} title="${esc(`${str.drawerOpenChat} · ${target.botName}`)}">${esc(str.drawerOpenChat)}</button>`
        : ''
    const avatar = avatarHtml(target.avatar, target.accentHex, target.displayName || 'Bot', 'xs')
    const shortChat = chatId.length > 8 ? chatId.slice(0, 8) : chatId
    const subject = (handoff.subject ?? '').trim()
    const metaParts = [subject, shortChat ? `chat ${shortChat}` : ''].filter(Boolean)
    const metaTitle = [subject, handoff.messageId, chatId].filter(Boolean).join(' · ')
    const nestedIds: string[] = []
    const nestedSeen = new Set<string>()
    const addNestedId = (value: string | undefined): void => {
      const clean = (value ?? '').trim()
      const key = clean.toLowerCase()
      if (!clean || nestedSeen.has(key) || renderedNestedIds.has(key)) return
      nestedSeen.add(key)
      renderedNestedIds.add(key)
      nestedIds.push(clean)
    }
    for (const worker of Array.isArray(handoff.workers) ? handoff.workers : []) {
      addNestedId(worker?.dispatchId)
    }
    for (const dispatchId of Array.isArray(handoff.workerDispatchIds)
      ? handoff.workerDispatchIds
      : []) {
      addNestedId(dispatchId)
    }
    const nestedRows = nestedIds
      .map((dispatchId) => {
        const matchedNode = workerNodes.find(
          (node) => (node.dispatchId ?? '').trim().toLowerCase() === dispatchId.toLowerCase()
        )
        return renderWorkerRow(
          {
            dispatchId,
            node: matchedNode,
            usage: findUsage(dispatchId),
            insight: insightWorkerFor(dispatchId)
          },
          true
        )
      })
      .join('')
    nestedWorkerCount += nestedIds.length
    const nestedHtml = nestedRows
      ? `<div class="exec-handoff-workers" data-handoff-workers="${esc(handoff.id)}">${nestedRows}</div>`
      : ''
    handoffBlocks.push(`<div class="exec-handoff" data-dom-key="handoff:${esc(handoff.id)}" data-exec-handoff="${esc(handoff.id)}" data-handoff-target="${esc(target.botId || target.displayName)}">
      <div class="exec-row exec-handoff-head">
        <span class="exec-icon-slot" title="${esc(target.displayName || 'Handoff')}">${avatar}</span>
        <span class="exec-principal-name exec-handoff-name" title="${esc([label, subject].filter(Boolean).join(' · '))}">${esc(label)}</span>
        <span class="exec-sub"${metaTitle ? ` title="${esc(metaTitle)}"` : ''}>${esc(metaParts.join(' · ') || 'handoff')}</span>
        <span class="pill exec-state st-rev" title="Handoff">Handoff</span>
        <span class="exec-actions">${chatOpen}</span>
      </div>
      ${nestedHtml}
    </div>`)
  }

  const allDelegated = Array.isArray(item.usage?.delegatedSessions)
    ? item.usage.delegatedSessions
    : []
  const remainingDelegated = allDelegated.filter((session) => {
    const key = (session.sessionId ?? '').trim().toLowerCase()
    return key ? !coveredSessionIds.has(key) : true
  })
  const legacySessionRows = remainingDelegated
    .map((session) => drawerDelegatedSessionRow(session, item, now, ownerBot))
    .join('')
  const handoffHtml = `${handoffBlocks.join('')}${legacySessionRows}`
  const delegatedGraphCount = buildDrawerExecutionGraph(item, ownerBot, insights).nodes.filter(
    (node) => node.kind !== 'root' && node.kind !== 'worker'
  ).length
  const renderedDelegatedCount = handoffs.length + remainingDelegated.length
  const handoffCount = delegatedGraphCount > 0 ? delegatedGraphCount : renderedDelegatedCount

  const insightOnlyEntries: DrawerWorkerEntry[] = []
  for (const worker of insightWorkersByDispatch.values()) {
    const key = worker.dispatchId.trim().toLowerCase()
    if (!key || isClaimed(worker.dispatchId)) continue
    const knownInTimeline = workerNodes.some(
      (node) => (node.dispatchId ?? '').trim().toLowerCase() === key
    )
    const knownInUsage = Object.keys(dispatchUsages).some((id) => id.trim().toLowerCase() === key)
    if (knownInTimeline || knownInUsage) continue
    insightOnlyEntries.push({ dispatchId: worker.dispatchId, insight: worker })
  }
  insightOnlyEntries.sort((a, b) => {
    const aOrd = a.insight?.ordinal ?? Number.MAX_SAFE_INTEGER
    const bOrd = b.insight?.ordinal ?? Number.MAX_SAFE_INTEGER
    return aOrd - bOrd || a.dispatchId.localeCompare(b.dispatchId)
  })

  const principalCount = principalHtml ? 1 : 0

  // Execuções presentes em `usage.dispatches` mas ausentes de `timelineNodes` (ex.: worker
  // `stop_unknown` sem `completed_at`, que não entra no timeline) também precisam aparecer;
  // deduplica pelos dispatchIds já representados nos nós do timeline.
  const timelineDispatchIds = new Set(
    workerNodes.map((node) => (node.dispatchId ?? '').trim().toLowerCase()).filter(Boolean)
  )
  const usageOnlyDispatches = Object.entries(dispatchUsages)
    .filter(([dispatchId]) => {
      const id = dispatchId.trim().toLowerCase()
      return Boolean(id) && !timelineDispatchIds.has(id)
    })
    .sort((a, b) => {
      const aMs = typeof a[1]?.dispatchedAtMs === 'number' ? a[1].dispatchedAtMs : 0
      const bMs = typeof b[1]?.dispatchedAtMs === 'number' ? b[1].dispatchedAtMs : 0
      return bMs - aMs || a[0].localeCompare(b[0])
    })
  const usageOnlyMap = new Map(usageOnlyDispatches)

  if (workerNodes.length === 0) {
    const fallbackIds = item.linkedDispatches.filter(Boolean).slice().reverse()
    const fallbackSeen = new Set(fallbackIds.map((id) => id.trim().toLowerCase()))
    for (const [dispatchId] of usageOnlyDispatches) {
      const key = dispatchId.trim().toLowerCase()
      if (fallbackSeen.has(key)) continue
      fallbackSeen.add(key)
      fallbackIds.push(dispatchId)
    }
    const visibleFallbackIds = fallbackIds.filter((dispatchId) => !isClaimed(dispatchId))
    for (const entry of insightOnlyEntries) {
      const key = entry.dispatchId.trim().toLowerCase()
      if (fallbackSeen.has(key)) continue
      fallbackSeen.add(key)
      visibleFallbackIds.push(entry.dispatchId)
    }
    if (visibleFallbackIds.length === 0 && nestedWorkerCount === 0) {
      if (!principalHtml && !handoffHtml) {
        return '<div class="exec-empty muted">Nenhuma execução registrada ainda</div>'
      }
      return `<div class="block exec-block" data-dom-key="exec-block:${esc(item.number)}">
      ${executionHeadHtml({ workers: 0, principal: principalCount, handoffs: handoffCount })}
      ${summaryHtml}
      <div class="exec-list">${handoffHtml}${principalHtml}</div>
    </div>`
    }
    const rows = visibleFallbackIds
      .map((dispatchId) => {
        const usage = dispatchUsages[dispatchId] ?? usageOnlyMap.get(dispatchId) ?? findUsage(dispatchId)
        return renderWorkerRow(
          {
            dispatchId,
            usage,
            insight: insightWorkerFor(dispatchId)
          },
          false
        )
      })
      .join('')
    const executionCount = visibleFallbackIds.length + nestedWorkerCount
    return `<div class="block exec-block" data-dom-key="exec-block:${esc(item.number)}">
      ${executionHeadHtml({ workers: executionCount, principal: principalCount, handoffs: handoffCount })}
      ${summaryHtml}
      <div class="exec-list">${rows}${handoffHtml}${principalHtml}</div>
    </div>`
  }
  const visibleWorkerNodes = workerNodes.filter((node) => !isClaimed(node.dispatchId ?? ''))
  const rows = visibleWorkerNodes
    .map((node) => {
      const dispatchId = node.dispatchId ?? ''
      return renderWorkerRow(
        {
          dispatchId,
          node,
          usage: dispatchUsages[dispatchId],
          insight: insightWorkerFor(dispatchId)
        },
        false
      )
    })
    .join('')
  const visibleUsageOnly = usageOnlyDispatches.filter(([dispatchId]) => !isClaimed(dispatchId))
  const usageOnlyRows = visibleUsageOnly
    .map(([dispatchId, dispatchUsage]) =>
      renderWorkerRow(
        { dispatchId, usage: dispatchUsage, insight: insightWorkerFor(dispatchId) },
        false
      )
    )
    .join('')
  const insightOnlyRows = insightOnlyEntries
    .map((entry) => renderWorkerRow(entry, false))
    .join('')
  const executionCount =
    visibleWorkerNodes.length + visibleUsageOnly.length + insightOnlyEntries.length + nestedWorkerCount
  return `<div class="block exec-block" data-dom-key="exec-block:${esc(item.number)}">
    ${executionHeadHtml({ workers: executionCount, principal: principalCount, handoffs: handoffCount })}
    ${summaryHtml}
    <div class="exec-list">${rows}${usageOnlyRows}${insightOnlyRows}${handoffHtml}${principalHtml}</div>
  </div>`
}

export interface DrawerOperationalStatusOptions {
  running: boolean
  runningBotName?: string
  ownerName?: string
  workerCount?: number
}

export function drawerOperationalStatusHtml(
  item: TaskFlowItem,
  str: PanelStrings,
  options: DrawerOperationalStatusOptions
): string {
  if (!options.running) return statusPill(item.status)
  const ownerName = (options.ownerName ?? '').trim() || item.ownerBotName
  const botName = (options.runningBotName ?? '').trim() || ownerName
  const formalLabel =
    str.locale === 'en' ? translateUiTextToEnglish(taskStatusLabel(item.status)) : taskStatusLabel(item.status)
  const workerText =
    typeof options.workerCount === 'number' && options.workerCount > 0
      ? ` · ${str.drawerWorkerActive(options.workerCount)}`
      : ''
  const title =
    str.locale === 'en'
      ? `Board ${ownerName}: ${formalLabel} · ${botName} running live${workerText}`
      : `Board ${ownerName}: ${formalLabel} · ${botName} em execução ao vivo${workerText}`
  return `<span class="pill drawer-status-running st-work" data-drawer-status="running" title="${esc(title)}">${esc(str.drawerRunningStatus(botName))}</span>`
}

export type DrawerNextBannerTone = 'handoff' | 'running' | 'neutral'

export function drawerNextBannerHtml(
  str: PanelStrings,
  nextStepText: string,
  fullNextStepText: string,
  options: { live: boolean; tone: DrawerNextBannerTone; terminal?: boolean }
): string {
  if (options.terminal) return ''
  const text = nextStepText || fullNextStepText
  if (!text) return ''
  const title = fullNextStepText || nextStepText
  const liveChip = options.live
    ? `<span class="drawer-live-chip" data-drawer-live-chip="1">${esc(str.drawerTelemetryLive)}</span>`
    : ''
  return `<div class="drawer-next-banner is-${options.tone}" data-dom-key="drawer-next" data-next-tone="${options.tone}" title="${esc(title)}"><div class="drawer-next-main"><span class="k drawer-next-label">${esc(str.drawerNextStepTitle)}</span>${renderNextStepFlow(text)}</div>${liveChip}</div>`
}

export function drawerFooter(item: TaskFlowItem): string {
  const activeAtMs = item.lastActivityAtMs ?? item.updatedAtMs
  const stamps = formatDrawerFooterStamps(item.createdAtMs, activeAtMs, relativeNow())
  const dispatchId = latestDispatchIdOf(item)
  const command = dispatchId ? `orca orchestration worker-show --dispatch ${dispatchId}` : ''
  const copyButton = command
    ? `<button type="button" class="ghost-btn" data-copy-command="${esc(command)}" title="Copiar ${esc(command)}">⎘ Copiar worker-show</button>`
    : ''
  return `<div class="drawer-footer" data-dom-key="drawer-footer"><span class="drawer-stamps">${esc(stamps)}</span>${copyButton}</div>`
}

export function drawerCollapseToggleLabel(expanded: boolean, str: PanelStrings): string {
  return `${expanded ? '▾' : '▸'} ${expanded ? str.drawerCollapse : str.drawerExpand}`
}

export function drawerDoneBlockHtml(
  item: TaskFlowItem,
  str: PanelStrings,
  expanded: boolean,
  doneMeansText: string
): string {
  const raw = formatUtcTimesToBrasilia(String(doneMeansText ?? ''), item.updatedAtMs).trim()
  if (!raw) return ''
  const criteriaCount = splitDoneCriteria(raw).length
  const previewPlain = formatInlinePlain(raw).replace(/\s+/g, ' ').trim()
  const previewShort =
    previewPlain.length > 220 ? `${previewPlain.slice(0, 219).trimEnd()}…` : previewPlain
  const toggleLabel = drawerCollapseToggleLabel(expanded, str)
  const title =
    criteriaCount > 1
      ? `${str.drawerDoneTitle} (${str.drawerCriteriaCount(criteriaCount)})`
      : str.drawerDoneTitle
  const preview = expanded
    ? ''
    : `<p class="drawer-done-preview" data-done-preview="1" title="${esc(previewPlain)}">${esc(previewShort)}</p>`
  const body = expanded
    ? `<div class="drawer-done-criteria" data-dom-key="drawer-done-criteria">${renderDoneCriteriaNumbered(raw, item.status)}</div>`
    : ''
  return `<div class="block done-block drawer-done${expanded ? ' is-expanded' : ' is-collapsed'}" data-dom-key="drawer-done" data-drawer-done-state="${expanded ? 'expanded' : 'collapsed'}" data-open="${expanded ? 'true' : 'false'}">
    <div class="drawer-done-head">
      <span class="k drawer-done-title">${esc(title)}</span>
      <button type="button" class="drawer-collapse-toggle" data-toggle-drawer-done="1" aria-expanded="${expanded ? 'true' : 'false'}" aria-label="${esc(toggleLabel)}" title="${esc(toggleLabel)}">${esc(toggleLabel)}</button>
    </div>
    ${preview}
    <div class="drawer-done-body" data-dom-key="drawer-done-body"${expanded ? '' : ' hidden'}>${body}</div>
  </div>`
}

export function drawerInsightExecutionState(worker: ItemInsightWorker): {
  label: string
  tone: string
  title: string
} {
  if (worker.inProgress === true) {
    return { label: '● Executando', tone: 'st-work', title: 'Estado do worker: Executando' }
  }
  const raw = (worker.status ?? '').trim()
  if (!raw) return { label: '—', tone: 'st-idle', title: 'Estado do worker desconhecido' }
  const label = workerStateLabel(raw)
  return { label, tone: `st-${workerStateTone(raw)}`, title: `Estado do worker: ${label}` }
}

export function dispatchNodeFor(item: TaskFlowItem, dispatchId: string): ItemTimelineNode | undefined {
  return (item.timelineNodes ?? []).find(
    (node) => node.kind === 'worker' && node.dispatchId === dispatchId
  )
}
