import { CLEAN_TREE_GEOMETRY_SELECTORS, findSiblingCollisions, hasClassToken } from './shared.mjs'
import {
  evaluateDrawerEdgeGeometryBlock,
  evaluateDrawerGridGeometryBlock,
  evaluateGanttGeometryBlock,
  evaluateInsightsTimeGeometryBlock,
  evaluateParticipantGeometryBlock
} from './geometry-details.mjs'

export function evaluateCssGeometry(input = {}) {
  const clickableCursors = Array.isArray(input.clickableCursors) ? input.clickableCursors : []
  const staticControls = Array.isArray(input.staticControls) ? input.staticControls : []
  const dashedBorders = Array.isArray(input.dashedBorders) ? input.dashedBorders : []
  const overflow = Array.isArray(input.overflow) ? input.overflow : []
  const siblingGroups = Array.isArray(input.siblingGroups) ? input.siblingGroups : []
  const execGraphNodes = Array.isArray(input.execGraphNodes) ? input.execGraphNodes : []
  const issues = []
  const results = []

  const staticIssues = []
  for (const entry of staticControls) {
    const cursor = String(entry?.cursor ?? '')
    const tagName = String(entry?.tagName ?? '').toLowerCase()
    const interactive = entry?.interactive === true || cursor === 'pointer' || tagName === 'button'
    if (interactive) {
      staticIssues.push(entry)
      issues.push({
        rule: 'static-not-clickable',
        message: `${entry?.viewport ? `[${entry.viewport}] ` : ''}${entry?.selector ?? ''} (${entry?.label ?? ''}) deveria ser estático, mas tem cursor "${cursor}"${tagName ? ` e tag <${tagName}>` : ''}${entry?.interactive === true ? ' e atributo/handler clicável' : ''}`,
        selector: entry?.selector ?? '',
        cursor
      })
    }
  }
  results.push({
    id: 'static-not-clickable',
    ok: staticIssues.length === 0,
    detail: `${staticControls.length} controle(s) estático(s) verificado(s)`
  })

  const cursorIssues = []
  for (const entry of clickableCursors) {
    const cursor = String(entry?.cursor ?? '')
    if (cursor !== 'pointer') {
      cursorIssues.push(entry)
      issues.push({
        rule: 'clickable-cursor',
        message: `${entry?.viewport ? `[${entry.viewport}] ` : ''}cursor "${cursor}" em ${entry?.selector ?? ''} (${entry?.label ?? ''}); exigido pointer`,
        selector: entry?.selector ?? '',
        cursor
      })
    }
  }
  results.push({
    id: 'clickable-cursor',
    ok: cursorIssues.length === 0,
    detail: `${clickableCursors.length} elemento(s) clicável(is) verificado(s)`
  })

  const dashedIssues = []
  for (const entry of dashedBorders) {
    const sides = entry?.sides ?? {}
    const dashedSides = ['top', 'right', 'bottom', 'left'].filter((side) => sides[side] === 'dashed')
    if (dashedSides.length > 0) {
      dashedIssues.push({ entry, dashedSides })
      issues.push({
        rule: 'no-dashed-borders',
        message: `${entry?.viewport ? `[${entry.viewport}] ` : ''}border-style dashed em ${dashedSides.join('/')} de ${entry?.selector ?? ''} (${entry?.label ?? ''})`,
        selector: entry?.selector ?? '',
        sides: dashedSides
      })
    }
  }
  results.push({
    id: 'no-dashed-borders',
    ok: dashedIssues.length === 0,
    detail: `${dashedBorders.length} elemento(s) de card/chat verificado(s)`
  })

  const overflowIssues = []
  for (const entry of overflow) {
    const clientWidth = Number(entry?.clientWidth ?? 0)
    const scrollWidth = Number(entry?.scrollWidth ?? 0)
    if (!Number.isFinite(clientWidth) || !Number.isFinite(scrollWidth) || scrollWidth > clientWidth + 2) {
      overflowIssues.push(entry)
      const target = entry?.selector ? ` em ${entry.selector}` : ''
      issues.push({
        rule: 'no-horizontal-overflow',
        message: `[${entry?.viewport ?? ''}] overflow horizontal${target}: scrollWidth ${scrollWidth} > clientWidth ${clientWidth} + 2`
      })
    }
  }
  results.push({
    id: 'no-horizontal-overflow',
    ok: overflowIssues.length === 0,
    detail: `${overflow.length} viewport(s) verificado(s)`
  })

  const collisions = findSiblingCollisions(siblingGroups)
  for (const collision of collisions) {
    issues.push({
      rule: 'no-sibling-collision',
      message: `[${collision.viewport || 'viewport'}] colisão em ${collision.group}: ${collision.pair[0]} × ${collision.pair[1]} (${collision.overlapX}×${collision.overlapY}px)`
    })
  }
  results.push({
    id: 'no-sibling-collision',
    ok: collisions.length === 0,
    detail: `${siblingGroups.length} grupo(s) de irmãos verificado(s)`
  })

  if (Array.isArray(input.pipeRows)) {
    const pipeRows = input.pipeRows
    const pipeRowIssues = []
    for (const entry of pipeRows) {
      const badge = entry?.badge ?? {}
      const item = entry?.item ?? {}
      const badgeRight = Number(badge.right)
      const itemLeft = Number(item.left)
      const badgeTop = Number(badge.top)
      const badgeBottom = Number(badge.bottom)
      const itemTop = Number(item.top)
      const itemBottom = Number(item.bottom)
      const overlapX = badgeRight - itemLeft
      const overlapY = Math.min(badgeBottom, itemBottom) - Math.max(badgeTop, itemTop)
      const invalidRect =
        !Number.isFinite(badgeRight) ||
        !Number.isFinite(itemLeft) ||
        !Number.isFinite(overlapY)
      if (invalidRect || (overlapX > 0.5 && overlapY > 0.5)) {
        pipeRowIssues.push(entry)
        issues.push({
          rule: 'pipe-row-status-item-overlap',
          message: `[${entry?.viewport ?? ''}] colisão STATUS × ITEM em .pipe-row${entry?.rowKey ? ` (${entry.rowKey})` : ''}: right=${Number.isFinite(badgeRight) ? badgeRight.toFixed(1) : '?'} > item.left=${Number.isFinite(itemLeft) ? itemLeft.toFixed(1) : '?'} (${Number.isFinite(overlapX) ? overlapX.toFixed(1) : '?'}px)`
        })
      }
    }
    results.push({
      id: 'pipe-row-status-item-no-overlap',
      ok: pipeRowIssues.length === 0,
      detail: `${pipeRows.length} linha(s) .pipe-row verificada(s)`
    })
  }

  const graphNodeIssues = []
  for (const entry of execGraphNodes) {
    const rect = entry?.rect ?? {}
    const left = Number(rect.left ?? 0)
    const right = Number(rect.right ?? left + Number(rect.width ?? 0))
    const top = Number(rect.top ?? 0)
    const bottom = Number(rect.bottom ?? top + Number(rect.height ?? 0))
    const invalidRect =
      !Number.isFinite(left) ||
      !Number.isFinite(right) ||
      right - left <= 0 ||
      !Number.isFinite(top) ||
      !Number.isFinite(bottom) ||
      bottom - top <= 0
    const container = entry?.containerRect ?? null
    const containerLeft = container ? Number(container.left ?? 0) : null
    const containerRight = container ? Number(container.right ?? 0) : null
    const containerTop = container ? Number(container.top ?? 0) : null
    const containerBottom = container ? Number(container.bottom ?? 0) : null
    const outsideContainer =
      Boolean(container) &&
      Number.isFinite(containerLeft) &&
      Number.isFinite(containerRight) &&
      Number.isFinite(containerTop) &&
      Number.isFinite(containerBottom) &&
      (left < containerLeft - 1 ||
        right > containerRight + 1 ||
        top < containerTop - 1 ||
        bottom > containerBottom + 1)
    const viewportWidth = Number(entry?.viewportWidth ?? 0)
    const outsideViewport =
      Number.isFinite(viewportWidth) && viewportWidth > 0 && (left < -1 || right > viewportWidth + 1)
    if (invalidRect || outsideContainer || outsideViewport) {
      graphNodeIssues.push(entry)
      issues.push({
        rule: 'exec-graph-node-in-bounds',
        message: `[${entry?.viewport ?? ''}] nó do grafo fora dos limites em ${entry?.nodeId ?? entry?.selector ?? ''} (${entry?.label ?? ''}): left=${left.toFixed(1)} right=${right.toFixed(1)} top=${top.toFixed(1)} bottom=${bottom.toFixed(1)}${container ? ` container=${containerLeft?.toFixed(1)}..${containerRight?.toFixed(1)}/${containerTop?.toFixed(1)}..${containerBottom?.toFixed(1)}` : ''} viewport=${viewportWidth}`
      })
    }
  }
  if (Array.isArray(input.execGraphNodes)) {
    results.push({
      id: 'exec-graph-node-in-bounds',
      ok: graphNodeIssues.length === 0,
      detail: `${execGraphNodes.length} nó(s) do grafo verificado(s)`
    })
  }

  const treeElements = Array.isArray(input.visibilityElements) ? input.visibilityElements : []
  const treeByViewport = new Map()
  let treeChecked = 0
  for (const entry of treeElements) {
    const selector = String(entry?.selector ?? '')
    if (!CLEAN_TREE_GEOMETRY_SELECTORS.includes(selector)) continue
    const viewport = String(entry?.viewport ?? '')
    const list = treeByViewport.get(viewport) ?? []
    list.push(entry)
    treeByViewport.set(viewport, list)
  }
  const treeIssues = []
  const treeBox = (entry) => {
    const rect = entry?.rect ?? {}
    const left = Number(rect.left ?? 0)
    const top = Number(rect.top ?? 0)
    const right = Number(rect.right ?? left + Number(rect.width ?? 0))
    const bottom = Number(rect.bottom ?? top + Number(rect.height ?? 0))
    return { left, top, right, bottom }
  }
  const treeOverlaps = (a, b) => {
    const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
    return overlapX > 0.5 && overlapY > 0.5
  }
  const treeContains = (outer, inner) =>
    inner.left >= outer.left - 1 &&
    inner.right <= outer.right + 1 &&
    inner.top >= outer.top - 1 &&
    inner.bottom <= outer.bottom + 1
  const treeIdOf = (entry) => {
    const match = /\[(?:chat-child:|chat-dot:)?([^\]]+)\]/.exec(String(entry?.label ?? ''))
    return match ? match[1].trim() : ''
  }
  for (const [viewport, entries] of treeByViewport) {
    const wrappers = new Map()
    const dots = new Map()
    const cards = new Map()
    const avatars = []
    for (const entry of entries) {
      const selector = String(entry?.selector ?? '')
      const id = treeIdOf(entry)
      if (selector === '.bot-chat-child' && id) wrappers.set(id, treeBox(entry))
      else if (selector === '.bot-chat-dot' && id) dots.set(id, treeBox(entry))
      else if (selector === '.bot-chat-child .thread.is-worker-linked' && id) cards.set(id, treeBox(entry))
      else if (selector === '.bot-chat-node .chat-origin-avatar') avatars.push(treeBox(entry))
    }
    for (const [id, dot] of dots) {
      treeChecked += 1
      const wrapper = wrappers.get(id)
      if (wrapper && !treeContains(wrapper, dot)) {
        treeIssues.push({ id, viewport })
        issues.push({
          rule: 'clean-tree-dot-in-child',
          message: `[${viewport}] dot ${id} fora do wrapper .bot-chat-child`
        })
      }
      const card = cards.get(id)
      if (card && treeOverlaps(dot, card)) {
        treeIssues.push({ id, viewport })
        issues.push({
          rule: 'clean-tree-dot-overlap',
          message: `[${viewport}] dot ${id} colide/sobrepõe o subcard do worker`
        })
      }
    }
    for (const avatar of avatars) {
      treeChecked += 1
      for (const [id, dot] of dots) {
        if (treeOverlaps(avatar, dot)) {
          treeIssues.push({ id, viewport })
          issues.push({
            rule: 'clean-tree-avatar-overlap',
            message: `[${viewport}] avatar da barra-pai colide/sobrepõe o dot ${id}`
          })
        }
      }
      for (const [id, card] of cards) {
        if (treeOverlaps(avatar, card)) {
          treeIssues.push({ id, viewport })
          issues.push({
            rule: 'clean-tree-avatar-overlap',
            message: `[${viewport}] avatar da barra-pai colide/sobrepõe o subcard ${id}`
          })
        }
      }
    }
  }
  results.push({
    id: 'clean-tree-no-overlap',
    ok: treeIssues.length === 0,
    detail: `${treeChecked} elemento(s) da árvore verificados`
  })

  const chatChildDots = Array.isArray(input.chatChildDots) ? input.chatChildDots : []
  const chatDotIssues = []
  for (const entry of chatChildDots) {
    const viewport = String(entry?.viewport ?? '')
    const childKey = String(entry?.childKey ?? '')
    const problems = []
    if (Number(entry?.dotCount ?? 0) !== 1) {
      problems.push(`dots visíveis=${Number(entry?.dotCount ?? 0)} (esperado 1)`)
    }
    if (entry?.workerLinked !== true) problems.push('thread sem is-worker-linked')
    const pseudoDisplay = String(entry?.pseudoBeforeDisplay ?? '')
    if (pseudoDisplay !== 'none') {
      problems.push(`thread::before display=${pseudoDisplay || '?'} (esperado none)`)
    }
    if (problems.length > 0) {
      chatDotIssues.push({ childKey, viewport, problems })
      issues.push({
        rule: 'clean-tree-single-dot',
        message: `[${viewport}] ${childKey || 'filho'} da árvore limpa: ${problems.join('; ')}`
      })
    }
  }
  results.push({
    id: 'clean-tree-single-dot',
    ok: chatDotIssues.length === 0,
    detail: `${chatChildDots.length} filho(s) da árvore verificados`
  })

  const tasksAlignments = Array.isArray(input.tasksAlignments) ? input.tasksAlignments : []
  const tasksAlignmentIssues = []
  for (const entry of tasksAlignments) {
    const viewport = String(entry?.viewport ?? '')
    const scope = String(entry?.scope ?? 'parent-bar')
    const slot = entry?.slot ?? {}
    const bar = entry?.bar ?? {}
    const slotLeft = Number(slot.left)
    const barLeft = Number(bar.left)
    const slotRight = Number(slot.right)
    const barRight = Number(bar.right)
    const slotTop = Number(slot.top)
    const barTop = Number(bar.top)
    const slotBottom = Number(slot.bottom)
    const barBottom = Number(bar.bottom)
    const delta = Math.abs(slotLeft - barLeft)
    const problems = []
    if (!Number.isFinite(slotLeft) || !Number.isFinite(barLeft) || delta > 2) {
      problems.push(
        `left=${Number.isFinite(slotLeft) ? slotLeft.toFixed(1) : '?'} bar=${Number.isFinite(barLeft) ? barLeft.toFixed(1) : '?'} delta=${Number.isFinite(delta) ? delta.toFixed(1) : '?'}px (máx 2px)`
      )
    }
    if (
      !Number.isFinite(slotRight) ||
      !Number.isFinite(barRight) ||
      !Number.isFinite(slotTop) ||
      !Number.isFinite(barTop) ||
      !Number.isFinite(slotBottom) ||
      !Number.isFinite(barBottom) ||
      slotRight > barRight + 1 ||
      slotTop < barTop - 1 ||
      slotBottom > barBottom + 1
    ) {
      problems.push('Tarefas fora da 2ª linha interna da barra-pai')
    }
    const childrenTop = entry?.childrenTop
    if (
      typeof childrenTop === 'number' &&
      Number.isFinite(childrenTop) &&
      Number.isFinite(slotBottom) &&
      slotBottom > childrenTop + 1
    ) {
      problems.push(`Tarefas abaixo/invadindo workers (bottom=${slotBottom.toFixed(1)} children.top=${childrenTop.toFixed(1)})`)
    }
    if (problems.length > 0) {
      tasksAlignmentIssues.push(entry)
      issues.push({
        rule: 'parent-tasks-in-bar',
        message: `[${viewport}] Tarefas do chat-pai (${scope}) fora da 2ª linha da barra-pai em ${entry?.parentKey || '?'}: ${problems.join('; ')}`
      })
    }
  }
  results.push({
    id: 'parent-tasks-in-bar',
    ok: tasksAlignmentIssues.length === 0,
    detail: `${tasksAlignments.length} bloco(s) Tarefas do chat-pai verificado(s)`
  })

  const treeContinuity = Array.isArray(input.treeContinuity) ? input.treeContinuity : []
  const continuityIssues = []
  for (const entry of treeContinuity) {
    const viewport = String(entry?.viewport ?? '')
    const nodeKey = String(entry?.chatNode ?? '')
    const barRect = entry?.parentBarRect ?? {}
    const childrenRect = entry?.childrenRect ?? {}
    const barTop = Number(barRect.top)
    const barBottom = Number(barRect.bottom)
    const childrenTop = Number(childrenRect.top)
    const childrenBottom = Number(childrenRect.bottom)
    const invalidRect =
      !Number.isFinite(barTop) ||
      !Number.isFinite(barBottom) ||
      !Number.isFinite(childrenTop) ||
      !Number.isFinite(childrenBottom) ||
      barBottom - barTop <= 0 ||
      childrenBottom - childrenTop <= 0
    if (invalidRect || childrenTop < barBottom - 1) {
      continuityIssues.push(entry)
      issues.push({
        rule: 'tree-continuity-order',
        message: `[${viewport}] ${nodeKey || 'chat-node'}: .bot-chat-children top=${Number.isFinite(childrenTop) ? childrenTop.toFixed(1) : '?'} deveria ficar abaixo da barra-pai bottom=${Number.isFinite(barBottom) ? barBottom.toFixed(1) : '?'} (folga máx -1px)`
      })
    }
    const wireGap = Number.isFinite(childrenTop) && Number.isFinite(barBottom) ? childrenTop - barBottom : NaN
    if (Number.isFinite(wireGap) && wireGap > 12) {
      continuityIssues.push(entry)
      issues.push({
        rule: 'tree-continuity-order',
        message: `[${viewport}] ${nodeKey || 'chat-node'}: fio vertical contínuo quebrado entre barra-pai bottom=${barBottom.toFixed(1)} e .bot-chat-children top=${childrenTop.toFixed(1)} (gap ${wireGap.toFixed(1)}px > 12px)`
      })
    }
  }
  results.push({
    id: 'tree-continuity-order',
    ok: continuityIssues.length === 0,
    detail: `${treeContinuity.length} chat-node(s) da árvore verificado(s)`
  })

  const workerTreeStatus = Array.isArray(input.workerTreeStatus) ? input.workerTreeStatus : []
  const workerDoneIssues = []
  for (const entry of workerTreeStatus) {
    const viewport = String(entry?.viewport ?? '')
    const threadClass = String(entry?.threadClass ?? '')
    const row1Text = String(entry?.row1Text ?? '')
    const row2Wait = entry?.row2Wait === true
    const hasDoneClass = hasClassToken(threadClass, 'st-done')
    const hasDoneWord = /\b(?:Conclu[ií]do|Done)\b/i.test(row1Text)
    const nonSuccessTone =
      hasClassToken(threadClass, 'st-error') ||
      hasClassToken(threadClass, 'st-wait') ||
      hasClassToken(threadClass, 'st-idle')
    const expectsDone = hasDoneClass || hasDoneWord || (row2Wait && !nonSuccessTone)
    if (!expectsDone) continue
    const problems = []
    if (hasClassToken(threadClass, 'st-worker-active') || hasClassToken(threadClass, 'is-worker-active')) {
      problems.push('classe ativa (st-worker-active/is-worker-active)')
    }
    if (/(?:⏳|\bAguardando\b|\bWaiting\b)/i.test(row1Text)) {
      problems.push('status de item (Aguardando/Waiting) na L1')
    }
    if (!hasDoneClass && !hasDoneWord) problems.push('L1 sem Concluído/Done')
    if (problems.length > 0) {
      workerDoneIssues.push(entry)
      issues.push({
        rule: 'worker-done-status-hygiene',
        message: `[${viewport}] worker concluído pós-worker_done em ${entry?.childKey || entry?.threadKey || '?'}: ${problems.join('; ')}`
      })
    }
  }
  results.push({
    id: 'worker-done-status-hygiene',
    ok: workerDoneIssues.length === 0,
    detail: `${workerTreeStatus.length} worker(s) filho(s) da árvore verificado(s)`
  })

  evaluateGanttGeometryBlock(input, issues, results)
  evaluateDrawerGridGeometryBlock(input, issues, results)
  evaluateDrawerEdgeGeometryBlock(input, issues, results)
  evaluateParticipantGeometryBlock(input, issues, results)
  evaluateInsightsTimeGeometryBlock(input, issues, results)

  return { ok: issues.length === 0, issues, results, collisions }
}
