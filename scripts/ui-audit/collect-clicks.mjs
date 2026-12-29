import { getClickProbes, getRoundDetailProbes } from '../ui-audit-checks.mjs'

export async function evaluateChecks(page, checks) {
  return page.evaluate((checkList) => {
    return checkList.map((check) => {
      const issues = []
      let scopeEl = null
      if (check.scopeBot) {
        scopeEl = document.querySelector(`.bot-card[data-bot-card="${CSS.escape(check.scopeBot)}"]`)
        if (!scopeEl) issues.push(`card do bot ausente: ${check.scopeBot}`)
      }
      const searchRoot = check.scopeBot ? scopeEl : document
      let nodes = []
      if (searchRoot) {
        nodes = Array.from(searchRoot.querySelectorAll(check.selector))
        if (scopeEl && scopeEl.matches(check.selector)) nodes.unshift(scopeEl)
      }
      const count = nodes.length
      const texts = nodes.map((node) => (node.textContent || '').replace(/\s+/g, ' ').trim())
      const combined = texts.join(' | ')
      if (check.count !== undefined && count !== check.count) issues.push(`count ${count} !== ${check.count}`)
      if (check.minCount !== undefined && count < check.minCount) issues.push(`count ${count} < ${check.minCount}`)
      if (check.maxCount !== undefined && count > check.maxCount) issues.push(`count ${count} > ${check.maxCount}`)
      for (const needle of check.textIncludes ?? []) {
        if (!combined.includes(needle)) issues.push(`texto não contém "${needle}"`)
      }
      for (const needle of check.textNotIncludes ?? []) {
        if (combined.includes(needle)) issues.push(`texto contém "${needle}"`)
      }
      for (const [name, value] of Object.entries(check.attrs ?? {})) {
        if (!nodes.some((node) => node.getAttribute(name) === value)) {
          issues.push(`atributo ${name} !== ${value}`)
        }
      }
      for (const [name, needle] of Object.entries(check.attrIncludes ?? {})) {
        if (!nodes.some((node) => (node.getAttribute(name) ?? '').includes(needle))) {
          issues.push(`atributo ${name} não contém "${needle}"`)
        }
      }
      for (const [name, needle] of Object.entries(check.attrNotIncludes ?? {})) {
        if (nodes.some((node) => (node.getAttribute(name) ?? '').includes(needle))) {
          issues.push(`atributo ${name} contém "${needle}"`)
        }
      }
      return {
        id: check.id ?? check.selector,
        ok: issues.length === 0,
        count,
        textSample: combined.slice(0, 240),
        issues
      }
    })
  }, checks)
}

async function readDropdownState(page) {
  return page.evaluate(() => {
    const state = {}
    for (const thread of document.querySelectorAll('.thread[data-thread-key]')) {
      const key = thread.getAttribute('data-thread-key') || ''
      if (!key) continue
      const body = thread.querySelector('.thread-body')
      const chart = thread.querySelector('[data-thread-chart-panel]')
      const toggle = thread.querySelector('.thread-toggle')
      const pill = thread.querySelector('.metrics-dd-btn')
      const toolToggle = thread.querySelector('.thread-tool-log-toggle')
      const toolLog = thread.querySelector('.thread-tool-log')
      let toolLogOverflow = false
      let toolLogCollisions = 0
      if (toolLog) {
        const toolRect = toolLog.getBoundingClientRect()
        const threadRect = thread.getBoundingClientRect()
        const head = thread.querySelector('.thread-head')
        const headRect = head ? head.getBoundingClientRect() : null
        toolLogOverflow =
          toolLog.scrollWidth > toolLog.clientWidth + 2 ||
          thread.scrollWidth > thread.clientWidth + 2 ||
          document.documentElement.scrollWidth > document.documentElement.clientWidth + 2 ||
          toolRect.right > threadRect.right + 1 ||
          toolRect.left < threadRect.left - 1
        if (headRect) {
          const overlapX = Math.min(toolRect.right, headRect.right) - Math.max(toolRect.left, headRect.left)
          const overlapY = Math.min(toolRect.bottom, headRect.bottom) - Math.max(toolRect.top, headRect.top)
          if (overlapX > 1 && overlapY > 1) toolLogCollisions += 1
        }
        for (const entry of toolLog.querySelectorAll('.tool-log-entry')) {
          const rect = entry.getBoundingClientRect()
          if (rect.right > toolRect.right + 1 || rect.left < toolRect.left - 1) toolLogOverflow = true
        }
        const entries = Array.from(toolLog.querySelectorAll('.tool-log-entry'))
        for (let first = 0; first < entries.length; first += 1) {
          for (let second = first + 1; second < entries.length; second += 1) {
            const a = entries[first].getBoundingClientRect()
            const b = entries[second].getBoundingClientRect()
            const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left)
            const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
            if (overlapX > 1 && overlapY > 1) toolLogCollisions += 1
          }
        }
      }
      state[key] = {
        body: Boolean(body),
        chartOpen: Boolean(chart),
        toggleAria: toggle ? toggle.getAttribute('aria-expanded') === 'true' : null,
        pillAria: pill ? pill.getAttribute('aria-expanded') === 'true' : null,
        toolLogOpen: Boolean(toolLog),
        toolLogAria: toolToggle ? toolToggle.getAttribute('aria-expanded') === 'true' : null,
        toolToggleText: (toolToggle?.textContent || '').replace(/\s+/g, ' ').trim(),
        looseTelemetry: thread.querySelectorAll('.worker-telemetry').length,
        toolLogOverflow,
        toolLogCollisions
      }
    }
    return state
  })
}

async function readFocusState(page) {
  return page.evaluate(() => {
    const textOf = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
    const switchEl = document.querySelector('.focus-switch[data-toggle-focus-mode]')
    const summaryEl = document.querySelector('.bots-head-row .bots-counter')
    const gridCards = Array.from(document.querySelectorAll('.bots-grid .bot-card[data-bot-card]'))
    const compactPending = Array.from(
      document.querySelectorAll('.bots-grid .bot-focus-pending-row[data-focus-pending-row]')
    )
    const expandedPending = Array.from(
      document.querySelectorAll('.bots-grid .bot-card.bot-focus-pending-expanded')
    )
    const restDrawer = document.querySelector('[data-focus-rest-drawer="1"]')
    const restToggle = restDrawer?.querySelector('[data-toggle-focus-rest-drawer]') ?? null
    const restBody = restDrawer?.querySelector('[data-focus-rest-drawer-body="1"]') ?? null
    const gridHomeToggles = Array.from(document.querySelectorAll('.bots-grid .bot-home-collapse-toggle'))
    return {
      present: Boolean(switchEl),
      checked: switchEl ? switchEl.getAttribute('aria-checked') === 'true' : null,
      switchText: textOf(switchEl),
      summary: textOf(summaryEl),
      gridIds: gridCards.map((card) => card.getAttribute('data-bot-card') || '').filter(Boolean),
      compactPendingIds: compactPending
        .map((card) => card.getAttribute('data-bot-card') || '')
        .filter(Boolean),
      expandedPendingIds: expandedPending
        .map((card) => card.getAttribute('data-bot-card') || '')
        .filter(Boolean),
      restDrawerPresent: Boolean(restDrawer),
      restToggleExpanded: restToggle ? restToggle.getAttribute('aria-expanded') === 'true' : null,
      restToggleText: textOf(restToggle),
      restBodyOpen: Boolean(restBody),
      restBodyIds: restBody
        ? Array.from(restBody.querySelectorAll('.bot-card[data-bot-card]'))
            .map((card) => card.getAttribute('data-bot-card') || '')
            .filter(Boolean)
        : [],
      homeIdleCollapsedCount: gridHomeToggles.filter(
        (toggle) =>
          toggle.getAttribute('aria-expanded') === 'false' &&
          textOf(toggle).includes('Home (ociosa)')
      ).length,
      homeExpandedCount: document.querySelectorAll('.bots-grid .bot-home-collapse-body').length,
      hiddenLegacyCount: document.querySelectorAll(
        '.focus-hidden, .focus-hidden-count, [data-focus-hidden-count], [data-focus-hidden]'
      ).length
    }
  })
}

async function readExecGraphState(page) {
  return page.evaluate(() => {
    const drawer = document.getElementById('drawer')
    if (!drawer) {
      return {
        view: null,
        pressed: null,
        selectedNodeId: null,
        inspectorNodeId: null,
        inspectorCount: 0,
        inspectorHasContent: false,
        inspectorHintCount: 0,
        inspectorHintOpen: null,
        legacyTooltipCount: 0,
        graphNodeCount: 0,
        listRowCount: 0
      }
    }
    const viewHost = drawer.querySelector('[data-exec-view-active]')
    const view = viewHost ? viewHost.getAttribute('data-exec-view-active') : null
    const pressedEl = drawer.querySelector('[data-exec-view][aria-pressed="true"]')
    const pressed = pressedEl ? pressedEl.getAttribute('data-exec-view') : null
    const graphEl = drawer.querySelector('[data-exec-graph]')
    const selectedNodeId = graphEl ? graphEl.getAttribute('data-exec-graph-selected') || null : null
    const graphView = graphEl ? graphEl.getAttribute('data-exec-graph-view') || null : null
    const inspectors = drawer.querySelectorAll('[data-exec-inspector]')
    const inspector = inspectors[0] ?? null
    const inspectorNodeId = inspector ? inspector.getAttribute('data-exec-inspector-node') || null : null
    const inspectorText = inspector ? (inspector.textContent || '').replace(/\s+/g, ' ').trim() : ''
    const hints = drawer.querySelectorAll('[data-exec-inspector-hint="1"]')
    const hintEl = hints[0] ?? null
    return {
      view,
      pressed,
      graphView,
      selectedNodeId,
      inspectorNodeId,
      inspectorCount: inspectors.length,
      inspectorHasContent: inspectorText.length > 0,
      inspectorTextSample: inspectorText.slice(0, 120),
      inspectorHintCount: hints.length,
      inspectorHintOpen: hintEl ? hintEl.getAttribute('data-inspector-open') : null,
      legacyTooltipCount: drawer.querySelectorAll(
        '.exec-gantt-tooltip, [data-exec-gantt-tooltip], template[data-exec-gantt-tooltip-template]'
      ).length,
      graphNodeCount: drawer.querySelectorAll('[data-exec-graph-node]').length,
      chainChipCount: drawer.querySelectorAll('[data-exec-graph-chain-chip="1"]').length,
      ganttRowCount: drawer.querySelectorAll('[data-exec-gantt-row]').length,
      ganttPhaseCount: drawer.querySelectorAll('[data-exec-graph-phase]').length,
      listRowCount: drawer.querySelectorAll('.exec-list .exec-row[data-exec-dispatch]').length
    }
  })
}

export async function runClickProbes(page, scenarioId) {
  const specs = getClickProbes(scenarioId)
  const initialMethods = await page.evaluate(() =>
    Array.isArray(window.__uiAuditActions)
      ? window.__uiAuditActions.map((entry) => entry.method)
      : []
  )
  let exists = false
  let hasReset = false
  let allResetWorked = specs.length > 0
  const probes = []
  for (const spec of specs) {
    const resetState = await page.evaluate(() => {
      const existsNow = Array.isArray(window.__uiAuditActions)
      const hasResetNow = typeof window.__uiAuditResetActions === 'function'
      let returned = null
      if (hasResetNow) returned = window.__uiAuditResetActions()
      const lengthAfter = existsNow ? window.__uiAuditActions.length : -1
      return {
        exists: existsNow,
        hasReset: hasResetNow,
        returnedEmpty: Array.isArray(returned) && returned.length === 0,
        lengthAfter
      }
    })
    exists = resetState.exists
    hasReset = resetState.hasReset
    if (!resetState.exists || !resetState.hasReset || !resetState.returnedEmpty || resetState.lengthAfter !== 0) {
      allResetWorked = false
    }
    const before = await readDropdownState(page)
    const beforeGraph = await readExecGraphState(page)
    const beforeFocus = await readFocusState(page)
    let clickError = null
    try {
      await page.click(spec.selector, { timeout: 5_000 })
      if (spec.waitFor) {
        await page.waitForSelector(spec.waitFor, { timeout: 5_000 })
      }
      await page.waitForTimeout(10)
    } catch (error) {
      clickError = error instanceof Error ? error.message : String(error)
    }
    const after = await readDropdownState(page)
    const afterGraph = await readExecGraphState(page)
    const afterFocus = await readFocusState(page)
    const actions = await page.evaluate(() =>
      Array.isArray(window.__uiAuditActions)
        ? window.__uiAuditActions.map((entry) => ({
            type: entry.type,
            method: entry.method,
            payload: entry.payload
          }))
        : []
    )
    probes.push({
      ...spec,
      before: { dropdowns: before, execGraph: beforeGraph, focus: beforeFocus },
      after: { dropdowns: after, execGraph: afterGraph, focus: afterFocus },
      actions,
      ...(clickError ? { clickError } : {})
    })
  }
  return {
    probes,
    health: {
      exists,
      hasReset,
      allResetWorked,
      resetCount: specs.length,
      initialMethods
    }
  }
}

export async function runRoundDetailProbes(page, scenarioId, consoleErrors, pageErrors) {
  const specs = getRoundDetailProbes(scenarioId)
  const probes = []
  for (const spec of specs) {
    const beforeActionsCount = await page.evaluate(() =>
      Array.isArray(window.__uiAuditActions) ? window.__uiAuditActions.length : 0
    )
    const trigger = await page.evaluate((selector) => {
      const el = document.querySelector(selector)
      if (!el) return null
      const rect = el.getBoundingClientRect()
      return {
        provider: el.getAttribute('data-round-provider') || '',
        sessionId: el.getAttribute('data-round-session-id') || '',
        roundIndex: Number(el.getAttribute('data-round-index')),
        scopeKey: el.getAttribute('data-round-scope-key') || '',
        rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
      }
    }, spec.selector)
    const before = await readDropdownState(page)
    let clickError = null
    try {
      await page.click(spec.selector, { timeout: 5_000 })
      if (spec.waitFor) {
        await page.waitForSelector(spec.waitFor, { timeout: 5_000 })
      }
      await page.waitForTimeout(40)
    } catch (error) {
      clickError = error instanceof Error ? error.message : String(error)
    }
    if (!trigger && !clickError) clickError = `gatilho da barra RN ausente: ${spec.selector}`
    const after = await readDropdownState(page)
    const popover = await page.evaluate((scopeKey) => {
      const scoped = scopeKey
        ? document.querySelector(
            `.round-tools-popover[data-round-tools-popover="${CSS.escape(scopeKey)}"]`
          )
        : null
      const el = scoped || document.querySelector('.round-tools-popover')
      if (!el) return { open: false, rows: [], overlaps: [] }
      const isVisible = (node) => {
        if (!node) return false
        const style = getComputedStyle(node)
        if (style.display === 'none' || style.visibility === 'hidden') return false
        const rect = node.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      }
      if (!isVisible(el)) return { open: false, rows: [], overlaps: [] }
      const rect = el.getBoundingClientRect()
      const card = el.closest('.bot-card[data-bot-card]')
      const cardRect = card ? card.getBoundingClientRect() : null
      const overlaps = []
      const seen = new Set()
      const consider = (node, label) => {
        if (!node || node === el || seen.has(node) || !isVisible(node)) return
        if (el.contains(node) || node.contains(el)) return
        seen.add(node)
        const r = node.getBoundingClientRect()
        const overlapX = Math.min(rect.right, r.right) - Math.max(rect.left, r.left)
        const overlapY = Math.min(rect.bottom, r.bottom) - Math.max(rect.top, r.top)
        if (overlapX > 0.5 && overlapY > 0.5) {
          overlaps.push({
            selector: label,
            label,
            overlapX: Math.round(overlapX * 100) / 100,
            overlapY: Math.round(overlapY * 100) / 100
          })
        }
      }
      for (const selector of [
        '.bot-activity-head',
        '.bot-chart-area',
        '.bot-chart-telemetry',
        '.bots-legend',
        '.bot-chart-foot',
        '.thread-chart-panel',
        '.round-tools-popover'
      ]) {
        for (const node of document.querySelectorAll(selector)) consider(node, selector)
      }
      const rows = Array.from(el.querySelectorAll('.round-tool-row')).map((row) => ({
        tool: (row.querySelector('.round-tool-name')?.textContent || '').replace(/\s+/g, ' ').trim(),
        status: (row.querySelector('.round-tool-status')?.textContent || '').replace(/\s+/g, ' ').trim(),
        target: (row.querySelector('.round-tool-target')?.textContent || '').replace(/\s+/g, ' ').trim(),
        targetTitle: row.querySelector('.round-tool-target')?.getAttribute('title') || '',
        duration: (row.querySelector('.round-tool-duration')?.textContent || '').replace(/\s+/g, ' ').trim()
      }))
      const titleText = (el.querySelector('.round-tools-title')?.textContent || '').replace(/\s+/g, ' ').trim()
      const isErrorState = Boolean(el.querySelector('.round-tools-state.is-error'))
      const horizontalOverflow = el.scrollWidth > el.clientWidth + 2
      return {
        open: true,
        scopeKey,
        titleText,
        rows,
        isErrorState,
        rect: {
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height
        },
        overlaps,
        withinViewport: rect.left >= -1 && rect.right <= window.innerWidth + 1,
        withinCard: !cardRect || (rect.left >= cardRect.left - 1 && rect.right <= cardRect.right + 1),
        horizontalOverflow
      }
    }, trigger?.scopeKey ?? '')
    const actions = await page.evaluate((startIndex) => {
      const list = Array.isArray(window.__uiAuditActions) ? window.__uiAuditActions : []
      return list.slice(startIndex).map((entry) => ({
        type: entry.type,
        method: entry.method,
        payload: entry.payload
      }))
    }, beforeActionsCount)
    probes.push({
      ...spec,
      trigger: trigger ?? {},
      before: { dropdowns: before },
      after: {
        dropdowns: after,
        roundPopover: {
          ...popover,
          consoleErrors: consoleErrors.length + pageErrors.length
        }
      },
      actions,
      ...(clickError ? { clickError } : {})
    })
  }
  return probes
}

export async function collectAntiDuplicationData(page) {
  return page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('.bot-card[data-bot-card]')).map((card) => {
      const botId = card.getAttribute('data-bot-card') || ''
      const text = (card.innerText || card.textContent || '').replace(/\s+/g, ' ').trim()
      const activeChatIds = []
      for (const thread of card.querySelectorAll('.threads .thread.session')) {
        const direct = thread.querySelector('[data-chat-id]')
        let chatId = direct?.getAttribute('data-chat-id') || ''
        if (!chatId) {
          const key = thread.getAttribute('data-thread-key') || ''
          const prefix = `session:${botId}:`
          if (key.startsWith(prefix)) chatId = key.slice(prefix.length)
        }
        if (chatId) activeChatIds.push(chatId)
      }
      const secondaryChatIds = Array.from(card.querySelectorAll('.bot-secondary-chat-row[data-chat-source="recent"]'))
        .map((row) => {
          const rowId = row.getAttribute('data-recent-chat-row') || ''
          if (rowId) return rowId
          return row.querySelector('[data-chat-id]')?.getAttribute('data-chat-id') || ''
        })
        .filter(Boolean)
      const workerThreads = []
      const sessionThreads = []
      const taskToggleDuplicates = []
      for (const thread of card.querySelectorAll('.threads .thread')) {
        if (
          thread.querySelector('[data-toggle-thread-tasks]') &&
          thread.querySelector('.task-checklist-card.is-collapsed')
        ) {
          taskToggleDuplicates.push(thread.getAttribute('data-thread-key') || '')
        }
        const threadClass = thread.getAttribute('class') || ''
        const threadKey = thread.getAttribute('data-thread-key') || ''
        const stateEl = thread.querySelector('.thread-state, .bot-secondary-chat-state')
        const stateClass = stateEl?.getAttribute('class') || ''
        const stateText = (stateEl?.textContent || '').replace(/\s+/g, ' ').trim()
        if (thread.classList.contains('session')) {
          sessionThreads.push({ threadKey, threadClass, stateClass, stateText })
          continue
        }
        const tagEl = thread.querySelector('.thread-legend .thread-worker-tag, .thread-legend .bot-worker-sub-tag')
        workerThreads.push({
          dispatchId: threadKey,
          threadClass,
          stateClass,
          stateText,
          tagText: (tagEl?.textContent || '').replace(/\s+/g, ' ').trim()
        })
      }
      const workerSubLineDispatchIds = Array.from(card.querySelectorAll('.bot-worker-sub-line'))
        .map((line) => line.getAttribute('data-worker-dispatch') || '')
        .filter(Boolean)
      const parentTasksDuplicates = []
      for (const node of card.querySelectorAll('.bot-chat-node')) {
        const nodeKey = node.getAttribute('data-chat-node') || 'chat-node'
        const dupOutsideBar = node.querySelectorAll(
          ':scope > .bot-chat-children .bot-chat-parent-tasks, :scope > .thread.session .thread-tasks-toggle'
        ).length
        if (dupOutsideBar > 0) parentTasksDuplicates.push(nodeKey)
      }
      const activityHead = card.querySelector('.bot-activity-head')
      const activityHeadText = (activityHead?.textContent || '').replace(/\s+/g, ' ').trim()
      const cleanHomeTooltipCount = Array.from(card.querySelectorAll('[title]')).filter((el) =>
        /pós-\/clear|after \/ clear/i.test(el.getAttribute('title') || '')
      ).length
      const legacyClearHintCount =
        cleanHomeTooltipCount + (text.match(/pós-\/clear|after \/ clear/giu) || []).length
      return {
        botId,
        text,
        activeChatIds,
        secondaryChatIds,
        workerThreads,
        sessionThreads,
        taskToggleDuplicates,
        parentTasksDuplicates,
        workerSubLineDispatchIds,
        activityHeadText,
        activityPillCount: card.querySelectorAll('.bot-activity-pill').length,
        scopePillCount: card.querySelectorAll('.bot-scope-count, .bot-scope-fixed').length,
        activityTone: card.getAttribute('data-activity-tone') || '',
        workerLines: card.querySelectorAll('.bot-worker-lines').length,
        delegationSlots: card.querySelectorAll('[data-bot-delegation-slot]').length,
        cleanHomeClassCount: card.querySelectorAll('.bot-clean-home').length,
        cleanHomeTooltipCount,
        legacyClearHintCount,
        hasDelegationPill: Boolean(card.querySelector('.bot-delegation-toggle'))
      }
    })
    const dropdowns = []
    for (const body of document.querySelectorAll('.thread .thread-body')) {
      const thread = body.closest('.thread')
      const dispatchId = thread?.getAttribute('data-thread-key') || ''
      const messageEl = body.querySelector('[data-dom-key^="thread-message:"]')
      const progressEl = body.querySelector('[data-dom-key^="thread-progress:"]')
      const valueOf = (el) => {
        if (!el) return null
        const spans = Array.from(el.children).filter((child) => !child.classList.contains('k'))
        if (spans.length > 0) return spans.map((span) => span.textContent || '').join(' ').trim()
        return (el.textContent || '').replace(/^\s*(Última mensagem|Progresso)\s*/, '').trim()
      }
      dropdowns.push({
        dispatchId,
        open: true,
        messageText: valueOf(messageEl),
        progressText: valueOf(progressEl)
      })
    }
    const isVisible = (el) => {
      const style = getComputedStyle(el)
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
        return false
      }
      if (el.getClientRects().length === 0) return false
      const rect = el.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
    }
    const drawerEl = document.getElementById('drawer')
    let drawer = { open: false }
    if (drawerEl && isVisible(drawerEl)) {
      const doneEl = drawerEl.querySelector('[data-dom-key="drawer-done"]')
      const nextEl = drawerEl.querySelector('[data-dom-key="drawer-next"]')
      const metaEl = drawerEl.querySelector('.drawer-meta')
      const previews = Array.from(drawerEl.querySelectorAll('.drawer-done-preview')).filter(isVisible)
      const liveBadges = Array.from(
        drawerEl.querySelectorAll('[data-telemetry-badge="live"]')
      ).filter(isVisible)
      const partialBadges = Array.from(
        drawerEl.querySelectorAll('[data-telemetry-badge="partial"], .drawer-meta .usage-partial')
      ).filter(isVisible)
      const inspectorTokens = []
      for (const tokensEl of drawerEl.querySelectorAll('.exec-inspector .exec-tokens')) {
        if (!isVisible(tokensEl)) continue
        const segments = Array.from(tokensEl.querySelectorAll('.exec-token-seg')).map((el) =>
          (el.textContent || '').trim()
        )
        inspectorTokens.push({
          text: (tokensEl.textContent || '').replace(/\s+/g, ' ').trim(),
          segments
        })
      }
      const graphNodes = Array.from(drawerEl.querySelectorAll('[data-exec-graph-node]')).map((node) => ({
        id: node.getAttribute('data-exec-graph-node') || '',
        kind: node.getAttribute('data-exec-node-kind') || ''
      }))
      const graphEdges = Array.from(drawerEl.querySelectorAll('[data-exec-graph-edge]')).map((edge) => ({
        id: edge.getAttribute('data-exec-graph-edge') || '',
        kind: edge.getAttribute('data-edge-kind') || ''
      }))
      drawer = {
        open: true,
        doneExpanded: doneEl?.getAttribute('data-drawer-done-state') === 'expanded',
        doneText: (doneEl?.textContent || '').replace(/\s+/g, ' ').trim(),
        previewCount: previews.length,
        nextBannerPresent: Boolean(nextEl),
        nextBannerInsideDone: Boolean(doneEl && nextEl && doneEl.contains(nextEl)),
        runningStatus: Array.from(
          drawerEl.querySelectorAll('.drawer-status-running[data-drawer-status="running"]')
        ).some(isVisible),
        liveTelemetryCount: liveBadges.length,
        partialTelemetryCount: partialBadges.length,
        metaHasPartialUsage: Boolean(
          metaEl &&
            Array.from(metaEl.querySelectorAll('.usage-partial')).some(isVisible)
        ),
        inspectorTokens,
        graphNodes,
        graphEdges
      }
    }
    const baseDelta = []
    for (const selector of [
      '.bot-seg-base',
      '.bot-seg-delta',
      '.rr-bar',
      '.rr-bar-new',
      '.bot-swatch.base',
      '.bot-swatch.new'
    ]) {
      for (const el of document.querySelectorAll(selector)) {
        if (!isVisible(el)) continue
        baseDelta.push({ selector, backgroundColor: getComputedStyle(el).backgroundColor })
      }
    }
    return { cards, dropdowns, drawer, baseDelta }
  })
}
