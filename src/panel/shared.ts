import { agentIconFor } from '../data/agent-icons'
import { bringItemToActive, decideBacklogPlacement, moveItemToBacklog, reconcileBacklogState, saveBacklogState, type BacklogDecision } from '../data/backlog-esteira'
import { HOST_FILTER_ENV_PREFIX, HOST_FILTER_LOCAL, HOST_FILTER_SSH, buildHostFilterOptions, isBotWorking, resolveBotHostEnvironment, type BotStateFilter, type HostFilterValue } from '../data/bot-view'
import type { ChatOriginResult } from '../data/chat-origin'
import { doneHistoryItemToDrawerItem } from '../data/done-history'
import { classifyTaskFlowItem, withEffectiveStage, type EsteiraClassification } from '../data/esteira-classificacao'
import { getPanelStrings, resolvePanelLocale, type PanelLocale, type PanelStrings } from '../data/i18n'
import { KANBAN_STAGE_ORDER } from '../data/kanban-esteira'
import { buildWorkerOrdinalIndex, workerOrdinalFor, type WorkerOrdinalIndex } from '../data/subcard-view'
import type { BotContextHealth } from '../data/usage-rounds'
import { classifyEffort, classifyWorkerAttention, engineLabel, formatBrasiliaHourMinute, hostKindOf, itemCompositeKey, prLabelForItem, prStateTone, questionPreviewText, shortModelDisplayName, shortModelName, stageLongLabel, taskStatusLabel, taskStatusPillLabel, visibleItems as filterVisibleItems, workerAttentionKind, type ClassifiedEffort } from '../data/view-helpers'
import { type AvatarSource, type BotNode, type DispatchUsage, type TaskFlowItem, type TelemetrySnapshot, type WorkerAttentionKind, type WorkerExecution } from '../types'
import { panelState } from './state'
import { compactModelLabel, normalizeWorkerAlertText, shortBrtTime } from './time-format'

/** Paleta semântica: verde=execução saudável, azul=chat ativo, roxo=handoff, âmbar=alerta humano, vermelho=erro. */
export const LIVE_LABEL: Record<string, string> = {
  working: 'Ativo',
  reviewing: 'Revisando',
  waiting: 'Aguardando',
  'needs-you': 'Needs you',
  blocked: 'Bloqueado',
  idle: 'Disponível'
}

export const LIVE_CLASS: Record<string, string> = {
  working: 'st-work',
  reviewing: 'st-rev',
  waiting: 'st-wait',
  'needs-you': 'st-needs',
  blocked: 'st-error',
  idle: 'st-idle'
}

export const STARTER_TEAM_LEAD_COMMAND =
  "orca bot create --offer --name 'Team Lead' --purpose 'Coordinate tasks, keep items organized with clear done criteria, and propose specialist bots on demand via orca bot create --offer.'"

/** Numeracao Worker #N estavel por snapshot (item/bot, ordem cronologica; ctx_ intacto). */
export function currentWorkerOrdinalIndex(): WorkerOrdinalIndex {
  if (panelState.ordinalIndexSnapshot !== panelState.snapshot) {
    panelState.ordinalIndexSnapshot = panelState.snapshot
    panelState.ordinalIndexCache = buildWorkerOrdinalIndex(panelState.snapshot)
  }
  return panelState.ordinalIndexCache
}

/** Inclui o item aberto no Drawer (ex.: Finalizados fora do snapshot) na numeracao Worker #N. */
export function currentWorkerOrdinalIndexForItem(item?: TaskFlowItem | null): WorkerOrdinalIndex {
  const base = currentWorkerOrdinalIndex()
  if (!item || !panelState.snapshot) return base
  const ids: string[] = []
  for (const id of item.linkedDispatches ?? []) ids.push(id)
  for (const id of Object.keys(item.usage?.dispatches ?? {})) ids.push(id)
  for (const node of item.timelineNodes ?? []) {
    if (node.kind === 'worker' && node.dispatchId) ids.push(node.dispatchId)
  }
  for (const session of item.usage?.delegatedSessions ?? []) {
    for (const id of session.workerDispatchIds ?? []) ids.push(id)
  }
  const missing = ids.some((id) => id.trim() && workerOrdinalFor(base, id) === undefined)
  if (!missing) return base
  const items = [
    ...(panelState.snapshot.items ?? []).filter(
      (candidate) => !(candidate.number === item.number && candidate.ownerBotId === item.ownerBotId)
    ),
    item
  ]
  return buildWorkerOrdinalIndex({ ...panelState.snapshot, items })
}

export function currentDrawerItem(): TaskFlowItem | null {
  if (!panelState.snapshot) return null
  const activeItem =
    panelState.selectedItem === null
      ? undefined
      : panelState.snapshot.items.find((candidate) => itemOpenKey(candidate, panelState.snapshot) === panelState.selectedItem)
  if (activeItem) return activeItem
  return panelState.selectedDoneItem ? doneHistoryItemToDrawerItem(panelState.selectedDoneItem, panelState.snapshot.bots) : null
}

export function currentDrawerItemKey(): string {
  if (panelState.selectedItem !== null) return panelState.selectedItem
  return panelState.selectedDoneItem ? `done:${panelState.selectedDoneItem.key}` : ''
}

/** `generatedAtMs` fica só no carimbo "atualizado em"; tempos relativos usam o relógio local. */
export function relativeNow(snap: TelemetrySnapshot | null = panelState.snapshot): number {
  return Math.max(Date.now(), snap?.generatedAtMs ?? 0)
}

export function itemOpenKey(
  item: Pick<TaskFlowItem, 'number' | 'ownerBotId' | 'linkedWorkspaceHostId'>,
  snap: TelemetrySnapshot | null = panelState.snapshot
): string {
  return itemCompositeKey(item, snap?.bots ?? [])
}

export function classificationOfItem(
  item: TaskFlowItem,
  snap: TelemetrySnapshot | null = panelState.snapshot
): EsteiraClassification {
  return classifyTaskFlowItem(item, {
    bots: snap?.bots ?? [],
    edges: snap?.edges ?? []
  })
}

export function effectiveItem(item: TaskFlowItem, snap: TelemetrySnapshot | null = panelState.snapshot): TaskFlowItem {
  return withEffectiveStage(item, { bots: snap?.bots ?? [], edges: snap?.edges ?? [] })
}

export function backlogDecisionOfItem(
  item: TaskFlowItem,
  snap: TelemetrySnapshot | null = panelState.snapshot
): BacklogDecision {
  const classification = classificationOfItem(item, snap)
  return decideBacklogPlacement(
    {
      status: item.status,
      key: itemOpenKey(item, snap),
      activeWorkerNow: classification.hasActiveWorker
    },
    panelState.backlogState
  )
}

/** Reconcilia o Backlog com o snapshot: fechados somem e itens urgentes/ativos voltam para Ativos. */
export function syncBacklogState(snap: TelemetrySnapshot | null = panelState.snapshot): void {
  if (!snap) return
  const entries = snap.items.map((item) => ({
    key: itemOpenKey(item, snap),
    status: item.status,
    activeWorkerNow: classificationOfItem(item, snap).hasActiveWorker
  }))
  if (reconcileBacklogState(panelState.backlogState, entries)) {
    saveBacklogState(panelState.backlogState)
  }
}

export function backlogActionButtonHtml(
  item: TaskFlowItem,
  key: string,
  inBacklog: boolean,
  className: string,
  compact = false
): string {
  const action = inBacklog ? 'active' : 'backlog'
  const label = inBacklog ? 'Trazer p/ Ativos' : compact ? 'Backlog' : 'Mover p/ Backlog'
  const title = inBacklog
    ? 'Trazer para Ativos (Backlog local do cockpit; não altera o status do item no Orca)'
    : compact
      ? 'Mover para o Backlog local do cockpit (não altera o status do item no Orca)'
      : 'Mover para o Backlog local do cockpit (some da aba Ativos; não altera o status do item no Orca)'
  return `<button type="button" class="${esc(className)}" data-backlog-action="${action}" data-backlog-key="${esc(key)}" title="${esc(title)}">${esc(label)}</button>`
}

export function applyItemBacklogAction(item: TaskFlowItem, action: 'backlog' | 'active'): boolean {
  const key = itemOpenKey(item, panelState.snapshot)
  const changed =
    action === 'backlog'
      ? moveItemToBacklog(panelState.backlogState, key)
      : bringItemToActive(panelState.backlogState, key, item.status)
  if (changed) saveBacklogState(panelState.backlogState)
  return changed
}

export function workerItemOpenKey(worker: WorkerExecution, parentBot: BotNode): string {
  if (panelState.snapshot && worker.itemNumber != null) {
    const linked = panelState.snapshot.items.find(
      (candidate) =>
        candidate.number === worker.itemNumber &&
        (candidate.ownerBotId === parentBot.id ||
          candidate.linkedDispatches.includes(worker.dispatchId))
    )
    if (linked) return itemCompositeKey(linked, panelState.snapshot.bots)
  }
  return itemOpenKey({
    number: worker.itemNumber ?? 0,
    ownerBotId: worker.parentBotId || parentBot.id,
    linkedWorkspaceHostId: worker.hostId ?? parentBot.hostId
  })
}

/** Guarda runtime do payload vindo do worker (evento `snapshot` ou resposta IPC). */
export function isSnapshotPayload(value: unknown): value is TelemetrySnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.revision === 'number' &&
    Number.isFinite(record.revision) &&
    typeof record.generatedAtMs === 'number' &&
    Array.isArray(record.bots) &&
    Array.isArray(record.items) &&
    Boolean(record.sessionBots && typeof record.sessionBots === 'object')
  )
}

export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Ícone circular `?` âmbar (estado humano `Needs you`), reaproveitado nos 3 níveis. */
export function needsYouGlyphHtml(extraClass = ''): string {
  return `<span class="tf-needs-q${extraClass ? ` ${extraClass}` : ''}" aria-hidden="true">?</span>`
}

export function assetUrl(src: string | null): string {
  if (!src) return ''
  if (/^(data:|https?:)/.test(src)) return src
  return `../${src.replace(/^\.\//, '')}`
}

export function initials(name: string): string {
  const parts = name
    .split(/[\s_-]+/)
    .filter(Boolean)
    .slice(0, 2)
  return parts.map((part) => part.charAt(0).toUpperCase()).join('') || '?'
}

export function avatarHtml(
  avatar: AvatarSource,
  accent: string,
  name: string,
  size: 'sm' | 'xs' | ''
): string {
  const cls = `avatar${size ? ` ${size}` : ''}`
  const fallbackText = esc(initials(name))
  if (avatar.src) {
    return `<span class="${cls}" style="background:${esc(accent)}" data-fallback="${fallbackText}"><img src="${esc(assetUrl(avatar.src))}" alt="" loading="lazy" draggable="false" /></span>`
  }
  return `<span class="${cls}" style="background:${esc(accent)}">${fallbackText}</span>`
}

export function chatOriginAvatarHtml(origin: ChatOriginResult): string {
  if (origin.sender) {
    return `<span class="avatar chat-origin-avatar" style="background:${esc(origin.sender.accentHex)}" title="${esc(origin.sentByLabel)}" aria-hidden="true" data-chat-origin-bot="${esc(origin.sender.id)}"><img src="${esc(assetUrl(origin.sender.avatarSrc))}" alt="" loading="lazy" draggable="false" /></span>`
  }
  return '<span class="avatar chat-origin-avatar chat-origin-avatar-fallback" aria-hidden="true">💬</span>'
}

export function modelStatusHint(status?: string): string {
  if (status === 'unspecified') return 'Host não informou provider/model; usando o padrão do motor'
  return 'Modelo real informado pelo host'
}

/** Ícone oficial do agente (opencode, antigravity, claude e demais agentes com ícone). */
export function engineIconTag(agent: string | undefined): string {
  const src = agentIconFor(agent)
  if (!src) return ''
  return `<img class="engine-icon" src="${esc(assetUrl(src))}" alt="" loading="lazy" draggable="false" />`
}

/** Nome real do motor para exibição: nunca devolve `"other"` cru. */
export function botEngineName(bot: BotNode): string {
  const raw = (bot.rawAgent ?? '').trim()
  return engineLabel(raw || bot.agent)
}

/** Modelo real confirmado do bot; `null` quando não há modelo real (nunca inventa). */
export function realBotModelText(bot: BotNode): string | null {
  if (!bot.modelStatus || bot.modelStatus === 'unspecified') return null
  const compact = compactModelLabel(bot.modelLabel)
  const short = compact ? shortModelName(compact) : ''
  const candidate = (short || (bot.modelLabel ?? '').trim()).trim()
  if (!candidate) return null
  if (/modelo\s+n[ãa]o\s+especificad/i.test(candidate)) return null
  return candidate
}

export function botEngineTitle(bot: BotNode): string {
  const model = realBotModelText(bot)
  const effort = classifyEffort(bot.effort)
  if (model) {
    return `Motor ${botEngineName(bot)} · ${bot.modelLabel}${effort ? ` · esforço: ${effort.text}` : ''} · ${modelStatusHint(bot.modelStatus)}`
  }
  return `Motor ${botEngineName(bot)} · ${modelStatusHint(bot.modelStatus)}`
}

export function enginePill(bot: BotNode): string {
  const title = botEngineTitle(bot)
  const cls = `pill ${bot.agent === 'antigravity' ? 'ag' : bot.agent === 'opencode' ? 'oc' : 'other'}`
  const raw = (bot.rawAgent ?? '').trim()
  const label = raw
    ? `${engineIconTag(raw)}${esc(engineLabel(raw))}`
    : `${engineIconTag(bot.agent)}${esc(engineLabel(bot.agent))}`
  return `<span class="${cls}" title="${esc(title)}">${label}</span>`
}

export function engineShortPill(bot: BotNode): string {
  const title = botEngineTitle(bot)
  const raw = (bot.rawAgent ?? '').trim()
  const src = agentIconFor(raw || bot.agent)
  const glyph = src
    ? `<img src="${esc(assetUrl(src))}" alt="" loading="lazy" draggable="false" />`
    : '<span class="sym-fallback" aria-hidden="true">⚙</span>'
  return `<span class="pill sym" title="${esc(title)}">${glyph}</span>`
}

export const EFFORT_WARN_SVG =
  '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.3 15.2 14H0.8L8 1.3zm-.75 4.7v4h1.5V6h-1.5zm0 5.2v1.5h1.5v-1.5h-1.5z"/></svg>'

export function botModelPill(bot: BotNode): string {
  const model = realBotModelText(bot)
  if (!model) return ''
  const display = shortModelDisplayName(model) || model
  const effort = classifyEffort(bot.effort)
  const title = `Modelo real: ${bot.modelLabel}${effort ? ` · esforço: ${effort.text}` : ''}`
  return `<span class="pill bot-model model is-default" title="${esc(title)}">${esc(display)}</span>`
}

export function effortPillTitle(effort: ClassifiedEffort, effortSource?: string | null): string {
  if (effort.tone === 'warn') {
    return `Esforço: ${effort.text} — abaixo do esperado`
  }
  const source = (effortSource ?? '').trim().toLowerCase()
  return source === 'default'
    ? `Esforço: ${effort.text} (padrão do modelo)`
    : `Esforço: ${effort.text}`
}

export function botEffortPill(bot: BotNode): string {
  const effort = classifyEffort(bot.effort)
  if (!effort) return ''
  const title = effortPillTitle(effort, bot.effortSource)
  if (effort.tone === 'warn') {
    return `<span class="pill eff-warn pa-effort" title="${esc(title)}">${EFFORT_WARN_SVG}${esc(effort.text)}</span>`
  }
  return `<span class="pill eff-neutral pa-effort" title="${esc(title)}">${esc(effort.text)}</span>`
}

export function botContextHealthLabel(health: BotContextHealth): string {
  if (health === 'red') return 'crítico'
  if (health === 'orange') return 'alerta'
  if (health === 'yellow') return 'atenção'
  return 'ok'
}

export function statusPill(status: string): string {
  const cls =
    status === 'needs-you'
      ? 'st-needs'
      : status === 'in-progress'
        ? 'st-work'
        : status === 'reviewing'
          ? 'st-rev'
          : status === 'waiting'
            ? 'st-wait'
            : status === 'blocked'
              ? 'st-error'
              : status === 'done'
                ? 'st-done'
                : 'st-idle'
  return `<span class="pill ${cls}" title="Status do item: ${esc(taskStatusLabel(status))}">${esc(taskStatusLabel(status))}</span>`
}

/** Coluna 1 da esteira: status semântico (Opção A) com o estágio preservado no tooltip. */
export function statusStageBadge(item: TaskFlowItem, stageLabels?: Record<string, string>): string {
  const tone =
    item.status === 'needs-you'
      ? 'needs'
      : item.status === 'blocked'
        ? 'error'
        : item.status === 'reviewing'
          ? 'rev'
          : item.status === 'waiting'
            ? 'wait'
            : item.status === 'in-progress'
              ? 'work'
              : item.status === 'done'
                ? 'done'
                : 'idle'
  const title = `Status: ${taskStatusLabel(item.status)} · Estágio: ${stageLongLabel(item.currentStage, stageLabels)}`
  const label =
    item.status === 'needs-you'
      ? `${needsYouGlyphHtml()} Precisa de você`
      : esc(taskStatusPillLabel(item.status))
  return `<span class="stage-badge sb-${tone}" title="${esc(title)}">${label}</span>`
}

export interface FlowStepperStep {
  label: string
  stages: string[]
}

export const FLOW_STEPPER_STATE_LABELS: Record<'done' | 'current' | 'pending', string> = {
  done: 'concluído',
  current: 'atual',
  pending: 'pendente'
}

/** Passos do stepper derivados dos estágios reais do domínio, agrupados pelo rótulo do funil. */
export function flowStepperSteps(stageLabels?: Record<string, string>): FlowStepperStep[] {
  const steps: FlowStepperStep[] = []
  const byLabel = new Map<string, FlowStepperStep>()
  for (const stage of KANBAN_STAGE_ORDER) {
    const label = stageLongLabel(stage, stageLabels)
    const existing = byLabel.get(label)
    if (existing) {
      existing.stages.push(stage)
      continue
    }
    const step: FlowStepperStep = { label, stages: [stage] }
    steps.push(step)
    byLabel.set(label, step)
  }
  return steps
}

/** Stepper visual compacto do estágio real do item (concluído / atual / pendente). */
export function flowStepperHtml(item: TaskFlowItem, stageLabels?: Record<string, string>): string {
  const currentStage = String(item.currentStage ?? '')
  const includeHumanGate = currentStage === 'human-gate' || item.status === 'needs-you'
  const steps = flowStepperSteps(stageLabels).filter(
    (step) => includeHumanGate || !step.stages.includes('human-gate')
  )
  let currentIndex = steps.findIndex((step) => step.stages.includes(currentStage))
  if (currentIndex < 0) {
    steps.push({ label: stageLongLabel(item.currentStage, stageLabels), stages: [currentStage] })
    currentIndex = steps.length - 1
  }
  const currentLabel = steps[currentIndex]?.label ?? stageLongLabel(item.currentStage, stageLabels)
  const ariaLabel = `Estágio atual: ${currentLabel} (${currentIndex + 1} de ${steps.length})`
  const segments = steps
    .map((step, index) => {
      const state = index < currentIndex ? 'done' : index === currentIndex ? 'current' : 'pending'
      const stepTitle = `${step.label} · ${FLOW_STEPPER_STATE_LABELS[state]}`
      return `<span class="flow-step is-${state}" data-flow-step="${index + 1}" data-flow-step-state="${state}" title="${esc(stepTitle)}" aria-hidden="true"></span>`
    })
    .join('')
  return `<span class="flow-stepper" role="img" data-dom-key="drawer-stage-stepper" data-flow-stepper="1" data-flow-stage="${esc(currentStage)}" aria-label="${esc(ariaLabel)}" title="${esc(ariaLabel)}">${segments}</span>`
}

export function prLabelShort(item: TaskFlowItem): string {
  if (item.linkedPrNumber != null) return `PR #${item.linkedPrNumber}`
  return prLabelForItem(item) || 'PR'
}

/** Pílula de PR clicável; `full` inclui o estado (`PR #67413 · Aberto`), nunca o objeto bruto. */
export function prPill(item: TaskFlowItem, full = false): string {
  if (item.linkedPrNumber == null && !item.linkedPrRef && !item.linkedPrUrl) return ''
  const label = full ? prLabelForItem(item) || prLabelShort(item) : prLabelShort(item)
  const tone = prStateTone(item.linkedPrState)
  const title = item.linkedPrUrl ?? label
  if (!item.linkedPrUrl) return `<span class="pr-pill ${tone}" title="${esc(title)}">${esc(label)}</span>`
  return `<a class="pr-pill ${tone}" data-open-external="${esc(item.linkedPrUrl)}" title="${esc(title)}">${esc(label)}${full ? ' ↗' : ''}</a>`
}

export function hostPill(host: string, hostDetail?: string, hostKind?: 'local' | 'ssh'): string {
  const kind = hostKind ?? hostKindOf(undefined, host)
  const icon = kind === 'ssh' ? '🌐' : '🖥'
  const title =
    kind === 'ssh'
      ? `Host SSH (remoto pareado)${hostDetail ? ` · ${hostDetail}` : ''}`
      : 'Runtime local (onde o Orca Desktop roda)'
  return `<span class="bot-meta-text host-meta ${kind}" title="${esc(title)}">${icon} ${esc(host)}</span>`
}

export function botHostBadgeHtml(bot: BotNode): string {
  const host = resolveBotHostEnvironment(bot)
  if (host.hostKind !== 'ssh') return ''
  return `<span class="bot-meta-text host-meta ssh" title="${esc(host.fullLabel)}"><span class="host-meta-icon" aria-hidden="true">🌐</span> <span class="host-meta-name">${esc(host.label)}</span></span>`
}

export function isHostChipActive(key: 'local' | 'ssh'): boolean {
  if (key === 'local') return panelState.hostFilter === HOST_FILTER_LOCAL
  return panelState.hostFilter === HOST_FILTER_SSH || panelState.hostFilter.startsWith(HOST_FILTER_ENV_PREFIX)
}

export function topSshHostFilterTarget(snap: TelemetrySnapshot | null): HostFilterValue {
  if (!snap) return HOST_FILTER_SSH
  const hostOptions = buildHostFilterOptions(snap.bots, snap.bots)
  if (hostOptions.environmentCount === 1 && !hostOptions.hasFallbackSsh) {
    const envOption = hostOptions.options.find(
      (option) => option.hostKind === 'ssh' && !option.isFallbackSsh && option.envKey
    )
    if (envOption) return envOption.value
  }
  return HOST_FILTER_SSH
}

/** Tipo de host de um worker (`hostKind` explícito ou inferido do rótulo legado). */
export function workerHostKind(worker: WorkerExecution): 'local' | 'ssh' {
  return hostKindOf(worker.hostKind, worker.hostId ?? worker.host)
}

export function workerAttentionSummary(worker: WorkerExecution): string {
  if (worker.failureSummary) return normalizeWorkerAlertText(worker.failureSummary)
  return normalizeWorkerAlertText(
    classifyWorkerAttention({
      state: worker.state,
      attentionCategories: worker.attentionCategories,
      permissionBlocked: worker.permissionBlocked,
      interrupted: worker.interrupted,
      lastMessage: worker.lastMessage
    }).summary ?? ''
  )
}

export function botAttentionKinds(bot: BotNode): Set<WorkerAttentionKind> {
  const kinds = new Set<WorkerAttentionKind>()
  for (const worker of bot.activeWorkers) {
    const kind = workerAttentionKind(worker)
    if (kind !== 'ok') kinds.add(kind)
  }
  return kinds
}

export function openItemsOf(bot: BotNode): TaskFlowItem[] {
  return (panelState.snapshot?.items ?? []).filter(
    (item) => item.ownerBotId === bot.id && item.status !== 'done'
  )
}

/** Item em `Needs you` mais recente/prioritário do bot (para o badge `? N` abrir o Drawer). */
export function needsYouItemForBot(bot: BotNode, snap: TelemetrySnapshot | null = panelState.snapshot): TaskFlowItem | undefined {
  const candidates = (snap?.items ?? []).filter(
    (item) => item.ownerBotId === bot.id && item.status === 'needs-you'
  )
  candidates.sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0) || b.number - a.number)
  return candidates[0]
}

/** Prévia de 1 linha da pergunta aberta real (`questionPreview` do snapshot ou derivada). */
export function itemQuestionPreview(item: TaskFlowItem): string {
  if (item.status !== 'needs-you') return ''
  const stored = (item.questionPreview ?? '').trim()
  if (stored) return questionPreviewText(stored)
  return questionPreviewText(item.question ?? '')
}

export function activePanelLocale(snap: TelemetrySnapshot | null = panelState.snapshot): PanelLocale {
  return resolvePanelLocale(snap?.language)
}

export function visibleItems(items: TaskFlowItem[], bots: BotNode[]): TaskFlowItem[] {
  return filterVisibleItems(items, bots, {
    selectedBotId: panelState.selectedBotId,
    engineFilter: panelState.engineFilter,
    quickFilter: panelState.quickFilter,
    botStateFilter: panelState.botStateFilter,
    excludeDone: true
  })
}

export function botMatchesErrorQuickFilter(bot: BotNode): boolean {
  const kinds = botAttentionKinds(bot)
  const hasBlockedItem = openItemsOf(bot).some((item) => item.status === 'blocked')
  return kinds.size > 0 || hasBlockedItem || bot.liveState === 'blocked'
}

export function botsInScope(bots: BotNode[]): BotNode[] {
  return bots.filter((bot) => {
    if (panelState.engineFilter === 'antigravity' && bot.agent !== 'antigravity') return false
    if (panelState.engineFilter === 'opencode' && bot.agent !== 'opencode') return false
    if (panelState.quickFilter === 'needs' && bot.needsYouCount === 0) return false
    if (panelState.quickFilter === 'working' && !isBotWorking(bot)) return false
    if (panelState.quickFilter === 'reviewing') {
      const hasReview =
        bot.liveState === 'reviewing' ||
        openItemsOf(bot).some((item) => item.status === 'reviewing')
      if (!hasReview) return false
    }
    if (
      panelState.quickFilter === 'waiting' &&
      bot.liveState !== 'waiting' &&
      !openItemsOf(bot).some((item) => item.status === 'waiting')
    ) {
      return false
    }
    if (panelState.quickFilter === 'error' && !botMatchesErrorQuickFilter(bot)) return false
    return true
  })
}

export function botFilterLabel(filter: BotStateFilter): string {
  switch (filter) {
    case 'working':
      return 'Trabalhando'
    case 'waiting-review':
      return 'Aguardando revisão'
    case 'non-idle':
      return 'Não ociosos'
    case 'all':
    default:
      return 'Todos'
  }
}

export function panelStrings(snap: TelemetrySnapshot | null = panelState.snapshot): PanelStrings {
  return getPanelStrings(activePanelLocale(snap))
}

export function ownerDisplayName(snap: TelemetrySnapshot): string {
  return snap.ownerName?.trim() || 'você'
}

/** Uma execução renderizada como thread: linha vertical + cabeçalho compacto + corpo recolhível. */
export function cleanBranchRef(branch?: string): string {
  return (branch ?? '').trim().replace(/^refs\/heads\//, '')
}

export function shortTarget(value: string, max = 56): string {
  const clean = value.replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  if (clean.length <= max) return clean
  if (!/\s/.test(clean)) {
    const tail = clean.split(/[\\/]/).filter(Boolean).pop() ?? clean
    if (tail.length <= max) return tail
  }
  return `${clean.slice(0, max - 1)}…`
}

export function brtTimeRangeText(usage: DispatchUsage): string {
  if (usage.timingStatus === 'completed') {
    return `${shortBrtTime(usage.dispatchedAtMs)} → ${shortBrtTime(usage.completedAtMs)} BRT`
  }
  if (usage.timingStatus === 'running') {
    return `${shortBrtTime(usage.dispatchedAtMs)} → em andamento`
  }
  const state = usage.workerState ? ` (${usage.workerState})` : ''
  return `${shortBrtTime(usage.dispatchedAtMs)} → sem fim registrado${state}`
}

export function dumpPartialTitle(usage: DispatchUsage, prefix: string): string {
  const state = usage.workerState ?? ''
  if (usage.timingStatus === 'completed') {
    return `${prefix}: ${formatBrasiliaHourMinute(usage.dispatchedAtMs)} → ${formatBrasiliaHourMinute(usage.completedAtMs)}${state ? ` · estado ${state}` : ''}`
  }
  if (usage.timingStatus === 'running') {
    return `${prefix}: ${formatBrasiliaHourMinute(usage.dispatchedAtMs)} → em andamento (parcial)${state ? ` · estado ${state}` : ''}`
  }
  return `${prefix}: ${formatBrasiliaHourMinute(usage.dispatchedAtMs)} → sem fim registrado${state ? ` (${state})` : ''} — não soma tempo`
}
