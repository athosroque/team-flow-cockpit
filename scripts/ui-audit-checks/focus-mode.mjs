import { findSiblingCollisions } from './shared.mjs'

export const FOCUS_MODE_CONTRAST_MIN = 4.5
export const FOCUS_MODE_PENDING_ROW_MAX_HEIGHT_PX = 44
export const FOCUS_MODE_GEOMETRY_VIEWPORTS = ['420px', '520px', '560px', '920px']
export const FOCUS_MODE_REQUIRED_GEOMETRY_SELECTORS = [
  '.bots-head-row',
  '.bots-title-row',
  '.bots-title-row .bots-counter',
  '.focus-switch',
  '.bot-focus-pending-row',
  '.bot-focus-pending-row .bot-compact-row',
  '.focus-rest-drawer',
  '.focus-rest-drawer-toggle'
]
export const FOCUS_MODE_CONTRAST_SELECTORS = [
  '.focus-switch',
  '.focus-switch-label',
  '.focus-rest-drawer-toggle',
  '.focus-rest-drawer-summary',
  '.focus-rest-drawer-action',
  '.bot-focus-pending-summary',
  '.bot-focus-pending-time',
  '.bot-focus-pending-row .bot-home-name',
  '.bot-focus-pending-row .pa-items-tag'
]

export function parseCssColor(input) {
  const value = String(input ?? '').trim().toLowerCase()
  if (!value) return null
  if (value === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  let match = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/.exec(value)
  if (match) {
    return {
      r: Number(match[1]),
      g: Number(match[2]),
      b: Number(match[3]),
      a: match[4] === undefined ? 1 : Number(match[4])
    }
  }
  match = /^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)$/.exec(value)
  if (match) {
    return {
      r: Number(match[1]) * 255,
      g: Number(match[2]) * 255,
      b: Number(match[3]) * 255,
      a: match[4] === undefined ? 1 : Number(match[4])
    }
  }
  match = /^#([0-9a-f]{6})$/.exec(value)
  if (match) {
    const hex = match[1]
    return {
      r: Number.parseInt(hex.slice(0, 2), 16),
      g: Number.parseInt(hex.slice(2, 4), 16),
      b: Number.parseInt(hex.slice(4, 6), 16),
      a: 1
    }
  }
  return null
}

export function relativeLuminance(color) {
  if (!color) return 0
  const channel = (raw) => {
    const value = Math.max(0, Math.min(255, Number(raw) || 0)) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b)
}

export function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground)
  const b = relativeLuminance(background)
  const lighter = Math.max(a, b)
  const darker = Math.min(a, b)
  return (lighter + 0.05) / (darker + 0.05)
}

function formatRatio(value) {
  return Number.isFinite(value) ? value.toFixed(2) : '?'
}

export function evaluateFocusModeGeometry(input = {}) {
  const entries = (Array.isArray(input.entries) ? input.entries : []).filter(
    (entry) => entry && typeof entry === 'object'
  )
  const expectedTheme = typeof input.theme === 'string' ? input.theme : ''
  const requireFullCoverage = input.requireFullCoverage === true
  const issues = []
  const seenIssues = new Set()
  const pushIssue = (issue) => {
    const key = `${issue.rule}||${issue.message}`
    if (seenIssues.has(key)) return
    seenIssues.add(key)
    issues.push(issue)
  }

  let containersChecked = 0
  let elementsChecked = 0
  let collisionsChecked = 0
  let contrastChecked = 0
  let contrastFailures = 0
  let darkSwitchChecked = 0
  let darkSwitchFailures = 0
  let themeFailures = 0
  let pendingRowsChecked = 0
  let pendingRowsFailures = 0
  let coverageMissing = []

  for (const entry of entries) {
    const viewport = String(entry.viewport ?? '')
    const viewportWidth = Number(entry.viewportWidth ?? 0)
    const entryTheme = String(entry.theme ?? '')

    if (expectedTheme && entryTheme && entryTheme !== expectedTheme) {
      themeFailures += 1
      pushIssue({
        rule: 'focus-mode-theme',
        message: `[${viewport}] tema coletado "${entryTheme}" diverge do esperado "${expectedTheme}"`
      })
    }

    for (const container of Array.isArray(entry.containers) ? entry.containers : []) {
      containersChecked += 1
      const clientWidth = Number(container?.clientWidth ?? 0)
      const scrollWidth = Number(container?.scrollWidth ?? 0)
      if (
        !Number.isFinite(clientWidth) ||
        !Number.isFinite(scrollWidth) ||
        scrollWidth > clientWidth + 2
      ) {
        pushIssue({
          rule: 'focus-mode-no-overflow',
          message: `[${viewport}] overflow horizontal em ${container?.selector ?? ''}: scrollWidth ${scrollWidth} > clientWidth ${clientWidth} + 2`
        })
      }
      const rect = container?.rect ?? {}
      const left = Number(rect.left ?? 0)
      const right = Number(rect.right ?? left + Number(rect.width ?? 0))
      if (Number.isFinite(viewportWidth) && viewportWidth > 0 && (left < -1 || right > viewportWidth + 1)) {
        pushIssue({
          rule: 'focus-mode-element-in-bounds',
          message: `[${viewport}] ${container?.selector ?? ''} fora da viewport: left=${left.toFixed(1)} right=${right.toFixed(1)} viewport=${viewportWidth}`
        })
      }
    }

    for (const element of Array.isArray(entry.elements) ? entry.elements : []) {
      elementsChecked += 1
      const rect = element?.rect ?? {}
      const left = Number(rect.left ?? 0)
      const right = Number(rect.right ?? left + Number(rect.width ?? 0))
      const top = Number(rect.top ?? 0)
      const bottom = Number(rect.bottom ?? top + Number(rect.height ?? 0))
      const invalid =
        !Number.isFinite(left) ||
        !Number.isFinite(right) ||
        right - left <= 0 ||
        !Number.isFinite(top) ||
        !Number.isFinite(bottom) ||
        bottom - top <= 0
      if (invalid) {
        pushIssue({
          rule: 'focus-mode-element-in-bounds',
          message: `[${viewport}] geometria inválida em ${element?.selector ?? ''} (${element?.label ?? ''})`
        })
        continue
      }
      if (element?.selector === '.bot-focus-pending-row') {
        pendingRowsChecked += 1
        const height = bottom - top
        if (height > FOCUS_MODE_PENDING_ROW_MAX_HEIGHT_PX) {
          pendingRowsFailures += 1
          pushIssue({
            rule: 'focus-mode-pending-single-line',
            message: `[${viewport}] linha compacta ${element?.label ?? ''} com altura ${height.toFixed(1)}px > ${FOCUS_MODE_PENDING_ROW_MAX_HEIGHT_PX}px (deveria ter 1 linha)`
          })
        }
      }
      const vw = Number(element?.viewportWidth ?? viewportWidth)
      if (Number.isFinite(vw) && vw > 0 && (left < -1 || right > vw + 1)) {
        pushIssue({
          rule: 'focus-mode-element-in-bounds',
          message: `[${viewport}] ${element?.selector ?? ''} fora da viewport: left=${left.toFixed(1)} right=${right.toFixed(1)} viewport=${vw}`
        })
      }
      const bounds = element?.boundsRect
      if (bounds && typeof bounds === 'object') {
        const boundsLeft = Number(bounds.left ?? 0)
        const boundsRight = Number(bounds.right ?? boundsLeft + Number(bounds.width ?? 0))
        if (left < boundsLeft - 1 || right > boundsRight + 1) {
          pushIssue({
            rule: 'focus-mode-element-in-bounds',
            message: `[${viewport}] ${element?.selector ?? ''} fora do contêiner: left=${left.toFixed(1)} right=${right.toFixed(1)} contêiner=${boundsLeft.toFixed(1)}..${boundsRight.toFixed(1)}`
          })
        }
      }
    }

    const flatGroups = (Array.isArray(entry.groups) ? entry.groups : [])
      .filter((group) => typeof group?.group === 'string' && group.group.startsWith('focus-mode:'))
      .map((group) => ({ ...group, viewport }))
    collisionsChecked += flatGroups.length
    for (const collision of findSiblingCollisions(flatGroups)) {
      pushIssue({
        rule: 'focus-mode-no-collision',
        message: `[${collision.viewport || viewport}] colisão em ${collision.group}: ${collision.pair[0]} × ${collision.pair[1]} (${collision.overlapX}×${collision.overlapY}px)`
      })
    }

    const switchStyle = entry.switchStyle
    if (switchStyle && typeof switchStyle === 'object' && entryTheme === 'dark') {
      darkSwitchChecked += 1
      const background = parseCssColor(switchStyle.backgroundColor)
      const solidWhite =
        background &&
        background.a >= 0.95 &&
        relativeLuminance(background) > 0.8
      if (solidWhite) {
        darkSwitchFailures += 1
        pushIssue({
          rule: 'focus-switch-no-solid-white-dark',
          message: `[${viewport}] switch do Modo Foco com pill branco sólido no tema dark: background=${switchStyle.backgroundColor}`
        })
      }
    }

    for (const sample of Array.isArray(entry.contrastSamples) ? entry.contrastSamples : []) {
      const foreground = parseCssColor(sample?.color)
      const background = parseCssColor(sample?.backgroundColor)
      if (!foreground || !background) continue
      contrastChecked += 1
      const ratio = contrastRatio(foreground, background)
      if (ratio < FOCUS_MODE_CONTRAST_MIN) {
        contrastFailures += 1
        pushIssue({
          rule: 'focus-mode-contrast',
          message: `[${viewport}] contraste ${formatRatio(ratio)} < ${FOCUS_MODE_CONTRAST_MIN} em ${sample?.selector ?? ''}: cor ${sample?.color ?? '?'} sobre ${sample?.backgroundColor ?? '?'}`
        })
      }
    }
  }

  if (requireFullCoverage && entries.length > 0) {
    const requiredViewports = (Array.isArray(input.viewports) ? input.viewports : [])
      .map((value) => String(value))
      .filter(Boolean)
    const checked = new Set()
    for (const entry of entries) {
      const viewport = String(entry.viewport ?? '')
      for (const container of Array.isArray(entry.containers) ? entry.containers : []) {
        if (container?.selector) checked.add(`${container.selector}@${viewport}`)
      }
      for (const element of Array.isArray(entry.elements) ? entry.elements : []) {
        if (element?.selector) checked.add(`${element.selector}@${viewport}`)
      }
    }
    for (const viewport of requiredViewports) {
      for (const selector of FOCUS_MODE_REQUIRED_GEOMETRY_SELECTORS) {
        if (!checked.has(`${selector}@${viewport}`)) coverageMissing.push(`${selector}@${viewport}`)
      }
    }
    if (coverageMissing.length > 0) {
      pushIssue({
        rule: 'focus-mode-geometry-coverage',
        message: `cobertura geométrica do Modo Foco ausente: ${coverageMissing.join(', ')}`
      })
    }
  }

  const notApplicable = entries.length === 0
  const results = [
    {
      id: 'focus-mode-no-overflow',
      ok: !issues.some((issue) => issue.rule === 'focus-mode-no-overflow'),
      detail: `${containersChecked} contêiner(es) do Modo Foco verificado(s)`
    },
    {
      id: 'focus-mode-no-collision',
      ok: !issues.some((issue) => issue.rule === 'focus-mode-no-collision'),
      detail: `${collisionsChecked} grupo(s) de irmãos do Modo Foco verificado(s)`
    },
    {
      id: 'focus-mode-element-in-bounds',
      ok: !issues.some((issue) => issue.rule === 'focus-mode-element-in-bounds'),
      detail: `${elementsChecked} elemento(s) do Modo Foco dentro dos limites`
    },
    {
      id: 'focus-mode-pending-single-line',
      ok: pendingRowsFailures === 0,
      detail:
        pendingRowsChecked > 0
          ? `${pendingRowsChecked} linha(s) compacta(s) com altura <= ${FOCUS_MODE_PENDING_ROW_MAX_HEIGHT_PX}px`
          : 'não aplicável (sem linha compacta)'
    },
    {
      id: 'focus-mode-theme',
      ok: themeFailures === 0,
      detail: expectedTheme ? `tema esperado ${expectedTheme}` : 'tema não exigido'
    },
    {
      id: 'focus-mode-geometry-coverage',
      ok: coverageMissing.length === 0,
      detail: requireFullCoverage
        ? `${FOCUS_MODE_REQUIRED_GEOMETRY_SELECTORS.length} seletor(es) × ${(input.viewports ?? []).length} viewport(s)`
        : 'cobertura completa não exigida'
    },
    {
      id: 'focus-switch-no-solid-white-dark',
      ok: darkSwitchFailures === 0,
      detail: darkSwitchChecked > 0 ? `${darkSwitchChecked} switch(es) dark verificado(s)` : 'não aplicável (sem entrada dark)'
    },
    {
      id: 'focus-mode-contrast',
      ok: contrastFailures === 0,
      detail: notApplicable
        ? 'não aplicável'
        : `${contrastChecked} amostra(s) de contraste verificada(s) (mín ${FOCUS_MODE_CONTRAST_MIN})`
    }
  ]
  return {
    ok: notApplicable ? true : issues.length === 0,
    applicable: !notApplicable,
    issues,
    results,
    containersChecked,
    elementsChecked,
    collisionsChecked,
    contrastChecked,
    contrastFailures,
    coverageMissing
  }
}
