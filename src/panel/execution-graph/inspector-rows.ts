import { deterministicAccentFor, mascotAssetFor } from '../../data/bot-registry'
import { resolveExecutionNodePeakContext, type ExecutionGraphNode } from '../../data/execution-graph'
import type { PanelStrings } from '../../data/i18n'
import { hasTokenUsage, itemTelemetryState } from '../../data/usage-format'
import { effectiveContextCap } from '../../data/usage-rounds'
import { formatBrasiliaShortDateTime, resolveExecutionModel, shortModelDisplayName, shortModelName } from '../../data/view-helpers'
import type { BotNode, TaskFlowItem } from '../../types'
import { avatarHtml, esc } from '../shared'
import { isTerminalItemStatus } from '../state'
import { localizeText, renderCacheHitHtml, renderRoundsHtml, renderTokensHtml, renderWorkerInspectorRow, shortId } from './inspector-metrics'

function renderRootInspectorRow(
  node: ExecutionGraphNode,
  item: TaskFlowItem,
  str: PanelStrings,
  now: number
): string {
  const locale = str.locale
  const usage = item.usage
  const principal = usage?.principal
  const ownerName = node.botName || item.ownerBotName || localizeText('Bot principal', locale)
  const chatId = node.chatId ?? ''
  const hostId = node.hostId
  const ownerBotId = node.botId ?? item.ownerBotId
  const ownerFolder = node.botFolder ?? ''
  const chatButton = chatId
    ? `<button type="button" class="mini-btn exec-open" data-open-bot="${esc(ownerBotId)}" data-bot-name="${esc(ownerName)}" data-bot-folder="${esc(ownerFolder)}" data-chat-id="${esc(chatId)}"${hostId ? ` data-host-id="${esc(hostId)}"` : ''} title="${esc(localizeText(`Abrir chat ${chatId} de ${ownerName} no Orca`, locale))}">${esc(str.drawerOpenChat)}</button>`
    : ''
  const tokens = principal?.tokens
  const series = principal?.rounds && principal.rounds.total > 0 && principal.rounds.rounds.length > 0 ? principal.rounds : undefined
  const cap = effectiveContextCap(
    principal?.modelContextLimit ??
      (typeof node.contextLimit === 'number' && Number.isFinite(node.contextLimit) && node.contextLimit > 0
        ? node.contextLimit
        : undefined)
  )
  const tokensHtml =
    tokens && hasTokenUsage(tokens)
      ? renderTokensHtml(tokens, series, locale, locale === 'en' ? 'Main bot tokens for the item window' : 'Tokens do bot principal na janela do item')
      : `<span class="muted exec-time" title="${esc(localizeText('Sem sessão nativa/tokens do bot principal nesta janela', locale))}">—</span>`
  const cacheHtml = series
    ? renderCacheHitHtml(
        tokens,
        series,
        usage?.tokensPartial === true,
        locale,
        locale === 'en' ? 'Main bot cache hit for the item window' : 'Cache hit do bot principal na janela do item'
      )
    : ''
  const roundsHtml = series
    ? renderRoundsHtml(
        series,
        cap,
        locale,
        locale === 'en' ? 'Main bot context per round' : 'Contexto por rodada do bot principal',
        resolveExecutionNodePeakContext(node)
      )
    : ''
  const startMs = usage?.createdAtMs
  const endMs = usage?.closedAtMs
  const start = typeof startMs === 'number' && Number.isFinite(startMs) && startMs > 0 ? formatBrasiliaShortDateTime(startMs) : ''
  const end = typeof endMs === 'number' && Number.isFinite(endMs) && endMs > 0
    ? formatBrasiliaShortDateTime(endMs)
    : locale === 'en'
      ? 'now'
      : 'agora'
  const windowLabel = start ? `${start} → ${end}` : ''
  const windowTitle = windowLabel
    ? localizeText(`Janela do item em BRT: ${windowLabel}`, locale)
    : ''
  const chatShort = shortId(chatId)
  const subText = chatId
    ? `chat ${esc(chatShort)}`
    : esc(localizeText('chat sem sessão', locale))
  const subTitle = chatId
    ? `Chat ${chatId}`
    : localizeText('Chat sem sessão nativa', locale)
  const nameLabel = `${localizeText('Bot principal', locale)} · ${ownerName}`
  return `<div class="exec-row exec-principal" data-dom-key="principal:${esc(item.number)}" data-exec-root-row="1">
    <span class="exec-icon-slot" title="${esc(localizeText('Bot principal que tocou o item', locale))}"><span class="exec-bot-dot" aria-hidden="true"></span></span>
    <span class="exec-principal-name" title="${esc(localizeText(`Bot principal · ${ownerName}`, locale))}">${esc(nameLabel)}</span>
    <span class="exec-sub" title="${esc(subTitle)}">${subText}</span>
    <span class="exec-actions">${chatButton}</span>
    <span class="exec-usage">${tokensHtml}${cacheHtml}${roundsHtml}${windowLabel ? `<span class="exec-window" title="${esc(windowTitle)}">${esc(windowLabel)}</span>` : ''}</span>
  </div>`
}

function renderHandoffInspectorRow(
  node: ExecutionGraphNode,
  item: TaskFlowItem,
  ownerBot: BotNode | undefined,
  str: PanelStrings,
  now: number
): string {
  const locale = str.locale
  const session = node.delegatedSession
  const botName = node.botName ?? ''
  const chatId = node.chatId ?? ''
  const targetBotId = node.botId ?? ''
  const targetFolder = node.botFolder ?? ''
  const hostId = node.hostId
  const chatButton =
    targetBotId && botName && chatId
      ? `<button type="button" class="mini-btn exec-open" data-open-bot="${esc(targetBotId)}" data-bot-name="${esc(botName)}" data-bot-folder="${esc(targetFolder)}" data-chat-id="${esc(chatId)}"${hostId ? ` data-host-id="${esc(hostId)}"` : ''} title="${esc(localizeText(`${str.drawerOpenChat} · ${botName}`, locale))}">${esc(str.drawerOpenChat)}</button>`
      : ''
  if (!session) {
    const avatarSource = node.avatar ?? { kind: 'asset' as const, src: mascotAssetFor(targetBotId || botName || 'handoff') }
    const accent = node.accentHex ?? deterministicAccentFor(targetBotId || botName || 'handoff')
    const avatar = avatarHtml(avatarSource, accent, botName || 'Handoff', 'xs')
    const subject = node.subject ?? ''
    const subParts = [subject, chatId ? `chat ${shortId(chatId)}` : ''].filter(Boolean)
    const metaTitle = [subject, node.messageId, chatId].filter(Boolean).join(' · ')
    return `<div class="exec-row exec-principal exec-handoff-head" data-dom-key="handoff:${esc(node.handoffId || node.id)}" data-exec-handoff-row="1">
      <span class="exec-icon-slot" title="${esc(botName || 'Handoff')}">${avatar}</span>
      <span class="exec-principal-name exec-handoff-name" title="${esc([node.label, subject].filter(Boolean).join(' · '))}">${esc(node.label)}</span>
      <span class="exec-sub"${metaTitle ? ` title="${esc(metaTitle)}"` : ''}>${esc(subParts.join(' · ') || localizeText('Coordenação', locale))}</span>
      <span class="exec-actions">${chatButton}</span>
    </div>`
  }
  const sessionId = (session.sessionId ?? node.sessionId ?? '').trim()
  const shortChat = shortId(sessionId)
  const subject = (session.subject ?? node.subject ?? '').trim()
  const depth = typeof session.depth === 'number' && session.depth > 1
    ? locale === 'en'
      ? `level ${session.depth}`
      : `nível ${session.depth}`
    : ''
  const modelLabelRaw = (session.modelLabel ?? session.model ?? '').trim()
  const resolvedModel = resolveExecutionModel(
    modelLabelRaw ? [{ modelLabel: modelLabelRaw, modelStatus: 'standard' }] : []
  )
  const modelShort = resolvedModel.label
    ? shortModelDisplayName(resolvedModel.label) || shortModelName(resolvedModel.short)
    : ''
  const tokens = session.tokens
  const series = session.rounds && session.rounds.total > 0 && session.rounds.rounds.length > 0 ? session.rounds : undefined
  const cap = effectiveContextCap(
    session.modelContextLimit ??
      (typeof ownerBot?.modelContextLimit === 'number' &&
      Number.isFinite(ownerBot.modelContextLimit) &&
      ownerBot.modelContextLimit > 0
        ? ownerBot.modelContextLimit
        : undefined)
  )
  const tokensHtml = renderTokensHtml(
    tokens,
    series,
    locale,
    locale === 'en' ? 'Handoff chat tokens for the item window' : 'Tokens do chat de handoff na janela do item'
  ) || `<span class="muted exec-time" title="${esc(localizeText('Sem tokens locais desta sessão de handoff', locale))}">—</span>`
  const cacheHtml = series
    ? renderCacheHitHtml(
        tokens,
        series,
        session.tokensPartial === true,
        locale,
        locale === 'en' ? 'Handoff chat cache hit for the item window' : 'Cache hit do chat de handoff na janela do item'
      )
    : ''
  const roundsHtml = series
    ? renderRoundsHtml(
        series,
        cap,
        locale,
        locale === 'en' ? 'Handoff chat context per round' : 'Contexto por rodada do chat de handoff',
        resolveExecutionNodePeakContext(node)
      )
    : ''
  const startMs =
    node.windowStartedAtMs ??
    (typeof session.createdAtMs === 'number' && Number.isFinite(session.createdAtMs)
      ? session.createdAtMs
      : item.usage?.createdAtMs)
  const endMs =
    node.windowEndedAtMs ??
    (typeof item.usage?.closedAtMs === 'number' && Number.isFinite(item.usage.closedAtMs)
      ? item.usage.closedAtMs
      : now)
  const windowLabel =
    typeof startMs === 'number' && Number.isFinite(startMs) && startMs > 0
      ? `${formatBrasiliaShortDateTime(startMs)} → ${formatBrasiliaShortDateTime(endMs)}`
      : ''
  const subParts = [session.messageId, shortChat ? `chat ${shortChat}` : '', depth].filter(Boolean)
  const subTitle = [subject, session.messageId, sessionId, depth].filter(Boolean).join(' · ')
  const avatarSource = node.avatar ?? {
    kind: 'asset' as const,
    src: mascotAssetFor(targetBotId || botName || 'handoff')
  }
  const accent = node.accentHex ?? deterministicAccentFor(targetBotId || botName || 'handoff')
  const avatar = avatarHtml(avatarSource, accent, botName || 'Handoff', 'xs')
  const roleTagHtml = node.roleTag
    ? `<span class="exec-window exec-role-tag" title="${esc([node.roleTag, botName].filter(Boolean).join(' · '))}">${esc(node.roleTag)}</span>`
    : ''
  return `<div class="exec-row exec-principal exec-delegated-session" data-dom-key="delegated:${esc(sessionId)}" data-exec-inspector-row="1" data-delegated-session="${esc(sessionId)}" data-delegated-msg="${esc(session.messageId ?? '')}">
    <span class="exec-icon-slot" title="${esc(depth || localizeText('Chat de handoff delegado', locale))}">${avatar}</span>
    <span class="exec-principal-name" title="${esc([node.label, subject].filter(Boolean).join(' · '))}">${esc(node.label)}</span>
    <span class="exec-sub" title="${esc(subTitle)}">${esc(subParts.join(' · ') || localizeText('Coordenação', locale))}</span>
    <span class="exec-actions">${chatButton}</span>
    <span class="exec-usage">${roleTagHtml}${modelShort ? `<span class="exec-window exec-model" title="${esc(localizeText(`Modelo da sessão: ${resolvedModel.label}`, locale))}">${esc(modelShort)}</span>` : ''}${tokensHtml}${cacheHtml}${roundsHtml}${windowLabel ? `<span class="exec-window" title="${esc(localizeText(`Janela do handoff em BRT: ${windowLabel}`, locale))}">${esc(windowLabel)}</span>` : ''}</span>
  </div>`
}

function renderValidatorInspectorRow(
  node: ExecutionGraphNode,
  item: TaskFlowItem,
  str: PanelStrings,
  now: number
): string {
  const locale = str.locale
  const session = node.delegatedSession
  const botName = node.botName || node.label
  const targetBotId = node.botId ?? ''
  const targetFolder = node.botFolder ?? ''
  const chatId = node.chatId ?? session?.chatId ?? session?.sessionId ?? ''
  const sessionId = node.sessionId ?? session?.sessionId ?? chatId
  const hostId = node.hostId
  const avatarSource = node.avatar ?? {
    kind: 'asset' as const,
    src: mascotAssetFor(targetBotId || botName || 'validator')
  }
  const accent = node.accentHex ?? deterministicAccentFor(targetBotId || botName || 'validator')
  const avatar = avatarHtml(avatarSource, accent, botName || str.execKindValidator, 'xs')
  const roleTitle = [node.roleTag, botName].filter(Boolean).join(' · ')
  const fallbackRole = localizeText('Validador', locale)
  const chatButton =
    targetBotId && botName && chatId
      ? `<button type="button" class="mini-btn exec-open" data-open-bot="${esc(targetBotId)}" data-bot-name="${esc(botName)}" data-bot-folder="${esc(targetFolder)}" data-chat-id="${esc(chatId)}"${hostId ? ` data-host-id="${esc(hostId)}"` : ''} title="${esc(localizeText(`Abrir chat de ${botName} no Orca`, locale))}">${esc(str.drawerOpenChat)}</button>`
      : ''
  const roleTagHtml = node.roleTag
    ? `<span class="exec-window exec-role-tag" title="${esc(roleTitle)}">${esc(node.roleTag)}</span>`
    : ''
  if (!session) {
    const subject = node.subject ?? ''
    const subParts = [subject, chatId ? `chat ${shortId(chatId)}` : ''].filter(Boolean)
    const metaTitle = [subject, node.messageId, chatId, node.roleTag].filter(Boolean).join(' · ')
    return `<div class="exec-row exec-principal exec-validator" data-dom-key="validator:${esc(node.id)}" data-exec-inspector-row="1" data-exec-validator="${esc(node.id)}">
      <span class="exec-icon-slot" title="${esc(roleTitle)}">${avatar}</span>
      <span class="exec-principal-name" title="${esc(roleTitle)}">${esc(botName)}</span>
      <span class="exec-sub"${metaTitle ? ` title="${esc(metaTitle)}"` : ''}>${esc(subParts.join(' · ') || node.roleTag || fallbackRole)}</span>
      <span class="exec-actions">${chatButton}</span>
      ${roleTagHtml ? `<span class="exec-usage">${roleTagHtml}</span>` : ''}
    </div>`
  }
  const sessionIdResolved = (session.sessionId ?? sessionId ?? '').trim()
  const shortChat = shortId(sessionIdResolved)
  const subject = (session.subject ?? node.subject ?? '').trim()
  const depth =
    typeof session.depth === 'number' && session.depth > 1
      ? locale === 'en'
        ? `level ${session.depth}`
        : `nível ${session.depth}`
      : ''
  const modelLabelRaw = (session.modelLabel ?? session.model ?? '').trim()
  const resolvedModel = resolveExecutionModel(
    modelLabelRaw ? [{ modelLabel: modelLabelRaw, modelStatus: 'standard' }] : []
  )
  const modelShort = resolvedModel.label
    ? shortModelDisplayName(resolvedModel.label) || shortModelName(resolvedModel.short)
    : ''
  const tokens = session.tokens
  const series =
    session.rounds && session.rounds.total > 0 && session.rounds.rounds.length > 0
      ? session.rounds
      : undefined
  const cap = effectiveContextCap(
    session.modelContextLimit ??
      (typeof item.usage?.principal?.modelContextLimit === 'number' &&
      Number.isFinite(item.usage.principal.modelContextLimit) &&
      item.usage.principal.modelContextLimit > 0
        ? item.usage.principal.modelContextLimit
        : undefined)
  )
  const tokensHtml =
    renderTokensHtml(
      tokens,
      series,
      locale,
      locale === 'en' ? 'Validation chat tokens for the item window' : 'Tokens do chat de validação na janela do item'
    ) ||
    `<span class="muted exec-time" title="${esc(localizeText('Sem tokens locais desta sessão de validação', locale))}">—</span>`
  const cacheHtml = series
    ? renderCacheHitHtml(
        tokens,
        series,
        session.tokensPartial === true,
        locale,
        locale === 'en' ? 'Validation chat cache hit for the item window' : 'Cache hit do chat de validação na janela do item'
      )
    : ''
  const roundsHtml = series
    ? renderRoundsHtml(
        series,
        cap,
        locale,
        locale === 'en' ? 'Validation chat context per round' : 'Contexto por rodada do chat de validação',
        resolveExecutionNodePeakContext(node)
      )
    : ''
  const startMs =
    node.windowStartedAtMs ??
    (typeof session.createdAtMs === 'number' && Number.isFinite(session.createdAtMs)
      ? session.createdAtMs
      : item.usage?.createdAtMs)
  const endMs =
    node.windowEndedAtMs ??
    (typeof item.usage?.closedAtMs === 'number' && Number.isFinite(item.usage.closedAtMs)
      ? item.usage.closedAtMs
      : now)
  const windowLabel =
    typeof startMs === 'number' && Number.isFinite(startMs) && startMs > 0
      ? `${formatBrasiliaShortDateTime(startMs)} → ${formatBrasiliaShortDateTime(endMs)}`
      : ''
  const subParts = [session.messageId, shortChat ? `chat ${shortChat}` : '', depth].filter(Boolean)
  const subTitle = [subject, session.messageId, sessionIdResolved, depth, node.roleTag]
    .filter(Boolean)
    .join(' · ')
  return `<div class="exec-row exec-principal exec-delegated-session exec-validator" data-dom-key="validator:${esc(node.id)}" data-exec-inspector-row="1" data-exec-validator="${esc(node.id)}" data-delegated-session="${esc(sessionIdResolved)}" data-delegated-msg="${esc(session.messageId ?? '')}">
    <span class="exec-icon-slot" title="${esc(roleTitle)}">${avatar}</span>
    <span class="exec-principal-name" title="${esc(roleTitle)}">${esc(botName)}</span>
    <span class="exec-sub" title="${esc(subTitle)}">${esc(subParts.join(' · ') || node.roleTag || fallbackRole)}</span>
    <span class="exec-actions">${chatButton}</span>
    <span class="exec-usage">${roleTagHtml}${modelShort ? `<span class="exec-window exec-model" title="${esc(localizeText(`Modelo da sessão: ${resolvedModel.label}`, locale))}">${esc(modelShort)}</span>` : ''}${tokensHtml}${cacheHtml}${roundsHtml}${windowLabel ? `<span class="exec-window" title="${esc(localizeText(`Janela da validação em BRT: ${windowLabel}`, locale))}">${esc(windowLabel)}</span>` : ''}</span>
  </div>`
}

export function renderInspector(args: {
  node: ExecutionGraphNode
  item: TaskFlowItem
  ownerBot: BotNode | undefined
  str: PanelStrings
  now: number
}): string {
  const { node, item, ownerBot, str, now } = args
  const kindLabel =
    node.kind === 'worker'
      ? str.execKindWorker
      : node.kind === 'root'
        ? str.execKindRoot
        : node.kind === 'validator'
          ? node.roleTag || str.execKindValidator
          : node.roleTag || str.execKindHandoff
  const statusTitle =
    str.locale === 'en'
      ? `${node.kind === 'root' ? 'Item status' : node.kind === 'worker' ? 'Worker state' : kindLabel}: ${node.statusLabel}`
      : localizeText(node.statusTitle || node.statusLabel, str.locale)
  const body =
    node.kind === 'worker'
      ? renderWorkerInspectorRow(node, str, now)
      : node.kind === 'validator'
        ? renderValidatorInspectorRow(node, item, str, now)
        : node.kind === 'handoff'
          ? renderHandoffInspectorRow(node, item, ownerBot, str, now)
          : renderRootInspectorRow(node, item, str, now)
  const telemetryState = itemTelemetryState(item.usage)
  const nodeRunning =
    node.kind === 'worker'
      ? node.inProgress === true ||
        node.statusTone === 'st-work' ||
        /executando|working|running/i.test(node.statusLabel)
      : node.statusTone === 'st-work'
  const liveSuppressed = isTerminalItemStatus(item.status) || !nodeRunning
  const telemetryBadge =
    telemetryState === 'live' && !liveSuppressed
      ? `<span class="exec-inspector-telemetry is-live" data-telemetry-state="live" title="${esc(str.locale === 'en' ? 'Telemetry live while the item is running' : 'Telemetria ao vivo enquanto o item está em andamento')}">${str.locale === 'en' ? 'live' : 'ao vivo'}</span>`
      : telemetryState === 'partial'
        ? `<span class="exec-inspector-telemetry is-partial" data-telemetry-state="partial" title="${esc(str.locale === 'en' ? 'Partial telemetry: some participant has no reading' : 'Telemetria parcial: algum participante sem leitura')}">${str.locale === 'en' ? 'partial' : 'parcial'}</span>`
        : ''
  return `<div class="exec-inspector is-${node.kind}" data-exec-inspector="1" data-exec-inspector-node="${esc(node.id)}" data-exec-inspector-kind="${node.kind}" data-dom-key="exec-inspector:${esc(node.id)}">
    <div class="exec-inspector-head">
      <span class="k exec-inspector-title">${esc(str.execInspectorTitle)}</span>
      <span class="exec-inspector-kind">${esc(kindLabel)}</span>
      ${telemetryBadge}
      <span class="pill exec-state ${esc(node.statusTone)}" title="${esc(statusTitle)}">${esc(node.statusLabel)}</span>
      <button type="button" class="exec-inspector-close" data-close-exec-inspector="1" aria-label="${esc(str.execInspectorCloseAria)}" title="${esc(str.execInspectorCloseAria)}">${esc(str.execInspectorClose)}</button>
    </div>
    <div class="exec-inspector-body">${body}</div>
  </div>`
}
