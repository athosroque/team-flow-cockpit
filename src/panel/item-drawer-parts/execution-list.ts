import { deterministicAccentFor } from '../../data/bot-registry'
import { formatDrawerFooterStamps, renderNextStepFlow } from '../../data/drawer-text'
import { translateUiTextToEnglish, type PanelStrings } from '../../data/i18n'
import { findBotByIdentity } from '../../data/item-flow'
import { taskStatusLabel } from '../../data/view-helpers'
import { type AvatarSource, type BotNode, type DispatchUsage, type ItemInsightHandoff, type ItemInsightWorker, type ItemInsights, type ItemTimelineNode, type TaskFlowItem } from '../../types'
import { buildDrawerExecutionGraph, renderExecutionGraphBlockHtml } from '../execution-graph'
import { avatarHtml, currentWorkerOrdinalIndexForItem, esc, panelStrings, relativeNow, statusPill } from '../shared'
import { panelState } from '../state'
import { drawerBotAvatar } from './header-participants'
import { drawerDelegatedSessionRow, drawerExecutionRow, drawerPrincipalRowHtml, drawerUsageSummaryHtml, latestDispatchIdOf, sanitizeExecutionLabel } from './execution-rows'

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
    return renderExecutionGraphBlockHtml({
      item,
      ownerBot,
      graph,
      str,
      headHtml: executionHeadHtml({ workers: workersCount, principal: principalCount, handoffs: handoffsCount })
    })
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
    const label = target.displayName ? `Handoff → ${sanitizeExecutionLabel(target.displayName)}` : 'Handoff'
    const chatOpen =
      target.botId && target.botName && chatId
        ? `<button type="button" class="mini-btn exec-open" data-open-bot="${esc(target.botId)}" data-bot-name="${esc(target.botName)}" data-bot-folder="${esc(target.folder)}" data-chat-id="${esc(chatId)}"${target.hostId ? ` data-host-id="${esc(target.hostId)}"` : ''} title="${esc(`${str.drawerOpenChat} · ${target.botName}`)}">${esc(str.drawerOpenChat)}</button>`
        : ''
    const avatar = avatarHtml(target.avatar, target.accentHex, target.displayName || 'Bot', 'xs')
    const shortChat = chatId.length > 8 ? chatId.slice(0, 8) : chatId
    const subject = sanitizeExecutionLabel(handoff.subject ?? '')
    const metaParts = [subject, shortChat ? `chat ${shortChat}` : ''].filter(Boolean)
    const metaTitle = sanitizeExecutionLabel([subject, handoff.messageId, chatId].filter(Boolean).join(' · '))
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

export function drawerFooter(item: TaskFlowItem, str?: PanelStrings): string {
  const strings = str ?? panelStrings(panelState.snapshot)
  const closedAtMs =
    typeof item.closedAtMs === 'number' && Number.isFinite(item.closedAtMs) && item.closedAtMs > 0
      ? item.closedAtMs
      : undefined
  const closed = item.status === 'done' || closedAtMs !== undefined
  const activeAtMs = item.lastActivityAtMs ?? item.updatedAtMs
  const stampAtMs = closed ? closedAtMs ?? activeAtMs : activeAtMs
  let rawStamps = formatDrawerFooterStamps(item.createdAtMs, stampAtMs, relativeNow())
  if (strings.locale === 'en') {
    rawStamps = rawStamps
      .replace(/^Criado /, 'Created ')
      .replace(/(^| · )Ativo(?= |$)/g, '$1Active')
      .replace(/\(há ([^)]+)\)/g, '($1 ago)')
  }
  const activeWord = strings.locale === 'en' ? 'Active' : 'Ativo'
  const statusWord = item.status === 'done' ? strings.drawerFooterDone : strings.drawerFooterClosed
  const stamps = closed
    ? rawStamps.replace(new RegExp(`(^| · )${activeWord}(?= |$)`), `$1${statusWord}`)
    : rawStamps
  const dispatchId = latestDispatchIdOf(item)
  const command = dispatchId ? `orca orchestration worker-show --dispatch ${dispatchId}` : ''
  const copyTitlePrefix = strings.locale === 'en' ? 'Copy ' : 'Copiar '
  const copyButton = command
    ? `<button type="button" class="ghost-btn" data-copy-command="${esc(command)}" title="${esc(`${copyTitlePrefix}${command}`)}">⎘ ${esc(strings.drawerCopySummary)}</button>`
    : ''
  return `<div class="drawer-footer" data-dom-key="drawer-footer"><span class="drawer-stamps">${esc(stamps)}</span>${copyButton}</div>`
}


export function dispatchNodeFor(item: TaskFlowItem, dispatchId: string): ItemTimelineNode | undefined {
  return (item.timelineNodes ?? []).find(
    (node) => node.kind === 'worker' && node.dispatchId === dispatchId
  )
}
