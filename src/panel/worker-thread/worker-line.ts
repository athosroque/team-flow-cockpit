import { isRunningExecution } from '../../data/bot-card-activity'
import type { PanelStrings } from '../../data/i18n'
import { hasTaskChecklist, isTaskChecklistExpandable, resolveTaskChecklistExpanded, taskChecklistKey } from '../../data/task-checklist-view'
import { isEmptyToolInputValue } from '../../data/worker-tool-log'
import { formatDispatchDuration, formatTokenUsageBreakdown, formatTokenUsageInline, hasTokenUsage } from '../../data/usage-format'
import { botContextHealth, botTokenUsageParts, cacheHitRate, effectiveContextCap, formatBotContextSummary, formatCapLabel, formatContextPercent, formatRoundToken, formatSeriesSummary } from '../../data/usage-rounds'
import { classifyEffort, engineLabel, formatBrasiliaDateTime, hostDisplayOfBot, isStaleOutput, resolveThresholds, shortModelDisplayName, shortModelName, workerAttentionKind, workerLastActivityAtMs, workerStateLabel, workerTerminalOutcome } from '../../data/view-helpers'
import { type BotNode, type TokenRoundSeries, type TokenUsageSummary, type WorkerExecution, type WorkerToolLogEntry, type WorkerToolLogStatus } from '../../types'
import { botChartHtml, cacheHitPillHtml } from '../charts'
import { EFFORT_WARN_SVG, botContextHealthLabel, effortPillTitle, esc, modelStatusHint, panelStrings, relativeNow, shortTarget, workerAttentionSummary, workerHostKind } from '../shared'
import { panelState } from '../state'
import { taskChecklistSlotHtml, workerChecklistOwnerId } from '../task-checklist'
import { compactModelLabel, relativeAgo } from '../time-format'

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
  if (worker.state !== 'working') return ''
  // Sessões/workers estruturados sem PTY não têm stream de saída contínuo: o alerta de
  // saída parada fica reservado a terminais PTY com saída, evitando falso positivo em OpenCode.
  if (worker.structuredHostOwned === true) return ''
  const activityAtMs = workerLastActivityAtMs(worker)
  if (!activityAtMs) return ''
  const thresholds = resolveThresholds(panelState.snapshot?.thresholds)
  const staleThresholdMs = thresholds.staleOutputSeconds * 1000
  const startedFloorMs = Math.max(
    typeof worker.stateStartedAtMs === 'number' && Number.isFinite(worker.stateStartedAtMs)
      ? worker.stateStartedAtMs
      : 0,
    typeof worker.startedAtMs === 'number' && Number.isFinite(worker.startedAtMs)
      ? worker.startedAtMs
      : 0
  )
  const lastOutputAtMs =
    startedFloorMs > 0 ? Math.max(activityAtMs, startedFloorMs) : activityAtMs
  if (lastOutputAtMs !== worker.lastOutputAtMs) {
    worker = { ...worker, lastOutputAtMs }
  }
  const stale = isStaleOutput(worker, now, staleThresholdMs)
  return `<span class="thread-stale" data-stale-at="${lastOutputAtMs}" data-stale-ms="${staleThresholdMs}"${stale ? '' : ' hidden'} title="Última saída em ${esc(formatBrasiliaDateTime(lastOutputAtMs))}">⏱ Sem saída <span data-relative-at="${lastOutputAtMs}">${esc(relativeAgo(lastOutputAtMs, now))}</span></span>`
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

function cleanToolFullText(value: string, fallback: string): string {
  let text = value.trim()
  if (!text) return fallback
  text = text
    .replace(/\s*(?::|·)\s*(?:\{\s*\}|\[\s*\]|null|undefined|""|'')\s*$/i, '')
    .trim()
  if (!text || isEmptyToolInputValue(text)) return fallback
  return text
}

export function toolPillHtml(toolName?: string, toolInput?: string, fullText?: string): string {
  const rawName = (toolName ?? '').trim()
  const name = rawName.toLowerCase()
  const rawInput = (toolInput ?? '').trim()
  const input = isEmptyToolInputValue(rawInput) ? '' : rawInput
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
  const fallbackTitle = input ? `${rawName || 'tool'}: ${input}` : (rawName || action)
  const title = fullText ? cleanToolFullText(fullText, fallbackTitle) : fallbackTitle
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
