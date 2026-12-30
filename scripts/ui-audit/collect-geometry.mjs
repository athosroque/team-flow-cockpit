import {
  BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS,
  HOST_FILTER_TOOLBAR_SELECTORS,
  STATIC_CONTROL_SELECTORS,
  TOPBAR_GEOMETRY_SELECTORS
} from '../ui-audit-checks.mjs'
import { collectFocusModeGeometryData } from './collect-focus-mode.mjs'

export async function collectCssGeometryData(page, viewportLabel, selectors) {
  const data = await page.evaluate(
    ({
      viewport,
      clickableSelectors,
      staticSelectors,
      dashedSelectors,
      hostToolbarSelectors,
      topbarSelectors,
      visibilitySelectors
    }) => {
      const isVisible = (el) => {
        const style = getComputedStyle(el)
        if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
          return false
        }
        if (el.getClientRects().length === 0) return false
        const rect = el.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      }
      const labelOf = (el) => {
        const tag = el.tagName ? el.tagName.toLowerCase() : '?'
        const id = el.id ? `#${el.id}` : ''
        const className =
          typeof el.className === 'string' && el.className.trim()
            ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}`
            : ''
        const data =
          el.getAttribute('data-bot-card') ||
          el.getAttribute('data-thread-key') ||
          el.getAttribute('data-copy-dispatch-id') ||
          el.getAttribute('data-dom-key') ||
          ''
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 36)
        return `${tag}${id}${className}${data ? ` [${data}]` : ''}${text ? ` "${text}"` : ''}`
      }
      const rectOf = (el) => {
        const r = el.getBoundingClientRect()
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
      }

      const visibilityElements = []
      for (const selector of visibilitySelectors) {
        for (const el of document.querySelectorAll(selector)) {
          if (!isVisible(el)) continue
          const card = el.closest('.bot-card[data-bot-card]')
          visibilityElements.push({
            viewport,
            selector,
            label: labelOf(el),
            rect: rectOf(el),
            cardRect: card ? rectOf(card) : null,
            viewportWidth: window.innerWidth
          })
        }
      }

      const clickableCursors = []
      for (const selector of clickableSelectors) {
        for (const el of document.querySelectorAll(selector)) {
          if (!isVisible(el)) continue
          clickableCursors.push({
            viewport,
            selector,
            label: labelOf(el),
            cursor: getComputedStyle(el).cursor
          })
        }
      }

      const staticControls = []
      for (const selector of staticSelectors) {
        for (const el of document.querySelectorAll(selector)) {
          if (!isVisible(el)) continue
          const clickableAncestor = el.closest('button, a, [data-open-bot], [data-open-workspace], [data-open-item], [data-open-external], [data-toggle-thread]')
          staticControls.push({
            viewport,
            selector,
            label: labelOf(el),
            tagName: el.tagName,
            cursor: getComputedStyle(el).cursor,
            interactive: Boolean(clickableAncestor)
          })
        }
      }

      const dashedBorders = []
      const seenDashed = new Set()
      for (const selector of dashedSelectors) {
        for (const el of document.querySelectorAll(selector)) {
          if (seenDashed.has(el)) continue
          seenDashed.add(el)
          if (!isVisible(el)) continue
          const style = getComputedStyle(el)
          dashedBorders.push({
            viewport,
            selector,
            label: labelOf(el),
            sides: {
              top: style.borderTopStyle,
              right: style.borderRightStyle,
              bottom: style.borderBottomStyle,
              left: style.borderLeftStyle
            }
          })
        }
      }

      const docEl = document.documentElement
      const overflow = [
        {
          viewport,
          clientWidth: docEl.clientWidth,
          scrollWidth: Math.max(docEl.scrollWidth, document.body ? document.body.scrollWidth : 0),
          innerWidth: window.innerWidth
        }
      ]
      const addOverflowEntry = (selector, el) => {
        if (!el || !isVisible(el)) return
        overflow.push({
          viewport,
          selector,
          clientWidth: el.clientWidth,
          scrollWidth: el.scrollWidth,
          innerWidth: window.innerWidth
        })
      }
      addOverflowEntry('.drawer', document.getElementById('drawer'))
      addOverflowEntry('.drawer-content', document.querySelector('#drawer .drawer-content'))
      addOverflowEntry(
        '.drawer .insights-section',
        document.querySelector('#drawer .insights-section[data-dom-key="drawer-insights"]')
      )
      addOverflowEntry('.drawer .drawer-stage-stepper', document.querySelector('#drawer .drawer-stage-stepper'))
      addOverflowEntry('.drawer .drawer-meta-grid', document.querySelector('#drawer .drawer-meta-grid'))
      addOverflowEntry(
        '.drawer .drawer-participants',
        document.querySelector('#drawer .drawer-participants')
      )
      addOverflowEntry('.drawer .done-participant-stack', document.querySelector('#drawer .done-participant-stack'))
      addOverflowEntry('.drawer .drawer-done', document.querySelector('#drawer [data-dom-key="drawer-done"]'))
      addOverflowEntry('.drawer .exec-handoff', document.querySelector('#drawer .exec-handoff'))
      addOverflowEntry(
        '.drawer .exec-handoff-workers',
        document.querySelector('#drawer .exec-handoff-workers')
      )
      addOverflowEntry('.drawer .insights-audit-head', document.querySelector('#drawer .insights-audit-head'))
      addOverflowEntry('.drawer .exec-dag', document.querySelector('#drawer .exec-dag'))
      addOverflowEntry('.drawer .exec-inspector', document.querySelector('#drawer .exec-inspector'))
      for (const chain of document.querySelectorAll('#drawer .exec-graph-chain')) {
        addOverflowEntry('.drawer .exec-graph-chain', chain)
        for (const chip of chain.querySelectorAll('.exec-graph-chain-chip')) {
          addOverflowEntry('.drawer .exec-graph-chain-chip', chip)
        }
      }
      for (const gantt of document.querySelectorAll('#drawer .exec-graph-gantt')) {
        addOverflowEntry('.drawer .exec-graph-gantt', gantt)
      }
      for (const row of document.querySelectorAll('#drawer .exec-graph-gantt-row')) {
        addOverflowEntry('.drawer .exec-graph-gantt-row', row)
        for (const track of row.querySelectorAll('.exec-graph-gantt-track')) {
          addOverflowEntry('.drawer .exec-graph-gantt-track', track)
        }
      }
      for (const phase of document.querySelectorAll('#drawer .exec-graph-gantt-phase')) {
        addOverflowEntry('.drawer .exec-graph-gantt-phase', phase)
      }
      for (const selector of [
        '.drawer .exec-inspector-body',
        '.drawer .insights-audit-body',
        '.drawer .insights-kpi-strip',
        '.drawer .insights-kpi-card',
        '.drawer .insights-subpanel',
        '.drawer .insights-skills-wrap',
        '.drawer .insights-skill-chip',
        '.drawer .insights-long-row',
        '.drawer .insights-time-bar',
        '.drawer .insights-time-pills',
        '.drawer .insights-pending-row'
      ]) {
        for (const el of document.querySelectorAll(`#drawer ${selector.replace('.drawer ', '')}`)) {
          addOverflowEntry(selector, el)
        }
      }
      addOverflowEntry(
        '.drawer .task-checklist-progress',
        document.querySelector('#drawer .task-checklist-progress')
      )
      for (const row of document.querySelectorAll('.thread-row')) {
        addOverflowEntry('.thread-row', row)
      }
      for (const panel of document.querySelectorAll('.thread-chart-panel')) {
        addOverflowEntry('.thread-chart-panel', panel)
      }
      for (const telemetry of document.querySelectorAll('.thread-chart-telemetry')) {
        addOverflowEntry('.thread-chart-telemetry', telemetry)
      }
      for (const chatRow of document.querySelectorAll('.bot-secondary-chat-row')) {
        addOverflowEntry('.bot-secondary-chat-row', chatRow)
      }
      for (const children of document.querySelectorAll('.bot-chat-children')) {
        addOverflowEntry('.bot-chat-children', children)
      }
      for (const selector of topbarSelectors) {
        for (const el of document.querySelectorAll(selector)) {
          addOverflowEntry(selector, el)
        }
      }

      const siblingGroups = []
      const execGraphNodes = []
      const seenContainers = new Set()
      const addGroup = (groupName, container) => {
        if (!container || seenContainers.has(container)) return
        seenContainers.add(container)
        const containerStyle = getComputedStyle(container)
        if (containerStyle.display === 'none' || containerStyle.visibility === 'hidden') return
        const containerRect = container.getBoundingClientRect()
        if (containerRect.width <= 0 || containerRect.height <= 0) return
        const items = []
        for (const child of Array.from(container.children)) {
          const childStyle = getComputedStyle(child)
          if (childStyle.display === 'none' || childStyle.visibility === 'hidden') continue
          const rect = child.getBoundingClientRect()
          if (rect.width <= 0 || rect.height <= 0) continue
          items.push({ label: labelOf(child), position: childStyle.position, rect: rectOf(child) })
        }
        if (items.length < 2) return
        siblingGroups.push({
          viewport,
          group: groupName,
          container: labelOf(container),
          items
        })
      }

      for (const card of document.querySelectorAll('.bot-card[data-bot-card]')) {
        const botId = card.getAttribute('data-bot-card') || ''
        addGroup(`bot-card:${botId}`, card)
        const head = card.querySelector(':scope > .bot-head')
        if (head) {
          addGroup(`bot-head:${botId}`, head)
          addGroup(`bot-head-main:${botId}`, head.querySelector('.pa-id'))
          addGroup(`bot-head-actions:${botId}`, head.querySelector('.bot-actions'))
          const idBlock = head.querySelector('.pa-id')
          if (idBlock) addGroup(`bot-head-text:${botId}`, idBlock.querySelector('.bot-head-text'))
          addGroup(`bot-name-line:${botId}`, head.querySelector('.bot-name-line'))
          addGroup(`bot-chips:${botId}`, head.querySelector('.bot-chips'))
        }
        const compactRow = card.querySelector('.bot-compact-row')
        if (compactRow) {
          addGroup(`bot-compact-row:${botId}`, compactRow)
          addGroup(`bot-compact-toggle:${botId}`, compactRow.querySelector('.bot-compact-toggle'))
        }
        addGroup(`bot-row-foot:${botId}`, card.querySelector(':scope > .bot-row-foot'))
        for (const thread of card.querySelectorAll('.thread')) {
          const threadKey = thread.getAttribute('data-thread-key') || ''
          const threadHead = thread.querySelector(':scope > .thread-head')
          if (!threadHead) continue
          addGroup(`thread-head:${botId}:${threadKey}`, threadHead)
          addGroup(`thread-row-1:${botId}:${threadKey}`, threadHead.querySelector('.thread-row-1'))
          addGroup(`thread-row-2:${botId}:${threadKey}`, threadHead.querySelector('.thread-row-2'))
          addGroup(`thread-row-3:${botId}:${threadKey}`, threadHead.querySelector('.thread-row-3'))
          addGroup(`thread-title-row:${botId}:${threadKey}`, threadHead.querySelector('.thread-title-row'))
          addGroup(`thread-legend:${botId}:${threadKey}`, threadHead.querySelector('.thread-legend'))
          addGroup(`thread-head-meta:${botId}:${threadKey}`, threadHead.querySelector('.thread-row-1 .thread-head-meta'))
          addGroup(`thread-row-2-meta:${botId}:${threadKey}`, threadHead.querySelector('.thread-row-2-meta'))
          addGroup(`thread-row-3-meta:${botId}:${threadKey}`, threadHead.querySelector('.thread-row-3-meta'))
          const chartPanel = thread.querySelector(':scope > .thread-chart-slot > .thread-chart-panel')
          if (chartPanel) {
            addGroup(`thread-chart-panel:${botId}:${threadKey}`, chartPanel)
            addGroup(`thread-chart-telemetry:${botId}:${threadKey}`, chartPanel.querySelector('.thread-chart-telemetry'))
          }
        }
        for (const row of card.querySelectorAll('.bot-secondary-chat-row')) {
          const rowKey = row.getAttribute('data-recent-chat-row') || row.getAttribute('data-chat-parent') || ''
          addGroup(`secondary-chat-row:${botId}:${rowKey}`, row.querySelector('.bot-secondary-chat-main') ?? row)
          addGroup(`secondary-chat-main:${botId}:${rowKey}`, row.querySelector('.bot-secondary-chat-main'))
        }
        for (const children of card.querySelectorAll('.bot-chat-children')) {
          const nodeKey = children.getAttribute('data-chat-children') || ''
          addGroup(`chat-children:${botId}:${nodeKey}`, children)
        }
        for (const selector of visibilitySelectors) {
          let index = 0
          for (const el of card.querySelectorAll(selector)) {
            if (!isVisible(el)) continue
            addGroup(`bot-card-visibility:${selector}:${botId}:${index}`, el)
            index += 1
          }
        }
        for (const popover of card.querySelectorAll('.round-tools-popover')) {
          if (!isVisible(popover)) continue
          addOverflowEntry('.round-tools-popover', popover)
          const chartBlock = popover.closest('.bot-chart-block')
          if (chartBlock && isVisible(chartBlock)) addGroup(`bot-chart-block:${botId}`, chartBlock)
        }
      }
      for (const row of document.querySelectorAll('.pa-row')) {
        if (row.closest('.bot-card[data-bot-card]')) continue
        if (!isVisible(row)) continue
        addGroup(`pa-row:${labelOf(row).slice(0, 60)}`, row)
      }
      for (const selector of hostToolbarSelectors) {
        const container = document.querySelector(selector)
        addOverflowEntry(selector, container)
        if (container) {
          addGroup(selector === '.bots-toolbar' ? 'bots-toolbar' : 'bots-host-filter', container)
        }
      }
      const topbarRoot = document.querySelector('.pa-top')
      if (topbarRoot) {
        addGroup('topbar:pa-top', topbarRoot)
        const topbarLeft = topbarRoot.querySelector('.pa-top-left')
        if (topbarLeft) addGroup('topbar:pa-top-left', topbarLeft)
        const topbarHud = topbarRoot.querySelector('.pa-hud')
        if (topbarHud) addGroup('topbar:pa-hud', topbarHud)
      }
      const topbarDrawers = document.querySelector('.pa-top-drawers')
      if (topbarDrawers) {
        addGroup('topbar:pa-top-drawers', topbarDrawers)
        const topbarNeedsSlot = topbarDrawers.querySelector('.top-header-needs-slot')
        if (topbarNeedsSlot) addGroup('topbar:top-header-needs-slot', topbarNeedsSlot)
      }
      let topbarButtonIndex = 0
      for (const drawerBtn of document.querySelectorAll('.top-drawer-btn')) {
        addGroup(`topbar:top-drawer-btn:${topbarButtonIndex}`, drawerBtn)
        topbarButtonIndex += 1
      }
      const topBarLines = []
      const topbarEl = document.querySelector('.pa-top')
      if (topbarEl && isVisible(topbarEl)) {
        const topbarPartSelectors = [
          '.pa-top-left',
          '.pa-top-left .pa-brand',
          '.pa-top-drawers',
          '.pa-top-drawers .top-drawer-btn',
          '.pa-top-drawers .top-header-needs',
          '.pa-hud',
          '.pa-hud .pa-hud-group',
          '.pa-hud .pa-hud-chip',
          '.pa-hud .pa-hud-sep',
          '.pa-hud .sys-chip',
          '.pa-hud .alerts-snooze'
        ]
        const seenTopbarParts = new Set()
        const elements = []
        for (const selector of topbarPartSelectors) {
          for (const el of topbarEl.querySelectorAll(selector)) {
            if (seenTopbarParts.has(el) || !isVisible(el)) continue
            seenTopbarParts.add(el)
            elements.push({ selector, label: labelOf(el), rect: rectOf(el) })
          }
        }
        topBarLines.push({
          viewport,
          selector: '.pa-top',
          label: labelOf(topbarEl),
          rootRect: rectOf(topbarEl),
          elements
        })
      }

      for (const row of document.querySelectorAll('.done-row')) {
        addGroup(`done-row:${row.getAttribute('data-dom-key') || labelOf(row).slice(0, 40)}`, row.querySelector('.done-row-meta'))
      }
      const drawerEl = document.getElementById('drawer')
      if (drawerEl && isVisible(drawerEl)) {
        addGroup('drawer-content', drawerEl.querySelector('.drawer-content'))
        addGroup('drawer-meta-grid', drawerEl.querySelector('.drawer .drawer-meta-grid'))
        addGroup('drawer-edge:inspector-top', drawerEl.querySelector('.inspector-top'))
        addGroup('drawer-edge:stage-head', drawerEl.querySelector('.drawer-stage-head'))
        addGroup('drawer-edge:badges', drawerEl.querySelector('.drawer-badges'))
        addGroup('drawer-edge:footer', drawerEl.querySelector('.drawer-footer'))
        addGroup('drawer-stage-stepper', drawerEl.querySelector('.drawer .drawer-stage-stepper'))
        addGroup('drawer-participants', drawerEl.querySelector('.drawer .drawer-participants'))
        addGroup('drawer-done', drawerEl.querySelector('[data-dom-key="drawer-done"]'))
        addGroup('drawer-done-head', drawerEl.querySelector('.drawer-done-head'))
        addGroup('drawer-task-checklist', drawerEl.querySelector('.task-checklist-card'))
        addGroup('drawer-exec-block', drawerEl.querySelector('[data-dom-key^="exec-block:"]'))
        addGroup('drawer-exec-list', drawerEl.querySelector('.drawer .exec-list'))
        addGroup('drawer-exec-graph', drawerEl.querySelector('.exec-dag'))
        addGroup('drawer-exec-inspector', drawerEl.querySelector('.exec-inspector'))
        for (const graphEl of drawerEl.querySelectorAll('[data-exec-graph]')) {
          if (!isVisible(graphEl)) continue
          const containerRect = rectOf(graphEl)
          const nodeItems = []
          for (const nodeEl of graphEl.querySelectorAll('[data-exec-graph-node]')) {
            if (!isVisible(nodeEl)) continue
            const nodeId = nodeEl.getAttribute('data-exec-graph-node') || ''
            const rect = rectOf(nodeEl)
            execGraphNodes.push({
              viewport,
              selector: '[data-exec-graph-node]',
              nodeId,
              label: labelOf(nodeEl),
              rect,
              containerRect,
              viewportWidth: window.innerWidth
            })
            nodeItems.push({ label: nodeId, position: 'static', rect })
          }
          if (nodeItems.length >= 2) {
            siblingGroups.push({
              viewport,
              group: 'exec-graph-nodes',
              container: labelOf(graphEl),
              items: nodeItems
            })
          }
          for (const chainEl of graphEl.querySelectorAll('.exec-graph-chain')) {
            if (!isVisible(chainEl)) continue
            addGroup(`exec-graph-chain:${labelOf(chainEl).slice(0, 50)}`, chainEl)
            for (const chipEl of chainEl.querySelectorAll('.exec-graph-chain-chip')) {
              if (!isVisible(chipEl)) continue
              addGroup('exec-graph-chain-chips', chipEl)
            }
          }
          for (const ganttEl of graphEl.querySelectorAll('.exec-graph-gantt')) {
            if (!isVisible(ganttEl)) continue
            const ganttWindow = ganttEl.getAttribute('data-exec-gantt-window') || labelOf(ganttEl).slice(0, 40)
            addGroup(`exec-graph-gantt:${ganttWindow}`, ganttEl)
            for (const rowEl of ganttEl.querySelectorAll('.exec-graph-gantt-row')) {
              if (!isVisible(rowEl)) continue
              addGroup('exec-graph-gantt-rows', rowEl)
              const trackEl = rowEl.querySelector('.exec-graph-gantt-track')
              if (trackEl && isVisible(trackEl)) addGroup('exec-graph-gantt-tracks', trackEl)
            }
            for (const phasesEl of graphEl.querySelectorAll('.exec-graph-gantt-phases')) {
              if (!isVisible(phasesEl)) continue
              addGroup(`exec-graph-gantt-phases:${phasesEl.getAttribute('data-exec-gantt-phases') || 'phases'}`, phasesEl)
            }
          }
        }
        for (const handoff of drawerEl.querySelectorAll('.exec-handoff')) {
          const key = handoff.getAttribute('data-exec-handoff') || 'handoff'
          addGroup(`drawer-handoff:${key}`, handoff)
          addGroup(`drawer-handoff-head:${key}`, handoff.querySelector('.exec-handoff-head'))
          addGroup(`drawer-handoff-workers:${key}`, handoff.querySelector('.exec-handoff-workers'))
        }
        for (const row of drawerEl.querySelectorAll('.exec-row')) {
          const key = row.getAttribute('data-exec-dispatch') || labelOf(row).slice(0, 40)
          addGroup(`drawer-exec-row:${key}`, row)
        }
      }
      const drawerGrids = []
      const drawerEdgeElements = []
      if (drawerEl && isVisible(drawerEl)) {
        const drawerRect = rectOf(drawerEl)
        const pushDrawerEdge = (kind, selector, el) => {
          if (!el || !isVisible(el)) return
          drawerEdgeElements.push({
            viewport,
            kind,
            selector,
            label: labelOf(el),
            rect: rectOf(el),
            drawerRect,
            viewportWidth: window.innerWidth
          })
        }
        pushDrawerEdge('close', '.drawer .close', drawerEl.querySelector('.close'))
        for (const el of drawerEl.querySelectorAll('.drawer-stage-head > .pill')) {
          pushDrawerEdge('status-badge', '.drawer .drawer-stage-head > .pill', el)
        }
        for (const el of drawerEl.querySelectorAll('.drawer-badges > *')) {
          pushDrawerEdge('badge', '.drawer .drawer-badges > *', el)
        }
        for (const el of drawerEl.querySelectorAll('.drawer .drawer-meta-grid > .drawer-meta-cell')) {
          pushDrawerEdge('meta-card', '.drawer .drawer-meta-cell', el)
        }
        for (const el of drawerEl.querySelectorAll('.drawer .insights-kpi-card')) {
          pushDrawerEdge('insights-card', '.drawer .insights-kpi-card', el)
        }
        for (const el of drawerEl.querySelectorAll('.drawer .task-checklist-card')) {
          pushDrawerEdge('task-card', '.drawer .task-checklist-card', el)
        }
        pushDrawerEdge('footer', '.drawer .drawer-footer', drawerEl.querySelector('.drawer-footer'))
        for (const el of drawerEl.querySelectorAll('.drawer-footer .ghost-btn')) {
          pushDrawerEdge('footer-button', '.drawer .drawer-footer .ghost-btn', el)
        }
        const gridEl = drawerEl.querySelector('.drawer .drawer-meta-grid')
        if (gridEl && isVisible(gridEl)) {
          const cards = []
          for (const card of gridEl.querySelectorAll(':scope > .drawer-meta-cell')) {
            if (!isVisible(card)) continue
            cards.push({ label: labelOf(card), rect: rectOf(card) })
          }
          const columns = getComputedStyle(gridEl)
            .gridTemplateColumns.split(/\s+/)
            .filter(Boolean).length
          drawerGrids.push({
            viewport,
            columns,
            containerRect: rectOf(gridEl),
            clientWidth: gridEl.clientWidth,
            scrollWidth: gridEl.scrollWidth,
            cards
          })
        }
      }
      const drawerInsights = document.querySelector('#drawer .insights-section[data-dom-key="drawer-insights"]')
      if (drawerInsights && isVisible(drawerInsights)) {
        addGroup('drawer-insights-section', drawerInsights)
        addGroup('drawer-insights-audit-head', drawerInsights.querySelector('.insights-audit-head'))
        addGroup(
          'drawer-insights-audit-body',
          drawerInsights.querySelector(':scope > .insights-audit-body')
        )
        const kpiStrip = drawerInsights.querySelector('.insights-kpi-strip')
        if (kpiStrip && isVisible(kpiStrip)) {
          addGroup('drawer-insights-kpi-strip', kpiStrip)
          for (const card of kpiStrip.querySelectorAll(':scope > .insights-kpi-card')) {
            addGroup(`drawer-insights-kpi:${card.getAttribute('data-dom-key') || 'kpi'}`, card)
          }
        }
        for (const panel of drawerInsights.querySelectorAll('.insights-subpanel')) {
          if (!isVisible(panel)) continue
          const key = panel.getAttribute('data-dom-key') || 'subpanel'
          addGroup(`drawer-insights-subpanel:${key}`, panel)
          addGroup(`drawer-insights-head:${key}`, panel.querySelector(':scope > .insights-subpanel-head'))
          const skillsWrap = panel.querySelector('.insights-skills-wrap')
          if (skillsWrap) {
            addGroup('drawer-insights-skills-wrap', skillsWrap)
            for (const chip of skillsWrap.querySelectorAll('.insights-skill-chip')) {
              addGroup(`drawer-insights-skill-chip:${labelOf(chip).slice(0, 40)}`, chip)
            }
          }
          const longList = panel.querySelector('.insights-long-list')
          if (longList) {
            addGroup('drawer-insights-long-list', longList)
            for (const row of longList.querySelectorAll('.insights-long-row')) {
              addGroup(`drawer-insights-long-row:${labelOf(row).slice(0, 40)}`, row)
            }
          }
          addGroup(`drawer-insights-pills:${key}`, panel.querySelector('.insights-time-pills'))
          addGroup(`drawer-insights-pending:${key}`, panel.querySelector('.insights-pending-row'))
        }
        addGroup('drawer-insights-notes', drawerInsights.querySelector('.insights-notes'))
      }

      const participantSteps = []
      for (const containerEl of drawerEl.querySelectorAll('.drawer .drawer-participants[data-participant-count]')) {
        if (!isVisible(containerEl)) continue
        const steps = Array.from(containerEl.querySelectorAll(':scope > .drawer-participant-step'))
        const participantCount = Number(containerEl.getAttribute('data-participant-count')) || 0
        const containerRect = rectOf(containerEl)
        steps.forEach((stepEl, index) => {
          if (!isVisible(stepEl)) return
          const arrowEl = stepEl.querySelector(':scope > .drawer-participant-arrow')
          const chipEl = stepEl.querySelector(':scope > .drawer-participant')
          participantSteps.push({
            viewport,
            container: 'drawer-participants',
            participantCount,
            stepCount: steps.length,
            index,
            label: labelOf(stepEl).slice(0, 60),
            stepRect: rectOf(stepEl),
            containerRect,
            hasArrow: Boolean(arrowEl),
            arrowRect: arrowEl && isVisible(arrowEl) ? rectOf(arrowEl) : null,
            chipRect: chipEl && isVisible(chipEl) ? rectOf(chipEl) : null,
            arrowBeforeChip:
              arrowEl && chipEl
                ? Boolean(
                    arrowEl.compareDocumentPosition(chipEl) & Node.DOCUMENT_POSITION_FOLLOWING
                  )
                : null,
            arrowAfterChip:
              arrowEl && chipEl
                ? Boolean(
                    chipEl.compareDocumentPosition(arrowEl) & Node.DOCUMENT_POSITION_FOLLOWING
                  )
                : null,
            arrowIsLastChild: arrowEl ? stepEl.lastElementChild === arrowEl : null,
            chipInsideStep: chipEl ? stepEl.contains(chipEl) : false
          })
        })
      }

      const insightsTimeBars = []
      for (const barEl of drawerEl.querySelectorAll('.drawer .insights-time-bar')) {
        if (!isVisible(barEl)) continue
        const barRect = rectOf(barEl)
        const segments = Array.from(barEl.querySelectorAll(':scope > .insights-time-seg'))
          .filter(isVisible)
          .map((segEl) => {
            const classList = Array.from(segEl.classList)
            const bucketClass = classList.find((name) => name.startsWith('is-') && name !== 'is-active')
            const declared = parseFloat(segEl.style.width || '')
            const segRect = rectOf(segEl)
            return {
              bucket: bucketClass ? bucketClass.slice(3) : '',
              renderedWidthPct:
                barRect.width > 0 ? (segRect.width / barRect.width) * 100 : NaN,
              styleWidthPct: Number.isFinite(declared) ? declared : NaN,
              title: segEl.getAttribute('title') || ''
            }
          })
        const rows = Array.from(
          drawerEl.querySelectorAll('.drawer .insights-time-row')
        )
          .filter(isVisible)
          .map((rowEl) => ({
            bucket: rowEl.getAttribute('data-time-bucket') || '',
            text: (rowEl.textContent || '').replace(/\s+/g, ' ').trim()
          }))
        insightsTimeBars.push({
          viewport,
          selector: '.drawer .insights-time-bar',
          rect: barRect,
          clientWidth: barEl.clientWidth,
          scrollWidth: barEl.scrollWidth,
          segments,
          rows
        })
      }

      const pipeRows = []
      for (const row of document.querySelectorAll('.pipe-row')) {
        if (!isVisible(row)) continue
        const stage = row.querySelector('.pipe-stage')
        const item = row.querySelector('.pipe-item')
        if (!stage || !item) continue
        const badge = stage.querySelector('.stage-badge') ?? stage
        if (!isVisible(item) || !isVisible(badge)) continue
        pipeRows.push({
          viewport,
          rowKey: row.getAttribute('data-open-item') || row.getAttribute('data-dom-key') || '',
          label: labelOf(row),
          stage: rectOf(stage),
          badge: rectOf(badge),
          item: rectOf(item),
          viewportWidth: window.innerWidth
        })
      }

      const chatChildDots = []
      for (const child of document.querySelectorAll('.bot-chat-child[data-chat-child]')) {
        if (!isVisible(child)) continue
        const thread = child.querySelector('.thread')
        const visibleDots = Array.from(child.querySelectorAll('.bot-chat-dot')).filter(isVisible)
        chatChildDots.push({
          viewport,
          childKey: child.getAttribute('data-chat-child') || child.getAttribute('data-dom-key') || '',
          selector: '.bot-chat-child',
          dotCount: visibleDots.length,
          workerLinked: Boolean(thread && thread.classList.contains('is-worker-linked')),
          threadClass: thread ? thread.className : '',
          pseudoBeforeDisplay: thread ? getComputedStyle(thread, '::before').display : 'missing'
        })
      }

      const tasksAlignments = []
      for (const bar of document.querySelectorAll('.bot-secondary-chat-row.bot-chat-parent')) {
        if (!isVisible(bar)) continue
        const tasks = bar.querySelector(':scope > .bot-chat-parent-tasks')
        if (!tasks || !isVisible(tasks)) continue
        const node = bar.closest('.bot-chat-node')
        const children = node ? node.querySelector(':scope > .bot-chat-children') : null
        tasksAlignments.push({
          viewport,
          selector: '.bot-chat-parent-tasks',
          label: labelOf(tasks),
          scope: 'parent-bar',
          parentKey: bar.getAttribute('data-chat-parent') || '',
          slot: rectOf(tasks),
          bar: rectOf(bar),
          childrenTop: children && isVisible(children) ? rectOf(children).top : null
        })
      }

      const treeContinuity = []
      for (const node of document.querySelectorAll('.bot-chat-node')) {
        const parentBar = node.querySelector(':scope > .thread.session')
        if (!parentBar || !isVisible(parentBar)) continue
        const children = node.querySelector(':scope > .bot-chat-children')
        if (!children || !isVisible(children)) continue
        treeContinuity.push({
          viewport,
          chatNode: node.getAttribute('data-chat-node') || '',
          parentBarLabel: labelOf(parentBar),
          parentBarRect: rectOf(parentBar),
          childrenLabel: labelOf(children),
          childrenRect: rectOf(children)
        })
      }

      const workerTreeStatus = []
      for (const child of document.querySelectorAll('.bot-chat-child')) {
        if (!isVisible(child)) continue
        const thread = child.querySelector('.thread.is-worker-linked')
        if (!thread || !isVisible(thread)) continue
        const row1 = thread.querySelector('.thread-row-1')
        workerTreeStatus.push({
          viewport,
          childKey: child.getAttribute('data-chat-child') || '',
          threadKey: thread.getAttribute('data-thread-key') || '',
          threadClass: thread.getAttribute('class') || '',
          row1Text: (row1?.textContent || '').replace(/\s+/g, ' ').trim(),
          row2Wait: Boolean(thread.querySelector('.thread-row-2 .thread-review-status.st-wait'))
        })
      }

      const ganttBlocks = []
      const ganttTheme = document.documentElement.getAttribute('data-ui-audit-theme') || ''
      for (const ganttEl of document.querySelectorAll('#drawer .exec-graph-gantt')) {
        if (!isVisible(ganttEl)) continue
        const legacyTooltips = Array.from(
          ganttEl.querySelectorAll('.exec-gantt-tooltip, [data-exec-gantt-tooltip]')
        ).filter(isVisible)
        const templates = ganttEl.querySelectorAll('template[data-exec-gantt-tooltip-template]')
        const nativeTitles = []
        if (ganttEl.hasAttribute('title')) {
          nativeTitles.push({ selector: '.exec-graph-gantt', title: ganttEl.getAttribute('title') || '' })
        }
        for (const titled of ganttEl.querySelectorAll('[title]')) {
          nativeTitles.push({ selector: labelOf(titled), title: titled.getAttribute('title') || '' })
        }
        const bars = []
        for (const bar of ganttEl.querySelectorAll('[data-exec-gantt-bar="1"]')) {
          if (!isVisible(bar)) continue
          const rowEl = bar.closest('[data-exec-gantt-row]')
          const trackEl = bar.closest('.exec-graph-gantt-track')
          const barTextEl = bar.querySelector('.exec-graph-gantt-bar-text')
          const styleWidthMatch = /(?:^|;)\s*width\s*:\s*([\d.]+)%/.exec(bar.getAttribute('style') || '')
          const declaredWidthPct = styleWidthMatch ? Number(styleWidthMatch[1]) : NaN
          const barRect = rectOf(bar)
          const trackRect = trackEl ? rectOf(trackEl) : null
          const geometryWidthPct =
            trackRect && trackRect.width > 0 ? (barRect.width / trackRect.width) * 100 : NaN
          bars.push({
            nodeId: rowEl?.getAttribute('data-exec-gantt-row') || '',
            widthPct: Number.isFinite(declaredWidthPct) ? declaredWidthPct : geometryWidthPct,
            geometryWidthPct,
            hasTextEl: Boolean(barTextEl),
            text: (barTextEl?.textContent ?? bar.textContent ?? '').replace(/\s+/g, ' ').trim(),
            overflow:
              bar.scrollWidth > bar.clientWidth + 1 ||
              (barTextEl ? barTextEl.scrollWidth > barTextEl.clientWidth + 1 : false)
          })
        }
        const labels = []
        for (const rowEl of ganttEl.querySelectorAll(
          '[data-exec-gantt-row], [data-exec-graph-phase]'
        )) {
          if (!isVisible(rowEl)) continue
          const labelEl =
            rowEl.querySelector('.exec-graph-gantt-label') ||
            rowEl.querySelector('.exec-graph-gantt-phase-label')
          if (!labelEl || !isVisible(labelEl)) continue
          const labelText = (labelEl.textContent || '').replace(/\s+/g, ' ').trim()
          labels.push({
            nodeId:
              rowEl.getAttribute('data-exec-gantt-row') ||
              rowEl.getAttribute('data-exec-graph-node') ||
              '',
            text: labelText,
            truncatedAscii: /\d+\.\./.test(labelText)
          })
        }
        ganttBlocks.push({
          viewport,
          theme: ganttTheme,
          selector: '.drawer .exec-graph-gantt',
          label: labelOf(ganttEl),
          rect: rectOf(ganttEl),
          viewportWidth: window.innerWidth,
          rowCount: ganttEl.querySelectorAll('[data-exec-gantt-row]').length,
          templateCount: templates.length,
          tooltipCount: legacyTooltips.length,
          nativeTitles,
          bars,
          labels
        })
      }

      const inspectorStates = []
      const dagEl = document.querySelector('#drawer [data-exec-graph]')
      if (dagEl && isVisible(dagEl)) {
        const drawerRect = rectOf(document.getElementById('drawer'))
        const dagRect = rectOf(dagEl)
        const hintEls = Array.from(
          document.querySelectorAll('#drawer [data-exec-inspector-hint="1"]')
        ).filter(isVisible)
        const hintEl = hintEls[0] ?? null
        const inspectorEls = Array.from(
          dagEl.querySelectorAll('[data-exec-inspector="1"]')
        ).filter(isVisible)
        const inspectorEl = inspectorEls[0] ?? null
        let inspector = null
        if (inspectorEl) {
          const occupiedRects = []
          for (const child of Array.from(dagEl.children)) {
            if (child === inspectorEl || !isVisible(child)) continue
            const childStyle = getComputedStyle(child)
            if (childStyle.position === 'absolute' || childStyle.position === 'fixed') continue
            occupiedRects.push({ label: labelOf(child), rect: rectOf(child) })
          }
          const bodyEl = inspectorEl.querySelector('.exec-inspector-body')
          inspector = {
            nodeId: inspectorEl.getAttribute('data-exec-inspector-node') || '',
            kind: inspectorEl.getAttribute('data-exec-inspector-kind') || '',
            rect: rectOf(inspectorEl),
            clientWidth: inspectorEl.clientWidth,
            scrollWidth: inspectorEl.scrollWidth,
            bodyOverflow: bodyEl ? bodyEl.scrollWidth > bodyEl.clientWidth + 2 : false,
            hasInlineHandler: Array.from(inspectorEl.attributes).some((attr) => /^on/i.test(attr.name)),
            lines: Array.from(inspectorEl.children)
              .filter(isVisible)
              .map((line) => ({ label: labelOf(line), rect: rectOf(line) })),
            occupiedRects
          }
        }
        inspectorStates.push({
          viewport,
          theme: ganttTheme,
          selector: '#drawer [data-exec-graph]',
          dagRect,
          drawerRect,
          viewportWidth: window.innerWidth,
          hintCount: hintEls.length,
          hintOpen: hintEl ? hintEl.getAttribute('data-inspector-open') ?? '' : '',
          hintText: (hintEl?.textContent ?? '').replace(/\s+/g, ' ').trim(),
          inspectorCount: inspectorEls.length,
          inspector
        })
      }

      return {
        clickableCursors,
        staticControls,
        dashedBorders,
        overflow,
        siblingGroups,
        drawerGrids,
        drawerEdgeElements,
        visibilityElements,
        execGraphNodes,
        pipeRows,
        chatChildDots,
        tasksAlignments,
        treeContinuity,
        workerTreeStatus,
        ganttBlocks,
        inspectorStates,
        participantSteps,
        insightsTimeBars,
        topBarLines
      }
    },
    {
      viewport: viewportLabel,
      clickableSelectors: selectors.clickable,
      staticSelectors: selectors.static ?? STATIC_CONTROL_SELECTORS,
      dashedSelectors: selectors.dashed,
      hostToolbarSelectors: selectors.hostToolbar ?? HOST_FILTER_TOOLBAR_SELECTORS,
      topbarSelectors: selectors.topbar ?? TOPBAR_GEOMETRY_SELECTORS,
      visibilitySelectors: selectors.visibility ?? BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS
    }
  )
  const focusModeGeometry = await collectFocusModeGeometryData(page, viewportLabel)
  return { ...data, focusModeGeometry }
}

export async function collectLayout(page) {
  return page.evaluate(() => ({
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight
  }))
}
