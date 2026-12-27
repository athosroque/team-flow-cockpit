import { deterministicAccentFor } from '../../data/bot-registry'
import { formatInlinePlain, parseDoneMeans, renderDescriptionHtml, renderDoneCriteriaNumbered, resolveDescriptionOrigin } from '../../data/drawer-text'
import { translateUiTextToEnglish, type PanelStrings } from '../../data/i18n'
import { findBotByIdentity, resolveItemParticipants, synthesizeItemParticipantSource, type ItemParticipantBot, type ItemParticipantRole } from '../../data/item-flow'
import type { PrChecksDisplay } from '../../data/pr-ci-filters'
import { classifyEffort, engineLabel, formatUtcTimesToBrasilia, inferPrNumber, normalizeStatusKey, prStateLabel, prStateTone, translatePrChecks, workerStateLabel, workerStateTone } from '../../data/view-helpers'
import { type AvatarSource, type BotNode, type ItemInsightBotIdentity, type ItemInsightHandoff, type ItemInsights, type ItemTimelineNode, type TaskFlowItem } from '../../types'
import { avatarHtml, botEngineName, engineIconTag, esc, modelStatusHint, realBotModelText } from '../shared'
import { panelState, resolveS5BotAvatar } from '../state'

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

const PARTICIPANT_VALIDATOR_PATTERN =
  /(?:validad|validator|auditor|audit|revis(?:or|ora|ão|ao)?|review|qualidad|quality|\bqa\b)/i

function cleanParticipantText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function participantTokens(botId?: string, botName?: string, folder?: string): string[] {
  return [botId, botName, folder]
    .map((value) => cleanParticipantText(value).toLowerCase())
    .filter(Boolean)
}

function validatorHandoffTokens(handoffs: readonly ItemInsightHandoff[] | undefined): Set<string> {
  const tokens = new Set<string>()
  for (const handoff of handoffs ?? []) {
    if (handoff?.role !== 'validator') continue
    for (const token of [
      handoff.targetBotId,
      handoff.botId,
      handoff.targetBotName,
      handoff.targetBotFolder
    ]) {
      const clean = cleanParticipantText(token).toLowerCase()
      if (clean) tokens.add(clean)
    }
  }
  return tokens
}

function isValidatorParticipant(
  botId: string | undefined,
  botName: string | undefined,
  folder: string | undefined,
  validatorTokens: ReadonlySet<string>
): boolean {
  if (PARTICIPANT_VALIDATOR_PATTERN.test([botName, folder].map((v) => cleanParticipantText(v)).join(' '))) {
    return true
  }
  return participantTokens(botId, botName, folder).some((token) => validatorTokens.has(token))
}

function asValidatorParticipant(participant: ItemParticipantBot): ItemParticipantBot {
  if (participant.role === 'owner' || participant.role === 'validator') return participant
  return { ...participant, role: 'validator', tone: 'purple', isOwner: false }
}

function insightParticipantToBot(
  identity: ItemInsightBotIdentity,
  bots: readonly BotNode[],
  validatorTokens: ReadonlySet<string>
): ItemParticipantBot | undefined {
  const rawId = cleanParticipantText(identity.id)
  const rawName = cleanParticipantText(identity.name)
  if (!rawId && !rawName) return undefined
  const matched = findBotByIdentity(bots, rawId || undefined, rawName || undefined)
  const botId = cleanParticipantText(matched?.id) || rawId
  const botName = cleanParticipantText(matched?.name) || rawName || botId
  if (!botId && !botName) return undefined
  const folder = cleanParticipantText(matched?.folder) || cleanParticipantText(identity.folder)
  const hostId = cleanParticipantText(matched?.hostId) || cleanParticipantText(identity.hostId)
  const key = botId || botName
  const validator = isValidatorParticipant(botId, botName, folder, validatorTokens)
  return {
    botId,
    botName,
    role: validator ? 'validator' : 'participant',
    tone: validator ? 'purple' : 'green',
    isOwner: false,
    matched: Boolean(matched),
    avatar: matched?.avatar ?? { kind: 'fallback', src: null },
    accentHex: cleanParticipantText(matched?.accentHex) || deterministicAccentFor(key),
    ...(folder ? { folder } : {}),
    ...(hostId ? { hostId } : {})
  }
}

export function drawerParticipantsFor(
  item: TaskFlowItem,
  insights?: ItemInsights
): ItemParticipantBot[] {
  const bots = panelState.snapshot?.bots ?? []
  const sessionBots = panelState.snapshot?.sessionBots ?? null
  const handoffs = Array.isArray(insights?.handoffs) ? insights.handoffs : []
  const validatorTokens = validatorHandoffTokens(handoffs)
  const base = resolveItemParticipants(
    synthesizeItemParticipantSource(item, handoffs),
    bots,
    sessionBots
  ).map((participant) =>
    participant.role === 'owner'
      ? participant
      : isValidatorParticipant(participant.botId, participant.botName, participant.folder, validatorTokens)
        ? asValidatorParticipant(participant)
        : participant
  )
  const insightParticipants = (Array.isArray(insights?.participants) ? insights.participants : [])
    .map((identity) => insightParticipantToBot(identity, bots, validatorTokens))
    .filter((participant): participant is ItemParticipantBot => Boolean(participant))

  const seenIds = new Set<string>()
  const seenNames = new Set<string>()
  const ordered: ItemParticipantBot[] = []
  const add = (participant: ItemParticipantBot | undefined): void => {
    if (!participant) return
    const idKey = cleanParticipantText(participant.botId).toLowerCase()
    const nameKey = cleanParticipantText(participant.botName).toLowerCase()
    if ((idKey && seenIds.has(idKey)) || (nameKey && seenNames.has(nameKey))) return
    if (idKey) seenIds.add(idKey)
    if (nameKey) seenNames.add(nameKey)
    ordered.push(participant)
  }

  add(base.find((participant) => participant.isOwner))
  for (const handoff of handoffs) {
    const tokens = new Set(
      [
        handoff.targetBotId,
        handoff.botId,
        handoff.targetBotName,
        handoff.targetBotFolder
      ]
        .map((value) => cleanParticipantText(value).toLowerCase())
        .filter(Boolean)
    )
    if (tokens.size === 0) continue
    const match =
      base.find((participant) =>
        participantTokens(participant.botId, participant.botName, participant.folder).some((token) =>
          tokens.has(token)
        )
      ) ??
      insightParticipants.find((participant) =>
        participantTokens(participant.botId, participant.botName, participant.folder).some((token) =>
          tokens.has(token)
        )
      )
    add(match)
  }
  for (const participant of base) add(participant)
  for (const participant of insightParticipants) add(participant)

  return ordered.map((participant) => ({
    ...participant,
    avatar: drawerBotAvatar(
      participant.botId || undefined,
      participant.botName || undefined,
      participant.matched ? participant.avatar : undefined
    )
  }))
}

export interface DrawerResolvedPr {
  url: string
  number?: number
  state: string
  ref: string
  checks: string
  label: string
  tone: 'open' | 'merged' | 'closed' | 'neutral'
  hasPr: boolean
}

function localizedPrStateLabel(state: string, str: PanelStrings): string {
  const label = prStateLabel(state)
  if (!label) return ''
  return str.locale === 'en' ? translateUiTextToEnglish(label) : label
}

export function resolveDrawerPr(
  item: TaskFlowItem,
  insights: ItemInsights | undefined,
  str: PanelStrings
): DrawerResolvedPr {
  const resolved = insights?.resolvedPr
  const url = cleanParticipantText(item.linkedPrUrl) || cleanParticipantText(resolved?.url)
  const state = cleanParticipantText(item.linkedPrState) || cleanParticipantText(resolved?.state)
  const ref = cleanParticipantText(item.linkedPrRef) || cleanParticipantText(resolved?.ref)
  const checks = cleanParticipantText(item.linkedPrChecks) || cleanParticipantText(resolved?.checks)
  const itemNumber =
    typeof item.linkedPrNumber === 'number' && Number.isFinite(item.linkedPrNumber)
      ? item.linkedPrNumber
      : undefined
  const resolvedNumber =
    typeof resolved?.number === 'number' && Number.isFinite(resolved.number)
      ? resolved.number
      : undefined
  const number = itemNumber ?? resolvedNumber ?? inferPrNumber(url, ref)
  const hasPr = Boolean(url || ref || number !== undefined || state || resolved)
  const base = number !== undefined ? `PR #${number}` : ref ? `PR ${ref}` : 'PR'
  const stateLabel = state ? localizedPrStateLabel(state, str) : ''
  const label = hasPr ? (stateLabel ? `${base} · ${stateLabel}` : base) : ''
  return {
    url,
    ...(number !== undefined ? { number } : {}),
    state,
    ref,
    checks,
    label,
    tone: prStateTone(state),
    hasPr
  }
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
  const toggle = `<button type="button" class="drawer-collapse-toggle desc-toggle" data-toggle-description="1" aria-expanded="${expanded ? 'true' : 'false'}" title="${esc(previewText)}">${expanded ? '▾ Recolher descrição' : '▸ Ver descrição completa'}</button>`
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
  const criteriaCount = parseDoneMeans(raw).criteria.length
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
