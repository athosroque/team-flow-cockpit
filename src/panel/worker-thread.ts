import { findAgentMailSenderBot, isStructWorkerHandle, parseAgentMail, resolveAgentMailSenderSession, resolveAgentMailSenderWorker, type AgentMailWorkerTarget, type ParsedAgentMail } from '../data/agent-mail'
import { isRunningExecution } from '../data/bot-card-activity'
import {
  chatParentActivityAtMs,
  chatParentContextLabel,
  chatParentMetaForWorker,
  chatParentTimeLabel
} from '../data/chat-parent'
import { resolveChatOrigin, type ChatOriginSender, type ChatOriginSource } from '../data/chat-origin'
import { getPanelStrings, type PanelStrings } from '../data/i18n'
import { cleanPedidoText, cleanPedidoTooltip, splitReturnSubjectBody, truncatePedidoText } from '../data/pedido-text'
import { friendlyWorkerLabel, friendlyWorkerTag, resolveLinkedItemForWorker, reviewStatusForItem, technicalIdCopyTitle } from '../data/subcard-view'
import { hasTaskChecklist, isTaskChecklistExpandable, resolveTaskChecklistExpanded, taskChecklistKey } from '../data/task-checklist-view'
import { renderTerminalPeekHtml, shouldOfferTerminalPeek } from '../data/terminal-peek-view'
import { formatDispatchDuration, formatTokenUsageBreakdown, formatTokenUsageInline, hasTokenUsage } from '../data/usage-format'
import { botContextHealth, botTokenUsageParts, cacheHitRate, effectiveContextCap, formatBotContextSummary, formatCapLabel, formatContextPercent, formatRoundToken, formatSeriesSummary } from '../data/usage-rounds'
import { classifyEffort, engineLabel, formatBrasiliaDateTime, hostDisplayOfBot, isWorkerFinishedByReturn, isRedundantWorkspaceBranch, isStaleOutput, resolveThresholds, shortModelDisplayName, shortModelName, stripRedundantItemTitlePrefix, taskStatusLabel, workerAttentionKind, workerReadableTitle, workerStateLabel, workerTerminalOutcome } from '../data/view-helpers'
import { type BotNode, type TokenRoundSeries, type TokenUsageSummary, type WorkerExecution, type WorkerToolLogEntry, type WorkerToolLogStatus } from '../types'
import { botChartHtml, cacheHitPillHtml } from './charts'
import { chatParentBarHtml, chatParentOriginKind, chatParentOriginOpenAttrs } from './chat-parent'
import { EFFORT_WARN_SVG, activePanelLocale, assetUrl, avatarHtml, botContextHealthLabel, chatOriginAvatarHtml, cleanBranchRef, currentWorkerOrdinalIndex, effortPillTitle, esc, hostPill, initials, itemOpenKey, modelStatusHint, panelStrings, realBotModelText, relativeNow, shortTarget, workerAttentionSummary, workerHostKind } from './shared'
import { panelState } from './state'
import { taskChecklistSlotHtml, workerChecklistOwnerId } from './task-checklist'
import { compactModelLabel, elapsedCompact, relativeAgo } from './time-format'

export function threadStatusLabel(worker: WorkerExecution): string {
  const kind = workerAttentionKind(worker)
  if (kind === 'permission') return '🔐 Permissão'
  if (kind === 'credit') return '💳 Sem crédito'
  if (kind === 'error') return '⚠ Erro'
  const terminal = workerTerminalOutcome(worker)
  if (terminal === 'succeeded') return 'Concluído'
  if (terminal === 'failed') return 'Falhou'
  if (terminal === 'stopped') return 'Interrompido'
  if (worker.state === 'working') return 'Executando'
  if (worker.state === 'waiting') return 'Aguardando'
  if (worker.state === 'succeeded') return 'Concluído'
  if (worker.state === 'failed') return 'Falhou'
  return workerStateLabel(worker.state)
}

export function threadStatusClass(worker: WorkerExecution, isHomeThread = false): string {
  if (workerAttentionKind(worker) !== 'ok') return 'st-error'
  const terminal = workerTerminalOutcome(worker)
  if (terminal === 'succeeded') return 'st-done'
  if (terminal === 'failed') return 'st-error'
  if (terminal === 'stopped') return 'st-wait'
  if (isRunningExecution(worker)) {
    if (isHomeThread) return 'st-work'
    return isHomeSession(worker) ? 'st-chat-active' : 'st-worker-active'
  }
  if (worker.state === 'working') return 'st-work'
  if (worker.state === 'waiting') return 'st-wait'
  if (worker.state === 'succeeded') return 'st-done'
  if (worker.state === 'failed') return 'st-error'
  return 'st-idle'
}

export function threadStatusTitle(worker: WorkerExecution): string {
  const kind = workerAttentionKind(worker)
  if (kind === 'ok') return threadStatusLabel(worker)
  const summary = workerAttentionSummary(worker)
  return summary ? `${threadStatusLabel(worker)} · ${summary}` : threadStatusLabel(worker)
}

export function staleHint(worker: WorkerExecution, now: number): string {
  if (worker.state !== 'working' || !worker.lastOutputAtMs) return ''
  // Sessões/workers estruturados sem PTY não têm stream de saída contínuo: o alerta de
  // saída parada fica reservado a terminais PTY com saída, evitando falso positivo em OpenCode.
  if (worker.structuredHostOwned === true) return ''
  const thresholds = resolveThresholds(panelState.snapshot?.thresholds)
  const staleThresholdMs = thresholds.staleOutputSeconds * 1000
  const stale = isStaleOutput(worker, now, staleThresholdMs)
  return `<span class="thread-stale" data-stale-at="${worker.lastOutputAtMs}" data-stale-ms="${staleThresholdMs}"${stale ? '' : ' hidden'} title="Última saída em ${esc(formatBrasiliaDateTime(worker.lastOutputAtMs))}">⏱ Sem saída <span data-relative-at="${worker.lastOutputAtMs}">${esc(relativeAgo(worker.lastOutputAtMs, now))}</span></span>`
}

/** Sub-nós recuados na linha vertical da thread (subagentes aninhados). */
export function childrenHtml(worker: WorkerExecution): string {
  if (!worker.children || worker.children.length === 0) return ''
  const nodes = worker.children
    .map(
      (child) => `
      <div class="thread-child">
        <span class="thread-child-dot"></span>
        <span class="thread-child-name" title="${esc(child.fullName ?? child.name)}">${esc(child.name)}</span>
        <span class="pill st-idle" title="${esc(child.agent)}">${esc(child.agent)}</span>
        <span class="thread-child-state">${esc(child.state)}</span>
        ${
          child.toolName
            ? `<span class="thread-child-tool" title="${esc(child.fullToolText ?? `${child.toolName}${child.toolInput ? `: ${child.toolInput}` : ''}`)}">${esc(child.toolName)}${child.toolInput ? `: ${esc(child.toolInput)}` : ''}</span>`
            : ''
        }
      </div>`
    )
    .join('')
  return `<div class="thread-children" data-dom-key="thread-children:${esc(worker.dispatchId)}">${nodes}</div>`
}

export function toolPillHtml(toolName?: string, toolInput?: string, fullText?: string): string {
  const rawName = (toolName ?? '').trim()
  const name = rawName.toLowerCase()
  const input = (toolInput ?? '').trim()
  let icon = '🔧'
  let action = rawName || 'Ferramenta'
  if (
    name.includes('terminal') ||
    name === 'bash' ||
    name === 'shell' ||
    name === 'exec_command' ||
    name === 'run_command' ||
    name === 'powershell' ||
    name === 'cmd'
  ) {
    icon = '⚙'; action = 'Terminal'
  } else if (name.includes('read') || name.includes('cat') || name.includes('view')) {
    icon = '📄'; action = 'Lendo'
  } else if (name.includes('edit') || name.includes('write') || name.includes('replace') || name.includes('patch')) {
    icon = '✏️'; action = 'Editando'
  } else if (name.includes('search') || name.includes('grep') || name.includes('glob') || name.includes('find')) {
    icon = '🔎'; action = 'Buscando'
  } else if (name.includes('web') || name.includes('fetch') || name.includes('http') || name.includes('browser')) {
    icon = '🌐'; action = 'Web'
  } else if (name.includes('agent') || name.includes('task') || name.includes('dispatch') || name.includes('subagent')) {
    icon = '🤖'; action = 'Subagente'
  }
  const target = shortTarget(input, 56)
  const label = target ? `${action} · ${target}` : action
  const title = fullText || (input ? `${rawName || 'tool'}: ${input}` : (rawName || action))
  return `<span class="tool-pill" title="${esc(title)}"><span class="tool-pill-icon" aria-hidden="true">${icon}</span><span class="tool-pill-text">${esc(label)}</span></span>`
}

export interface WorkerModelDisplay {
  text: string
  className: string
  title: string
}

/** Sessão Home (`session:`) não é worker supervisionado (`ctx_...`). */
export function isHomeSession(worker: WorkerExecution): boolean {
  return worker.kind === 'session' || worker.dispatchId.startsWith('session:')
}

/** Subtítulo monoespaçado do modelo real, sempre em tom neutro (sem alerta visual de modelo). */
export function workerModelDisplay(worker: WorkerExecution): WorkerModelDisplay {
  const status = worker.modelStatus
  const compact = status === 'unspecified' ? '' : compactModelLabel(worker.modelLabel)
  if (!compact) {
    if (worker.agent === 'antigravity') {
      return {
        text: 'antigravity · padrão',
        className: 'is-default',
        title: `Modelo: Antigravity · padrão do motor (${modelStatusHint(status)})`
      }
    }
    if (worker.agent === 'opencode') {
      return {
        text: 'opencode · padrão',
        className: 'is-default',
        title: `Modelo: OpenCode · padrão do motor (${modelStatusHint(status)})`
      }
    }
    const fallbackCompact = compactModelLabel(worker.modelLabel) || engineLabel(worker.agent)
    const fallbackText = isHomeSession(worker)
      ? fallbackCompact
      : shortModelName(fallbackCompact) || fallbackCompact
    return {
      text: fallbackText,
      className: 'is-default',
      title: `Modelo: ${fallbackText} · ${modelStatusHint(status)}`
    }
  }
  const mapped = shortModelDisplayName(compact)
  const display = mapped || (isHomeSession(worker) ? compact : shortModelName(compact) || compact)
  return {
    text: display,
    className: 'is-default',
    title: `Modelo real: ${worker.modelLabel}`
  }
}

function comparableModelText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** `true` quando o modelo+esforço do chat já é idêntico ao header do card do bot. */
export function workerModelMatchesBotHeader(worker: WorkerExecution, bot: BotNode): boolean {
  const workerKey =
    comparableModelText(compactModelLabel(worker.modelLabel ?? '')) ||
    comparableModelText(workerModelDisplay(worker).text)
  const botKey =
    comparableModelText(compactModelLabel(bot.modelLabel ?? '')) ||
    comparableModelText(realBotModelText(bot) ?? '')
  if (!workerKey || !botKey || workerKey !== botKey) return false
  const workerEffort = classifyEffort(worker.effort)?.text ?? ''
  const botEffort = classifyEffort(bot.effort)?.text ?? ''
  return workerEffort === botEffort
}

export function effortMiniPillHtml(
  effort: string | null | undefined,
  effortSource?: string | null
): string {
  const info = classifyEffort(effort)
  if (!info) return ''
  const title = effortPillTitle(info, effortSource)
  if (info.tone === 'warn') {
    return `<span class="mini-warn" title="${esc(title)}">${EFFORT_WARN_SVG}${esc(info.text)}</span>`
  }
  return `<span class="mini-neutral" title="${esc(title)}">${esc(info.text)}</span>`
}

export function workerUsageTokensPill(worker: WorkerExecution): string {
  const tokens = workerIsolatedTokens(worker)
  if (!tokens || !hasTokenUsage(tokens)) return ''
  const partialWarn = worker.usage?.timingStatus === 'no-end'
  const partialLabel =
    partialWarn || worker.usage?.tokensPartial ? ' (parciais)' : ''
  const scope = isHomeSession(worker) ? 'Tokens do chat' : 'Tokens do worker'
  const title = `${scope}${partialLabel}: ${formatTokenUsageBreakdown(tokens)}`
  return `<span class="mini-tokens" title="${esc(title)}">${esc(formatTokenUsageInline(tokens))}</span>`
}

/** Duração total da sessão/worker (fica só no tooltip do timer e no canto do gráfico expandido). */
export function workerTotalDurationText(worker: WorkerExecution): string {
  if (isHomeSession(worker) || !worker.usage) return ''
  const duration = formatDispatchDuration(worker.usage, relativeNow())
  return duration && duration !== '—' ? `total ${duration}` : ''
}

export function workerModelHtml(worker: WorkerExecution): string {
  const display = workerModelDisplay(worker)
  return `<span class="thread-model-group"><span class="thread-model ${display.className}" title="${esc(display.title)}">${esc(display.text)}</span>${effortMiniPillHtml(worker.effort, worker.effortSource)}</span>`
}

/** Estado compartilhado do subcard (chevron e pílula `ctx … ▾` alternam o mesmo id). */
export function isThreadExpanded(worker: WorkerExecution): boolean {
  return (
    panelState.expandedThreads.has(worker.dispatchId) ||
    Boolean(worker.permissionBlocked) ||
    Boolean(worker.interrupted)
  )
}

/** Série isolada da execução (nunca herda `bot.chatRounds` nem outra execução). */
export function workerIsolatedSeries(worker: WorkerExecution): TokenRoundSeries | undefined {
  const series = worker.rounds ?? worker.usage?.rounds
  if (!series || series.total <= 0 || series.rounds.length === 0) return undefined
  return series
}

export function workerIsolatedTokens(worker: WorkerExecution): TokenUsageSummary | undefined {
  return worker.tokens ?? worker.usage?.tokens
}

export function workerIsolatedMisses(
  worker: WorkerExecution,
  series: TokenRoundSeries | undefined
): number {
  if (typeof worker.cacheMisses === 'number' && Number.isFinite(worker.cacheMisses)) {
    return worker.cacheMisses
  }
  return typeof series?.missCount === 'number' && Number.isFinite(series.missCount)
    ? series.missCount
    : 0
}

export function workerContextCap(worker: WorkerExecution): number {
  const cap = worker.modelContextLimit
  return effectiveContextCap(
    typeof cap === 'number' && Number.isFinite(cap) && cap > 0 ? cap : undefined
  )
}

export const WORKER_TREE_ALERT_CONTEXT_PCT = 50

export type WorkerTreeTone = 'healthy' | 'alert'

function workerContextAlert(worker: WorkerExecution, series: TokenRoundSeries | undefined): boolean {
  if (!series) return false
  const cap = workerContextCap(worker)
  if (!(cap > 0)) return false
  return [series.lastContext, series.peakContext].some(
    (context) =>
      typeof context === 'number' &&
      Number.isFinite(context) &&
      context >= 0 &&
      (context / cap) * 100 >= WORKER_TREE_ALERT_CONTEXT_PCT
  )
}

/** Arquétipo do dot da árvore limpa: âmbar para contexto >= 50% ou cache miss, verde caso contrário. */
export function workerTreeTone(worker: WorkerExecution): WorkerTreeTone {
  const series = workerIsolatedSeries(worker)
  const misses = workerIsolatedMisses(worker, series)
  const rawMisses =
    typeof worker.cacheMisses === 'number' && Number.isFinite(worker.cacheMisses)
      ? worker.cacheMisses
      : 0
  return misses > 0 || rawMisses > 0 || workerContextAlert(worker, series)
    ? 'alert'
    : 'healthy'
}

/** Pílula única do subcard: `ctx 275,0k · 28% · 64r ▾` — abre o painel do Gráfico + telemetria. */
export function workerMetricsToggleHtml(worker: WorkerExecution): string {
  const series = workerIsolatedSeries(worker)
  if (!series) return ''
  const cap = workerContextCap(worker)
  const health = botContextHealth(series.lastContext, cap)
  const expanded = panelState.expandedThreadCharts.has(worker.dispatchId)
  const label = `ctx ${formatRoundToken(series.lastContext)} · ${formatContextPercent(series.lastContext, cap)} · ${series.total}r`
  const kindLabel = isHomeSession(worker) ? 'Chat' : 'Worker'
  const title = [
    `${kindLabel} · métricas isoladas desta execução (${formatSeriesSummary(series, cap)})`,
    `saúde ${botContextHealthLabel(health)}`,
    expanded ? 'Clique para recolher o gráfico e a telemetria' : 'Clique para expandir o gráfico e a telemetria'
  ].join(' · ')
  const active = expanded ? ' is-open' : ''
  return `<button type="button" class="pill metrics-dd-btn ctx-pill ctx-tone-${health}${active}" data-toggle-thread-chart="${esc(worker.dispatchId)}" aria-expanded="${expanded ? 'true' : 'false'}" title="${esc(title)}">${esc(label)} <span class="metrics-dd-caret" aria-hidden="true">▾</span></button>`
}

/** Badge compacto de cache miss só com o gráfico fechado (aberto destaca a rodada em âmbar). */
export function workerMissCompactHtml(worker: WorkerExecution): string {
  const series = workerIsolatedSeries(worker)
  if (!series || isThreadExpanded(worker) || panelState.expandedThreadCharts.has(worker.dispatchId)) {
    return ''
  }
  const misses = workerIsolatedMisses(worker, series)
  if (misses <= 0) return ''
  const title = `Queda de prompt cache em ${misses} rodada${misses === 1 ? '' : 's'} desta execução: contexto reenviado como entrada nova`
  return `<span class="pill miss-alert worker-miss-badge" title="${esc(title)}">⚠ ${misses}×</span>`
}

export function workerTokensBreakdownPill(tokens: TokenUsageSummary, kindLabel: string): string {
  if (!hasTokenUsage(tokens)) return ''
  const parts = botTokenUsageParts(tokens)
  const title = `Tokens isolados ${kindLabel}: ${formatTokenUsageBreakdown(tokens)}`
  return `<span class="bot-tokens" title="${esc(title)}"><span class="t-up">↑ ${esc(parts.up)}</span> <span class="sep">·</span> <span class="t-cache">↻ ${esc(parts.cache)}</span> <span class="sep">·</span> <span class="t-down">↓ ${esc(parts.down)}</span></span>`
}

/** Painel do Gráfico do subcard: cabeçalho interno com telemetria completa + barras Base + Δ. */
export function workerTelemetryHtml(worker: WorkerExecution, friendlyLabel?: string): string {
  const series = workerIsolatedSeries(worker)
  const tokens = workerIsolatedTokens(worker)
  const hasTokens = Boolean(tokens && hasTokenUsage(tokens))
  const kindLabel = isHomeSession(worker) ? 'Chat' : 'Worker'
  const chartLabel = friendlyLabel || kindLabel
  if (!series || !panelState.expandedThreadCharts.has(worker.dispatchId)) return ''
  const cap = workerContextCap(worker)
  const lastContext = series.lastContext
  const health = botContextHealth(lastContext, cap)
  const misses = workerIsolatedMisses(worker, series)
  const lastAt = series.rounds.length > 0 ? series.rounds[series.rounds.length - 1]?.atMs : undefined
  const ctxTitle = [
    `Contexto da última rodada (${kindLabel} isolado) vs teto efetivo ${formatCapLabel(cap)}: ${formatBotContextSummary(lastContext, cap)}`,
    `mediana ${formatRoundToken(series.medianContext)} · pico ${formatRoundToken(series.peakContext)} (#${series.peakRound} · ${formatContextPercent(series.peakContext, cap)} do teto)`,
    `saúde ${botContextHealthLabel(health)}`,
    ...(lastAt ? [`última rodada ${formatBrasiliaDateTime(lastAt)}`] : [])
  ].join(' · ')
  const ctxPill = `<span class="pill ctx-pill ctx-tone-${health}" title="${esc(ctxTitle)}"><span class="ctx-k">ctx</span> <span class="ctx-value">${esc(formatBotContextSummary(lastContext, cap))}</span></span>`
  const tokensPill = hasTokens && tokens ? workerTokensBreakdownPill(tokens, kindLabel) : ''
  const cacheHitHtml = cacheHitPillHtml(
    cacheHitRate(tokens, {
      roundCount: series.total,
      partial: worker.usage?.tokensPartial === true
    }),
    tokens,
    `Cache hit do ${kindLabel} isolado`
  )
  const missPill =
    misses > 0
      ? `<span class="pill miss-alert" title="${esc(`Queda de prompt cache em ${misses} rodada${misses === 1 ? '' : 's'} desta execução (> 1) ao longo da série: contexto reenviado como entrada nova`)}">⚠ ${misses}× cache miss</span>`
      : ''
  const parentBot = panelState.snapshot?.bots.find((bot) => bot.id === worker.parentBotId)
  const providerRaw = String(
    worker.agent !== 'other' ? worker.agent : parentBot?.liveProvider ?? parentBot?.agent ?? ''
  ).toLowerCase()
  const roundDetail = {
    provider: (providerRaw.includes('antigravity') || providerRaw.includes('gemini')
      ? 'antigravity'
      : 'opencode') as 'opencode' | 'antigravity',
    sessionId: (worker.chatId ?? worker.agentSessionId ?? '').trim(),
    scopeKey: `thread:${worker.dispatchId}`
  }
  return `<div class="thread-chart-panel" data-thread-chart-panel="${esc(worker.dispatchId)}" data-dom-key="thread-chart-panel:${esc(worker.dispatchId)}">
      <div class="thread-chart-telemetry" data-thread-telemetry="${esc(worker.dispatchId)}">${ctxPill}${tokensPill}${cacheHitHtml}${missPill}</div>
      ${botChartHtml({ name: chartLabel, chatScopeLabel: chartLabel }, series, cap, false, {
        hideScopePrefix: true,
        rightLabel: workerTotalDurationText(worker),
        roundDetail
      })}
    </div>`
}

/** Toggle compacto `▸ ☑ X/Y` na Linha 3 quando a sessão/worker tem tarefas registradas. */
export function workerTaskToggleHtml(worker: WorkerExecution): string {
  if (!hasTaskChecklist(worker.tasks)) return ''
  const checklist = worker.tasks
  const owner = workerChecklistOwnerId(worker)
  const key = taskChecklistKey('worker', owner)
  const done = Number.isFinite(checklist.done) ? Math.round(checklist.done) : 0
  const total = Number.isFinite(checklist.total) ? Math.round(checklist.total) : 0
  if (!isTaskChecklistExpandable(checklist)) {
    const title = `${panelStrings().tasksSummaryOnlyHint} · ${done}/${total}`
    return `<span class="thread-tasks-toggle is-static" title="${esc(title)}">☑ ${done}/${total}</span>`
  }
  const expanded = resolveTaskChecklistExpanded(
    key,
    false,
    panelState.expandedTaskChecklists,
    panelState.collapsedTaskChecklists
  )
  const arrow = expanded ? '▾' : '▸'
  const title = `${expanded ? 'Recolher' : 'Expandir'} tarefas ${done}/${total}`
  return `<button type="button" class="thread-tasks-toggle" data-toggle-thread-tasks="${esc(key)}" aria-expanded="${expanded ? 'true' : 'false'}" title="${esc(title)}" aria-label="${esc(title)}">${arrow} ☑ ${done}/${total}</button>`
}

/** Só repete o badge de host na thread quando ele difere do host do bot. */
export function workerHostDiffers(worker: WorkerExecution, bot: BotNode): boolean {
  const botHost = hostDisplayOfBot(bot)
  if (bot.hostId && worker.hostId) return bot.hostId !== worker.hostId
  return workerHostKind(worker) !== botHost.hostKind
}

export function agentMailSenderBot(
  mail: ParsedAgentMail
): Pick<BotNode, 'name' | 'avatar' | 'accentHex'> | undefined {
  if (mail.senderKind === 'owner-item' || mail.senderKind === 'worker') return undefined
  const sessionTarget = resolveAgentMailSenderSession(
    mail.senderSessionId,
    panelState.snapshot?.sessionBots,
    panelState.snapshot?.bots ?? []
  )
  if (sessionTarget) {
    return {
      name: sessionTarget.name,
      avatar: sessionTarget.avatar ?? { kind: 'fallback', src: null },
      accentHex: sessionTarget.accentHex ?? '#475569'
    }
  }
  return findAgentMailSenderBot(mail.senderName, panelState.snapshot?.bots ?? [], mail.senderBotId, mail.senderSessionId, panelState.snapshot?.sessionBots)
}

export function agentMailWorkerTarget(mail: ParsedAgentMail): AgentMailWorkerTarget | undefined {
  if (mail.senderKind !== 'worker') return undefined
  const workers = (panelState.snapshot?.bots ?? []).flatMap((bot) => bot.activeWorkers ?? [])
  return resolveAgentMailSenderWorker(mail.senderWorkerId, workers)
}

export function agentMailOwnerName(): string {
  return panelState.snapshot?.ownerName?.trim() || 'Você'
}

export interface AgentMailPedidoOptions {
  senderOverride?: ChatOriginSender
  duplicateSubject?: string | null
}

function isGenericAgentMailSender(value: string | null | undefined): boolean {
  const clean = (value ?? '').trim().toLowerCase()
  return !clean || clean === 'agente orca' || clean === 'agente' || clean === 'worker'
}

function comparablePedidoText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?:\s*(?:\.{3,}|…))+$/u, '')
    .trim()
    .toLowerCase()
}

const MIN_TRUNCATED_PEDIDO_PREFIX = 12
const MIN_STEM_PEDIDO_PREFIX = 16

function hasTrailingPedidoEllipsis(value: string): boolean {
  return /(?:\.{3,}|…)\s*$/u.test(value.trim())
}

export function isDuplicatePedidoSubject(subjectFull: string, duplicateSubject: string): boolean {
  const subNorm = comparablePedidoText(subjectFull)
  const dupNorm = comparablePedidoText(duplicateSubject)
  if (!subNorm || !dupNorm) return false
  if (subNorm === dupNorm) return true
  if (subNorm.length >= MIN_TRUNCATED_PEDIDO_PREFIX && dupNorm.startsWith(subNorm)) return true
  if (subNorm.startsWith(dupNorm)) {
    if (dupNorm.length >= MIN_TRUNCATED_PEDIDO_PREFIX && hasTrailingPedidoEllipsis(duplicateSubject)) {
      return true
    }
    if (dupNorm.length >= MIN_STEM_PEDIDO_PREFIX) return true
  }
  return false
}

function lineDuplicatesPedidoSubject(
  line: string,
  subject: string,
  duplicateSubject: string
): boolean {
  if (isDuplicatePedidoSubject(line, subject)) return true
  return Boolean(duplicateSubject) && isDuplicatePedidoSubject(line, duplicateSubject)
}

function complementaryMailBodyText(
  mail: ParsedAgentMail,
  subject: string,
  duplicateSubject = ''
): string {
  const subjectNorm = comparablePedidoText(subject)
  const parts: string[] = []
  for (const line of (mail.fullPrompt ?? '').split(/\r?\n/)) {
    const raw = line.trim()
    if (!raw) continue
    if (/^[\s─\-:|]+$/.test(raw)) continue
    if (/\bFrom\s*:/i.test(raw) || /\bSubject\s*:/i.test(raw)) continue
    if (/\bORCA_SESSION_ID\b|\bORCA:ITEMS\b|\bSTRUCTWORKER/i.test(raw)) continue
    let cleaned = cleanPedidoTooltip(raw) ?? raw
    if (!cleaned) continue
    if (comparablePedidoText(cleaned) === subjectNorm) continue
    cleaned = stripDuplicatePedidoPrefix(cleaned, subject).trim()
    if (!cleaned) continue
    if (duplicateSubject) {
      cleaned = stripDuplicatePedidoPrefix(cleaned, duplicateSubject).trim()
      if (!cleaned) continue
    }
    if (lineDuplicatesPedidoSubject(cleaned, subject, duplicateSubject)) continue
    parts.push(cleaned)
  }
  const text = parts.join(' ').trim()
  if (!text || comparablePedidoText(text) === subjectNorm) return ''
  return lineDuplicatesPedidoSubject(text, subject, duplicateSubject) ? '' : text
}

function stripLeadingPedidoPrefix(raw: string, subjectNorm: string): string | undefined {
  const chars = Array.from(raw)
  let norm = ''
  let matchedCount = -1
  for (let index = 0; index < chars.length; index += 1) {
    const folded = chars[index].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    for (const piece of folded) {
      if (/\s/.test(piece)) {
        if (!norm || norm.endsWith(' ')) continue
        norm += ' '
      } else {
        norm += piece
      }
    }
    const trimmed = norm.trim()
    if (matchedCount < 0) {
      if (trimmed === subjectNorm) matchedCount = index + 1
      else if (!subjectNorm.startsWith(trimmed)) return undefined
    } else if (trimmed !== subjectNorm) {
      break
    }
  }
  if (matchedCount < 0) return undefined
  return raw.slice(chars.slice(0, matchedCount).join('').length)
}

function stripDuplicatePedidoPrefix(raw: string, subject: string): string {
  const subjectNorm = comparablePedidoText(subject)
  if (!subjectNorm) return raw
  const rawNorm = comparablePedidoText(raw)
  if (!rawNorm) return raw
  if (rawNorm === subjectNorm) return ''
  if (rawNorm.length >= MIN_TRUNCATED_PEDIDO_PREFIX && subjectNorm.startsWith(rawNorm)) return ''
  if (rawNorm.startsWith(subjectNorm)) {
    const withoutPrefix = stripLeadingPedidoPrefix(raw, subjectNorm)
    const rest = (withoutPrefix ?? '').replace(/^[\s·:;\-–—]+/, '').trim()
    if (!rest) return ''
    return comparablePedidoText(rest) === subjectNorm ? '' : rest
  }
  return raw
}

function normalizeReturnWords(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Remove do início do corpo um prefixo/título que já aparece no assunto do Retorno. */
function stripRepeatedReturnPrefix(body: string, ...titles: string[]): string {
  const text = body.trim()
  if (!text) return ''
  const titleNorms = titles
    .filter((title): title is string => typeof title === 'string' && title.trim().length > 0)
    .map(normalizeReturnWords)
    .filter(Boolean)
  if (titleNorms.length === 0) return text
  const words = Array.from(text.matchAll(/\S+/gu))
  const prefixParts: string[] = []
  let bestEnd = -1
  for (const match of words) {
    const token = normalizeReturnWords(match[0])
    if (!token) continue
    prefixParts.push(token)
    const prefixNorm = prefixParts.join(' ')
    const contained = titleNorms.some((title) => ` ${title} `.includes(` ${prefixNorm} `))
    if (contained && prefixNorm.length >= 12 && prefixParts.length >= 2) {
      bestEnd = (match.index ?? 0) + match[0].length
      continue
    }
    if (prefixNorm.length >= 12 && prefixParts.length >= 2 && !contained) break
  }
  if (bestEnd < 0) return text
  const rest = text
    .slice(bestEnd)
    .replace(/^[\s·:;,\-–—()[\]{}]+/u, '')
    .trim()
  if (!rest) return ''
  const restNorm = normalizeReturnWords(rest)
  if (titleNorms.some((title) => title === restNorm)) return ''
  return rest
}

export function agentMailSenderName(
  mail: ParsedAgentMail,
  senderOverride?: ChatOriginSender
): string {
  const overrideName = (senderOverride?.name ?? '').trim()
  if (mail.senderKind === 'owner-item') return agentMailOwnerName()
  if (mail.senderKind === 'worker') {
    const targetName = agentMailWorkerTarget(mail)?.name?.trim()
    if (targetName) return targetName
    const parsed = mail.senderName?.trim()
    return parsed && !isStructWorkerHandle(parsed) ? parsed : 'Worker'
  }
  const botName = agentMailSenderBot(mail)?.name?.trim()
  if (botName) return botName
  const parsed = (mail.senderName ?? '').trim()
  if (overrideName && isGenericAgentMailSender(parsed)) return overrideName
  return parsed || overrideName
}

export function agentMailAvatarHtml(
  mail: ParsedAgentMail,
  senderOverride?: ChatOriginSender
): string {
  if (mail.senderKind === 'owner-item') {
    const ownerLabel = agentMailOwnerName()
    return `<span class="pedido-mail-avatar-fallback" aria-hidden="true">${esc(initials(ownerLabel).slice(0, 1))}</span>`
  }
  if (mail.senderKind === 'worker') {
    return `<span class="pedido-mail-avatar-fallback" aria-hidden="true">WK</span>`
  }
  const senderBot = agentMailSenderBot(mail)
  if (senderBot) return avatarHtml(senderBot.avatar, senderBot.accentHex, senderBot.name, 'xs')
  if (senderOverride && isGenericAgentMailSender(mail.senderName)) {
    return avatarHtml(
      { kind: 'asset', src: senderOverride.avatarSrc },
      senderOverride.accentHex,
      senderOverride.name,
      'xs'
    )
  }
  return `<span class="pedido-mail-avatar-fallback" aria-hidden="true">${esc(initials(mail.senderName))}</span>`
}

export function agentMailPedidoHtml(
  mail: ParsedAgentMail,
  domKey?: string,
  options: AgentMailPedidoOptions = {}
): string {
  const str = panelStrings()
  const keyAttr = domKey ? ` data-dom-key="${esc(domKey)}"` : ''
  const ownerItem = mail.senderKind === 'owner-item'
  const workerReturn = mail.mailType === 'worker_done'
  const blockLabel = workerReturn ? str.mailWorkerReturnLabel : str.mailRequestLabel
  const blockTitle = workerReturn ? str.mailWorkerReturnTitle : str.mailRequestLabel
  const typeLabel = ownerItem
    ? mail.itemNumber != null
      ? `Item #${mail.itemNumber}`
      : 'Item'
    : mail.mailType
  const typeTitle = ownerItem
    ? `Notificação de item do dono${mail.itemNumber != null ? ` #${mail.itemNumber}` : ''}`
    : `Tipo de mensagem: ${mail.mailType}`
  const typeChip = typeLabel
    ? `<span class="pedido-mail-type" title="${esc(typeTitle)}">${esc(typeLabel)}</span>`
    : ''
  const senderName =
    cleanPedidoTooltip(agentMailSenderName(mail, options.senderOverride)) ?? 'Agente'
  const duplicateSubject = cleanPedidoTooltip(options.duplicateSubject ?? '')
  const rawSubjectClean = cleanPedidoTooltip(mail.subject) || senderName
  const splitReturn = splitReturnSubjectBody(
    rawSubjectClean,
    complementaryMailBodyText(mail, rawSubjectClean, duplicateSubject)
  )
  const subjectFull = cleanPedidoTooltip(splitReturn.subject) || senderName
  const subjectIsDuplicate = Boolean(
    subjectFull && duplicateSubject && isDuplicatePedidoSubject(subjectFull, duplicateSubject)
  )
  const complement = splitReturn.body
  const extra = workerReturn
    ? complement
      ? stripRepeatedReturnPrefix(complement, subjectFull, duplicateSubject)
      : ''
    : subjectIsDuplicate
      ? complement
      : ''
  const subject = subjectIsDuplicate ? '' : truncatePedidoText(subjectFull)
  const extraVisible = extra ? truncatePedidoText(extra) : ''
  const tooltip =
    cleanPedidoTooltip(`${senderName}${typeLabel ? ` (${typeLabel})` : ''}: ${subjectFull}`) ??
    senderName
  const subjectHtml = subject
    ? `<span class="pedido-mail-subject" title="${esc(tooltip)}">${esc(subject)}</span>`
    : ''
  const extraHtml = extraVisible
    ? `<span class="pedido-mail-extra" title="${esc(extra)}">${esc(extraVisible)}</span>`
    : ''
  const returnSeparator = subjectHtml && extraHtml ? '\n' : ''
  return `<div class="thread-line pedido-mail-line"${keyAttr}><span class="k" title="${esc(blockTitle)}">${esc(blockLabel)}</span><div class="pedido-mail"><div class="pedido-mail-sender"><span class="pedido-mail-avatar-slot">${agentMailAvatarHtml(mail, options.senderOverride)}</span><span class="pedido-mail-name" title="${esc(senderName)}">${esc(senderName)}</span>${typeChip}</div>${subjectHtml}${returnSeparator}${extraHtml}</div></div>`
}

export interface WorkerWorkspaceTarget {
  workspaceId: string
  branch: string
  identityKey?: string
  hostId?: string
  agentSessionId?: string
}

/** Workspace abrível do subcard: exige execução ativa e worktree válida (nunca encerrado/removido). */
export function workerWorkspaceTarget(worker: WorkerExecution): WorkerWorkspaceTarget | undefined {
  const workspaceId = (worker.workspaceId ?? '').trim()
  if (!workspaceId) return undefined
  if (worker.state === 'succeeded' || worker.state === 'failed') return undefined
  if (worker.worktreeExists === false) return undefined
  const agentSessionId = (worker.agentSessionId ?? '').trim()
  return {
    workspaceId,
    branch: worker.worktreeBranch ?? '',
    ...(worker.worktreeIdentityKey ? { identityKey: worker.worktreeIdentityKey } : {}),
    ...(worker.hostId ? { hostId: worker.hostId } : {}),
    ...(agentSessionId ? { agentSessionId } : {})
  }
}

export function workerWorkspaceDataAttrs(worker: WorkerExecution, target: WorkerWorkspaceTarget): string {
  return [
    `data-open-workspace="${esc(target.workspaceId)}"`,
    `data-workspace-branch="${esc(target.branch)}"`,
    ...(target.identityKey ? [`data-workspace-identity="${esc(target.identityKey)}"`] : []),
    ...(target.hostId ? [`data-workspace-host="${esc(target.hostId)}"`] : []),
    ...(target.agentSessionId ? [`data-agent-session-id="${esc(target.agentSessionId)}"`] : []),
    `data-open-dispatch="${esc(worker.dispatchId)}"`,
    'data-open-exec-state="active"'
  ].join(' ')
}

export function hasWorkerToolLog(worker: WorkerExecution): boolean {
  if (worker.kind !== 'worker') return false
  return worker.state === 'working' || worker.state === 'waiting'
}

export function workerToolLogKey(worker: WorkerExecution): string {
  const dispatchId = typeof worker.dispatchId === 'string' ? worker.dispatchId.trim() : ''
  if (dispatchId) return dispatchId
  const legacyId = (worker as unknown as { id?: unknown }).id
  return typeof legacyId === 'string' ? legacyId.trim() : ''
}

export function toolLogStatusLabel(status: WorkerToolLogStatus): string {
  if (status === 'live') return 'vivo'
  if (status === 'error') return 'erro'
  return 'ok'
}

export function toolLogEntryTimeText(entry: WorkerToolLogEntry): string {
  const time = (entry.timeBrt ?? '').trim()
  if (!time) return ''
  return /brt/i.test(time) ? time : `${time} BRT`
}

export function toolLogEntryHtml(entry: WorkerToolLogEntry, workerKey: string, index: number): string {
  const targetRaw = entry.target ?? ''
  const targetShort = shortTarget(targetRaw, 42)
  const statusLabel = toolLogStatusLabel(entry.status)
  return `<div class="tool-log-entry" data-dom-key="tool-log-entry:${esc(workerKey)}:${index}" data-tool-log-status="${esc(entry.status)}">
      <span class="tool-log-time">${esc(toolLogEntryTimeText(entry))}</span>
      <span class="tool-log-tool" title="${esc(entry.tool)}">${esc(entry.tool)}</span>
      <span class="tool-log-target" title="${esc(targetRaw)}">${esc(targetShort || '—')}</span>
      <span class="tool-log-status is-${esc(entry.status)}">${esc(statusLabel)}</span>
    </div>`
}

export function workerToolLogToggleHtml(worker: WorkerExecution): string {
  if (!hasWorkerToolLog(worker)) return ''
  const key = workerToolLogKey(worker)
  if (!key) return ''
  const expanded = panelState.expandedToolLogs.has(key)
  const arrow = expanded ? '▾' : '▸'
  const title = expanded
    ? 'Recolher mini-log das últimas tools'
    : 'Expandir mini-log das últimas 5 tools'
  return `<div class="thread-tool-log-line" data-dom-key="thread-tool-log-line:${esc(key)}"><button type="button" class="thread-tool-log-toggle" data-toggle-tool-log="${esc(key)}" aria-expanded="${expanded ? 'true' : 'false'}" title="${esc(title)}">${arrow} Tools</button></div>`
}

export function workerToolLogPanelHtml(worker: WorkerExecution): string {
  if (!hasWorkerToolLog(worker)) return ''
  const key = workerToolLogKey(worker)
  if (!key || !panelState.expandedToolLogs.has(key)) return ''
  const toolLog = worker.toolLog
  const entries = Array.isArray(toolLog?.entries) ? toolLog.entries.slice(0, 5) : []
  let body: string
  if (!toolLog || toolLog.telemetryAvailable === false) {
    const liveEntries = entries.filter((entry) => entry.status === 'live')
    const liveHtml = liveEntries.length
      ? `<div class="tool-log-entries">${liveEntries.map((entry, index) => toolLogEntryHtml(entry, key, index)).join('')}</div>`
      : ''
    body = `<div class="tool-log-warn" data-dom-key="tool-log-warn:${esc(key)}">Sem telemetria local de histórico de tools</div>${liveHtml}`
  } else if (entries.length === 0) {
    body = `<div class="tool-log-empty" data-dom-key="tool-log-empty:${esc(key)}">Nenhuma tool registrada neste despacho ainda</div>`
  } else {
    body = `<div class="tool-log-entries">${entries.map((entry, index) => toolLogEntryHtml(entry, key, index)).join('')}</div>`
  }
  return `<div class="thread-tool-log" data-dom-key="thread-tool-log:${esc(key)}" data-tool-log-worker="${esc(key)}">${body}</div>`
}

export interface WorkerNoteBlock {
  text: string
  full: string
}

export interface WorkerNoteBlocks {
  message?: WorkerNoteBlock
  progress?: WorkerNoteBlock
}

/** Normaliza texto de nota para comparar sem ruído de espaços/reticências/caixa. */
export function normalizeWorkerNoteText(value: string | null | undefined): string {
  return (value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?:\s*(?:\.{3,}|…))+$/u, '')
    .trim()
    .toLowerCase()
}

/** Elimina `Progresso` redundante e mantém a versão mais completa em `Última mensagem`. */
export function resolveWorkerNoteBlocks(worker: WorkerExecution): WorkerNoteBlocks {
  const messageText = (worker.lastMessage ?? '').trim()
  const messageFull = (worker.fullLastMessage || messageText).trim()
  const progressText = (worker.progressHint ?? '').trim()
  const progressFull = (worker.fullProgressHint || progressText).trim()
  const taskShort = (worker.title ?? '').trim()
  const taskFull = (worker.fullTitle ?? (worker.title ?? '')).trim()
  const progressShown =
    Boolean(progressText) &&
    progressText !== taskShort &&
    (!taskFull || progressFull !== taskFull)
  const message = messageText ? { text: messageText, full: messageFull || messageText } : undefined
  if (!progressShown) return message ? { message } : {}
  const progress = { text: progressText, full: progressFull || progressText }
  if (!message) return { progress }
  const messageNorm = normalizeWorkerNoteText(message.full)
  const progressNorm = normalizeWorkerNoteText(progress.full)
  if (!progressNorm) return { message }
  if (!messageNorm) return { progress }
  if (progressNorm === messageNorm || messageNorm.includes(progressNorm)) return { message }
  if (progressNorm.includes(messageNorm)) return { message: progress }
  return { message, progress }
}

export function sessionChatIdOf(worker: WorkerExecution, bot: BotNode): string {
  const direct = (worker.chatId ?? '').trim()
  if (direct) return direct
  const dispatchId = (worker.dispatchId ?? '').trim()
  const prefix = `session:${bot.id}:`
  if (!dispatchId.toLowerCase().startsWith(prefix.toLowerCase())) return ''
  const suffix = dispatchId.slice(prefix.length).trim()
  return suffix && suffix.toLowerCase() !== 'home' ? suffix : ''
}

export function workerChatOpenTarget(
  worker: WorkerExecution,
  bot: BotNode
): { chatId: string; attrs: string } | undefined {
  const chatId = sessionChatIdOf(worker, bot)
  if (!chatId) return undefined
  const hostId = (worker.hostId ?? bot.hostId ?? '').trim()
  const attrs = [
    `data-open-bot="${esc(bot.id)}"`,
    `data-bot-name="${esc(bot.name)}"`,
    `data-bot-folder="${esc(bot.folder)}"`,
    `data-chat-id="${esc(chatId)}"`,
    hostId ? `data-host-id="${esc(hostId)}"` : ''
  ]
    .filter(Boolean)
    .join(' ')
  return { chatId, attrs }
}

export function copyableWorkerDispatchId(dispatchId: string | undefined): string {
  const id = (dispatchId ?? '').trim()
  return /^ctx_/i.test(id) ? id : ''
}

export function workerTaskChecklistSlotHtml(
  worker: WorkerExecution,
  str: PanelStrings,
  extraClass = ''
): string {
  const owner = workerChecklistOwnerId(worker)
  const key = taskChecklistKey('worker', owner)
  return taskChecklistSlotHtml('worker', owner, key, worker.tasks, false, true, str, undefined, extraClass)
}

export function workerThread(
  worker: WorkerExecution,
  now: number,
  parentBot: BotNode,
  linkedToDisplayedChat = false,
  alignSessionTasks = false,
  chatChildrenHtml = ''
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
  const isHandoffSession = sessionKind === 'handoff'
  const sessionSender = isHandoffSession && chatOrigin?.matched ? chatOrigin.sender : undefined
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
  const workerTitleFullSource = (worker.fullTitle ?? worker.title ?? '').trim() || workerTitle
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
  const arrow = expanded ? '▾' : '▸'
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
  const toolLine =
    isSession && hasTool
      ? `<div class="thread-line" data-dom-key="thread-tool:${esc(worker.dispatchId)}"><span class="k">Ferramenta</span>${toolPillHtml(worker.toolName, worker.toolInput, worker.fullToolText)}</div>`
      : ''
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
  const promptFull = (worker.fullPrompt ?? worker.prompt ?? '').trim()
  const showPedido = Boolean(isSession && worker.state === 'working' && promptFull)
  const pedidoMail = showPedido ? parseAgentMail(promptFull) : null
  const pedidoTitle = showPedido && !pedidoMail ? cleanPedidoTooltip(promptFull) : undefined
  const rawPedido = showPedido
    ? (cleanPedidoText(worker.prompt) ?? cleanPedidoText(promptFull))
    : undefined
  const pedidoComplement = rawPedido
    ? stripDuplicatePedidoPrefix(rawPedido, isHandoffSession ? sessionSubject : '')
    : undefined
  const pedidoVisible = pedidoComplement ? truncatePedidoText(pedidoComplement) : undefined
  const pedidoLine = showPedido
    ? pedidoMail
      ? agentMailPedidoHtml(pedidoMail, `thread-pedido:${worker.dispatchId}`, {
          senderOverride: sessionSender,
          duplicateSubject: isHandoffSession ? sessionSubject : null
        })
      : pedidoVisible && pedidoTitle
        ? `<div class="thread-line" data-dom-key="thread-pedido:${esc(worker.dispatchId)}"><span class="k">Pedido</span><span class="pedido-text" title="${esc(pedidoTitle)}">${esc(pedidoVisible)}</span></div>`
        : ''
    : ''
  const progressLine = noteBlocks.progress
    ? `<div class="thread-line" data-dom-key="thread-progress:${esc(worker.dispatchId)}"><span class="k">Progresso</span><span title="${esc(noteBlocks.progress.full)}">${esc(noteBlocks.progress.text)}</span></div>`
    : ''
  const childrenMarkup = childrenHtml(worker)
  const bodyContentHtml = `${attentionAlert}${pedidoLine}${toolLine}${messageLine}${progressLine}${childrenMarkup}`
  const hasSessionBodyDetail = Boolean(bodyContentHtml.trim() || worktreeInline)
  const hasBodyDetail = isSession ? hasSessionBodyDetail : Boolean(bodyContentHtml.trim())
  const body = expanded && hasBodyDetail
    ? `<div class="thread-body" data-dom-key="thread-body:${esc(worker.dispatchId)}">
        ${isSession ? legendHtml : ''}
        ${attentionAlert}
        ${pedidoLine}
        ${toolLine}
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
  const staleIsVisible =
    worker.state === 'working' &&
    Boolean(worker.lastOutputAtMs) &&
    worker.structuredHostOwned !== true &&
    isStaleOutput(worker, now, staleThresholdMs)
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
      timeText,
      timeAtMs: atMs,
      timeActive: activeChatSession,
      timeTitle,
      active: activeChatSession,
      domKey: `chat-parent:${worker.dispatchId}`
    })
    const tasksToggle = workerTaskToggleHtml(worker)
    const sessionModelHtml =
      isHandoffSession && workerModelMatchesBotHeader(worker, parentBot)
        ? ''
        : workerModelHtml(worker)
    const hasSessionExtrasVisible = Boolean(sessionModelHtml || tasksToggle || staleIsVisible)
    const hasReturnMail = Boolean(showPedido && pedidoMail && pedidoMail.mailType === 'worker_done')
    const sessionToggleLabel = hasReturnMail ? str.chatSessionReturnLabel : str.chatSessionDetailsLabel
    const sessionToggle = hasSessionBodyDetail
      ? `<button type="button" class="thread-toggle thread-session-toggle" data-toggle-thread="${esc(worker.dispatchId)}" aria-expanded="${expanded ? 'true' : 'false'}" title="${expanded ? 'Recolher' : 'Expandir'} thread">${arrow} <span class="thread-session-toggle-label">${esc(sessionToggleLabel)}</span></button>`
      : ''
    const sessionLineVisible = hasSessionBodyDetail || hasSessionExtrasVisible
    const stalePart = sessionLineVisible ? staleMarkup : ''
    const sessionExtras = sessionLineVisible
      ? `<div class="thread-session-extra">${sessionToggle}${sessionModelHtml}${tasksToggle ? `<span class="thread-session-extra-meta">${tasksToggle}</span>` : ''}${stalePart}</div>`
      : ''
    return `
    <div class="thread ${threadClass}" data-dom-key="thread:${esc(worker.dispatchId)}" data-thread-key="${esc(worker.dispatchId)}">
      ${barHtml}
    </div>
    ${chatChildrenHtml}
    <div class="thread session thread-session-details" data-thread-key="${esc(worker.dispatchId)}">
      ${sessionExtras}
      ${workerTaskChecklistSlotHtml(worker, str, alignSessionTasks ? 'bot-chat-tasks-aligned' : '')}
      ${peekButton}
      ${toolLogPanelHtml}
      ${chartSlotHtml}
      ${body}
    </div>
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
