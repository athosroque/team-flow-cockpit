import {
  HOST_FILTER_TOOLBAR_SELECTORS,
  TOPBAR_GEOMETRY_SELECTORS,
  TOPBAR_SINGLE_LINE_CENTER_TOLERANCE_PX,
  TOPBAR_SINGLE_LINE_MAX_HEIGHT_PX,
  TOPBAR_SINGLE_LINE_MIN_VIEWPORT,
  TOPBAR_SINGLE_LINE_TOP_TOLERANCE_PX,
  findSiblingCollisions
} from './shared.mjs'

export function evaluateHostFilterGeometry(input = {}) {
  const overflow = (Array.isArray(input.overflow) ? input.overflow : []).filter((entry) =>
    HOST_FILTER_TOOLBAR_SELECTORS.includes(entry?.selector)
  )
  const siblingGroups = (Array.isArray(input.siblingGroups) ? input.siblingGroups : []).filter(
    (group) => group?.group === 'bots-toolbar' || group?.group === 'bots-host-filter'
  )
  const issues = []
  const checked = new Set()
  const overflowIssues = []
  for (const entry of overflow) {
    const viewport = String(entry?.viewport ?? '')
    checked.add(`${entry?.selector ?? ''}@${viewport}`)
    const clientWidth = Number(entry?.clientWidth ?? 0)
    const scrollWidth = Number(entry?.scrollWidth ?? 0)
    if (!Number.isFinite(clientWidth) || !Number.isFinite(scrollWidth) || scrollWidth > clientWidth + 2) {
      overflowIssues.push(entry)
      issues.push({
        rule: 'host-filter-no-overflow',
        message: `[${viewport}] overflow horizontal em ${entry?.selector ?? ''}: scrollWidth ${scrollWidth} > clientWidth ${clientWidth} + 2`
      })
    }
  }
  const collisions = findSiblingCollisions(siblingGroups)
  for (const collision of collisions) {
    issues.push({
      rule: 'host-filter-no-collision',
      message: `[${collision.viewport || 'viewport'}] colisão em ${collision.group}: ${collision.pair[0]} × ${collision.pair[1]} (${collision.overlapX}×${collision.overlapY}px)`
    })
  }
  const requiredViewports = (Array.isArray(input.viewports) ? input.viewports : [])
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0)
    .map((value) => `${Math.round(value)}px`)
  const missing = []
  for (const viewport of requiredViewports) {
    for (const selector of HOST_FILTER_TOOLBAR_SELECTORS) {
      if (!checked.has(`${selector}@${viewport}`)) missing.push(`${selector}@${viewport}`)
    }
  }
  if (missing.length > 0) {
    issues.push({
      rule: 'host-filter-geometry-coverage',
      message: `cobertura ausente na bots-toolbar: ${missing.join(', ')}`
    })
  }
  return {
    ok: issues.length === 0,
    issues,
    overflow,
    siblingGroups,
    viewports: [...new Set(overflow.map((entry) => String(entry?.viewport ?? '')).filter(Boolean))],
    results: [
      {
        id: 'host-filter-no-overflow',
        ok: overflowIssues.length === 0,
        detail: `${overflow.length} entrada(s) da bots-toolbar verificada(s)`
      },
      {
        id: 'host-filter-no-collision',
        ok: collisions.length === 0,
        detail: `${siblingGroups.length} grupo(s) da bots-toolbar verificado(s)`
      },
      {
        id: 'host-filter-geometry-coverage',
        ok: missing.length === 0,
        detail: requiredViewports.length > 0 ? requiredViewports.join(', ') : 'viewports coletados'
      }
    ]
  }
}

export function evaluateTopBarGeometry(input = {}) {
  const overflow = (Array.isArray(input.overflow) ? input.overflow : []).filter((entry) =>
    TOPBAR_GEOMETRY_SELECTORS.includes(entry?.selector)
  )
  const siblingGroups = (Array.isArray(input.siblingGroups) ? input.siblingGroups : []).filter(
    (group) => typeof group?.group === 'string' && group.group.startsWith('topbar:')
  )
  const issues = []
  const checked = new Set()
  const overflowIssues = []
  for (const entry of overflow) {
    const viewport = String(entry?.viewport ?? '')
    checked.add(`${entry?.selector ?? ''}@${viewport}`)
    const clientWidth = Number(entry?.clientWidth ?? 0)
    const scrollWidth = Number(entry?.scrollWidth ?? 0)
    if (!Number.isFinite(clientWidth) || !Number.isFinite(scrollWidth) || scrollWidth > clientWidth + 2) {
      overflowIssues.push(entry)
      issues.push({
        rule: 'topbar-no-overflow',
        message: `[${viewport}] overflow horizontal em ${entry?.selector ?? ''}: scrollWidth ${scrollWidth} > clientWidth ${clientWidth} + 2`
      })
    }
  }
  const collisions = findSiblingCollisions(siblingGroups)
  for (const collision of collisions) {
    issues.push({
      rule: 'topbar-no-collision',
      message: `[${collision.viewport || 'viewport'}] colisão em ${collision.group}: ${collision.pair[0]} × ${collision.pair[1]} (${collision.overlapX}×${collision.overlapY}px)`
    })
  }
  const requiredViewports = (Array.isArray(input.viewports) ? input.viewports : [])
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0)
    .map((value) => `${Math.round(value)}px`)
  const missing = []
  for (const viewport of requiredViewports) {
    for (const selector of TOPBAR_GEOMETRY_SELECTORS) {
      if (!checked.has(`${selector}@${viewport}`)) missing.push(`${selector}@${viewport}`)
    }
  }
  if (missing.length > 0) {
    issues.push({
      rule: 'topbar-geometry-coverage',
      message: `cobertura ausente na topbar: ${missing.join(', ')}`
    })
  }

  const topBarLines = (Array.isArray(input.topBarLines) ? input.topBarLines : []).filter(
    (entry) => entry && typeof entry === 'object'
  )
  const singleLineIssues = []
  const singleLineViewports = new Set()
  let singleLineChecked = 0
  const evaluateSingleLine = (entry) => {
    const viewport = String(entry?.viewport ?? '')
    const width = Number.parseFloat(viewport)
    if (!Number.isFinite(width) || width < TOPBAR_SINGLE_LINE_MIN_VIEWPORT) return
    singleLineChecked += 1
    singleLineViewports.add(viewport)
    const problems = []
    const elements = Array.isArray(entry?.elements) ? entry.elements : []
    if (elements.length < 4) problems.push(`elementos visíveis insuficientes (${elements.length})`)
    const root = entry?.rootRect ?? {}
    const rootLeft = Number(root.left ?? 0)
    const rootRight = Number(root.right ?? rootLeft + Number(root.width ?? 0))
    const rects = []
    for (const element of elements) {
      const rect = element?.rect ?? {}
      const left = Number(rect.left ?? 0)
      const top = Number(rect.top ?? 0)
      const right = Number(rect.right ?? left + Number(rect.width ?? 0))
      const bottom = Number(rect.bottom ?? top + Number(rect.height ?? 0))
      const label = String(element?.label ?? element?.selector ?? '?')
      if (
        ![left, top, right, bottom].every(Number.isFinite) ||
        right - left <= 0 ||
        bottom - top <= 0
      ) {
        problems.push(`geometria inválida em ${label}`)
        continue
      }
      if (left < rootLeft - 2 || right > rootRight + 2) {
        problems.push(
          `${label} fora da largura da topbar (${left.toFixed(1)}..${right.toFixed(1)} vs ${rootLeft.toFixed(1)}..${rootRight.toFixed(1)})`
        )
      }
      rects.push({ label, left, top, right, bottom, centerY: (top + bottom) / 2 })
    }
    if (rects.length > 0) {
      const minTop = Math.min(...rects.map((rect) => rect.top))
      const maxTop = Math.max(...rects.map((rect) => rect.top))
      const minBottom = Math.min(...rects.map((rect) => rect.bottom))
      const maxBottom = Math.max(...rects.map((rect) => rect.bottom))
      const minCenter = Math.min(...rects.map((rect) => rect.centerY))
      const maxCenter = Math.max(...rects.map((rect) => rect.centerY))
      const height = maxBottom - minTop
      if (
        maxTop - minTop > TOPBAR_SINGLE_LINE_TOP_TOLERANCE_PX ||
        maxBottom - minBottom > TOPBAR_SINGLE_LINE_TOP_TOLERANCE_PX ||
        maxCenter - minCenter > TOPBAR_SINGLE_LINE_CENTER_TOLERANCE_PX ||
        height > TOPBAR_SINGLE_LINE_MAX_HEIGHT_PX
      ) {
        problems.push(
          `topbar em mais de uma linha: altura=${height.toFixed(1)}px top=${minTop.toFixed(1)}..${maxTop.toFixed(1)} centroY=${minCenter.toFixed(1)}..${maxCenter.toFixed(1)}`
        )
      }
    }
    if (problems.length > 0) {
      singleLineIssues.push({ viewport, problems })
      issues.push({
        rule: 'topbar-single-line',
        message: `[${viewport}] topbar deve caber em 1 linha: ${problems.join('; ')}`
      })
    }
  }
  for (const entry of topBarLines) evaluateSingleLine(entry)
  for (const viewport of requiredViewports) {
    const width = Number.parseFloat(viewport)
    if (!Number.isFinite(width) || width < TOPBAR_SINGLE_LINE_MIN_VIEWPORT) continue
    if (!singleLineViewports.has(viewport)) {
      singleLineIssues.push({ viewport, problems: ['dados de geometria da topbar ausentes'] })
      issues.push({
        rule: 'topbar-single-line',
        message: `[${viewport}] dados de geometria da topbar em 1 linha ausentes`
      })
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    overflow,
    siblingGroups,
    collisions,
    topBarLines,
    viewports: [...new Set(overflow.map((entry) => String(entry?.viewport ?? '')).filter(Boolean))],
    results: [
      {
        id: 'topbar-no-overflow',
        ok: overflowIssues.length === 0,
        detail: `${overflow.length} entrada(s) da topbar verificada(s)`
      },
      {
        id: 'topbar-no-collision',
        ok: collisions.length === 0,
        detail: `${siblingGroups.length} grupo(s) da topbar verificado(s)`
      },
      {
        id: 'topbar-geometry-coverage',
        ok: missing.length === 0,
        detail: requiredViewports.length > 0 ? requiredViewports.join(', ') : 'viewports coletados'
      },
      {
        id: 'topbar-single-line',
        ok: singleLineIssues.length === 0,
        detail: `${singleLineChecked} entrada(s) de topbar em >=${TOPBAR_SINGLE_LINE_MIN_VIEWPORT}px verificada(s) em 1 linha`
      }
    ]
  }
}

export function evaluateBotCardVisibilityGeometry(input = {}) {
  const elements = Array.isArray(input.elements) ? input.elements : []
  const siblingGroups = (Array.isArray(input.siblingGroups) ? input.siblingGroups : []).filter(
    (group) => typeof group?.group === 'string' && group.group.startsWith('bot-card-visibility:')
  )
  const selectors = (Array.isArray(input.selectors) ? input.selectors : []).map(String).filter(Boolean)
  const viewports = (Array.isArray(input.viewports) ? input.viewports : [])
    .map((value) => String(value))
    .filter(Boolean)

  const issues = []
  const overflowIssues = []
  for (const entry of elements) {
    const rect = entry?.rect ?? {}
    const left = Number(rect.left ?? 0)
    const right = Number(rect.right ?? left + Number(rect.width ?? 0))
    const top = Number(rect.top ?? 0)
    const bottom = Number(rect.bottom ?? top + Number(rect.height ?? 0))
    const viewportWidth = Number(entry?.viewportWidth ?? 0)
    const cardRect = entry?.cardRect ?? null
    const cardLeft = cardRect ? Number(cardRect.left ?? 0) : null
    const cardRight = cardRect ? Number(cardRect.right ?? 0) : null
    const invalidRect =
      !Number.isFinite(left) ||
      !Number.isFinite(right) ||
      right - left <= 0 ||
      !Number.isFinite(top) ||
      !Number.isFinite(bottom) ||
      bottom - top <= 0
    const overflowViewport =
      Number.isFinite(viewportWidth) && viewportWidth > 0 && (left < -1 || right > viewportWidth + 1)
    const overflowCard =
      Boolean(cardRect) &&
      Number.isFinite(cardLeft) &&
      Number.isFinite(cardRight) &&
      (left < cardLeft - 1 || right > cardRight + 1)
    if (invalidRect || overflowViewport || overflowCard) {
      overflowIssues.push(entry)
      issues.push({
        rule: 'bot-card-visibility-no-overflow',
        message: `[${entry?.viewport ?? ''}] overflow geométrico em ${entry?.selector ?? ''} (${entry?.label ?? ''}): left=${left.toFixed(1)} right=${right.toFixed(1)} viewport=${viewportWidth}${cardRect ? ` card=${cardLeft?.toFixed(1)}..${cardRight?.toFixed(1)}` : ''}`
      })
    }
  }

  const collisions = findSiblingCollisions(siblingGroups)
  for (const collision of collisions) {
    issues.push({
      rule: 'bot-card-visibility-no-collision',
      message: `[${collision.viewport || 'viewport'}] colisão em ${collision.group}: ${collision.pair[0]} × ${collision.pair[1]} (${collision.overlapX}×${collision.overlapY}px)`
    })
  }

  const checked = new Set(elements.map((entry) => `${entry?.selector ?? ''}@${entry?.viewport ?? ''}`))
  const missing = []
  for (const viewport of viewports) {
    for (const selector of selectors) {
      if (!checked.has(`${selector}@${viewport}`)) missing.push(`${selector}@${viewport}`)
    }
  }
  if (missing.length > 0) {
    issues.push({
      rule: 'bot-card-visibility-geometry-coverage',
      message: `cobertura geométrica ausente dos novos elementos: ${missing.join(', ')}`
    })
  }

  return {
    ok: issues.length === 0,
    issues,
    elements,
    siblingGroups,
    collisions,
    viewports: [...new Set(elements.map((entry) => String(entry?.viewport ?? '')).filter(Boolean))],
    results: [
      {
        id: 'bot-card-visibility-no-overflow',
        ok: overflowIssues.length === 0,
        detail: `${elements.length} elemento(s) verificado(s)`
      },
      {
        id: 'bot-card-visibility-no-collision',
        ok: collisions.length === 0,
        detail: `${siblingGroups.length} grupo(s) de irmãos verificado(s)`
      },
      {
        id: 'bot-card-visibility-geometry-coverage',
        ok: missing.length === 0,
        detail:
          selectors.length > 0 && viewports.length > 0
            ? `${selectors.length} seletor(es) × ${viewports.length} viewport(s)`
            : 'cobertura não exigida'
      }
    ]
  }
}
