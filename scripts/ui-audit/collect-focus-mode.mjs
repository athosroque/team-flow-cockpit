export async function collectFocusModeGeometryData(page, viewportLabel) {
  return page.evaluate((viewport) => {
    const isVisible = (el) => {
      if (!el) return false
      const style = getComputedStyle(el)
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
        return false
      }
      if (el.getClientRects().length === 0) return false
      const rect = el.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
    }
    const rectOf = (el) => {
      const r = el.getBoundingClientRect()
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
    }
    const labelOf = (el) => {
      const tag = el.tagName ? el.tagName.toLowerCase() : '?'
      const className =
        typeof el.className === 'string' && el.className.trim()
          ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}`
          : ''
      const data =
        el.getAttribute('data-bot-card') ||
        el.getAttribute('data-dom-key') ||
        el.getAttribute('data-toggle-focus-mode') ||
        el.getAttribute('data-toggle-focus-pending') ||
        el.getAttribute('data-toggle-focus-rest-drawer') ||
        ''
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 36)
      return `${tag}${className}${data ? ` [${data}]` : ''}${text ? ` "${text}"` : ''}`
    }
    const parseColor = (input) => {
      const value = String(input ?? '').trim().toLowerCase()
      if (!value || value === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
      let match = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/.exec(
        value
      )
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
      return null
    }
    const composite = (foreground, background) => {
      const alpha = foreground.a + background.a * (1 - foreground.a)
      if (alpha <= 0.0001) return { r: 0, g: 0, b: 0, a: 0 }
      const mix = (fg, bg) => (fg * foreground.a + bg * background.a * (1 - foreground.a)) / alpha
      return {
        r: mix(foreground.r, background.r),
        g: mix(foreground.g, background.g),
        b: mix(foreground.b, background.b),
        a: alpha
      }
    }
    const effectiveBackground = (el) => {
      const layers = []
      let node = el
      while (node && node.nodeType === 1) {
        const color = parseColor(getComputedStyle(node).backgroundColor)
        if (color && color.a > 0.001) {
          layers.push(color)
          if (color.a >= 0.999) break
        }
        node = node.parentElement
      }
      let result = { r: 255, g: 255, b: 255, a: 1 }
      for (let index = layers.length - 1; index >= 0; index -= 1) {
        result = composite(layers[index], result)
      }
      return `rgba(${Math.round(result.r)}, ${Math.round(result.g)}, ${Math.round(result.b)}, ${result.a.toFixed(3)})`
    }

    const root = document.documentElement
    const theme = root.getAttribute('data-ui-audit-theme') || ''
    const header = document.querySelector('.bots-head-row')
    const empty = {
      viewport,
      viewportWidth: window.innerWidth,
      theme,
      colorScheme: getComputedStyle(root).colorScheme,
      containers: [],
      elements: [],
      groups: [],
      contrastSamples: [],
      switchStyle: null
    }
    if (!header) return empty

    const containers = []
    const pushContainer = (selector, el) => {
      if (!el || !isVisible(el)) return
      containers.push({
        selector,
        label: labelOf(el),
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        rect: rectOf(el)
      })
    }
    for (const selector of [
      '.bots-head-row',
      '.bots-title-row',
      '.bots-head-actions',
      '.bots-toolbar',
      '.focus-switch',
      '.bot-focus-pending-row',
      '.bot-focus-pending-row .bot-compact-row',
      '.focus-rest-drawer',
      '.focus-rest-drawer-toggle',
      '.focus-rest-drawer-body'
    ]) {
      for (const el of document.querySelectorAll(selector)) pushContainer(selector, el)
    }

    const elements = []
    const pushElement = (selector, el, boundsEl = null) => {
      if (!el || !isVisible(el)) return
      elements.push({
        selector,
        label: labelOf(el),
        rect: rectOf(el),
        boundsRect: boundsEl && isVisible(boundsEl) ? rectOf(boundsEl) : null,
        viewportWidth: window.innerWidth
      })
    }
    pushElement('.bots-head-row', header)
    for (const [selector, el] of [
      ['.bots-title-row', header.querySelector('.bots-title-row')],
      ['.bots-title-row .section-title', header.querySelector('.bots-title-row .section-title')],
      ['.bots-title-row .bots-counter', header.querySelector('.bots-title-row .bots-counter')],
      ['.bots-head-actions', header.querySelector('.bots-head-actions')],
      ['.bots-head-actions .bots-toolbar', header.querySelector('.bots-head-actions .bots-toolbar')],
      ['.focus-switch', header.querySelector('.focus-switch')]
    ]) {
      pushElement(selector, el, header)
    }
    const grid = document.querySelector('.bots-grid')
    for (const row of document.querySelectorAll('.bot-focus-pending-row')) {
      pushElement('.bot-focus-pending-row', row, grid)
    }
    const drawer = document.querySelector('.focus-rest-drawer')
    if (drawer) {
      const panel = drawer.closest('.panel-box') || drawer.parentElement
      pushElement('.focus-rest-drawer', drawer, panel)
      pushElement('.focus-rest-drawer-toggle', drawer.querySelector('.focus-rest-drawer-toggle'), drawer)
      const body = drawer.querySelector('.focus-rest-drawer-body')
      if (body) pushElement('.focus-rest-drawer-body', body, drawer)
    }

    const groups = []
    const addGroup = (groupName, containerEl) => {
      if (!containerEl || !isVisible(containerEl)) return
      const items = []
      for (const child of Array.from(containerEl.children)) {
        if (!isVisible(child)) continue
        const childStyle = getComputedStyle(child)
        items.push({
          label: labelOf(child),
          position: childStyle.position,
          rect: rectOf(child)
        })
      }
      if (items.length < 2) return
      groups.push({ group: groupName, container: labelOf(containerEl), items })
    }
    addGroup('focus-mode:head-row', header)
    addGroup('focus-mode:head-title', header.querySelector('.bots-title-row'))
    addGroup('focus-mode:head-actions', header.querySelector('.bots-head-actions'))
    addGroup('focus-mode:head-toolbar', header.querySelector('.bots-head-actions .bots-toolbar'))
    addGroup('focus-mode:switch', header.querySelector('.focus-switch'))
    for (const row of document.querySelectorAll('.bot-focus-pending-row')) {
      const botId = row.getAttribute('data-bot-card') || row.getAttribute('data-focus-pending-row') || '?'
      addGroup(`focus-mode:pending-line:${botId}`, row.querySelector('.bot-compact-row'))
    }
    if (drawer) {
      addGroup('focus-mode:rest-drawer', drawer)
      addGroup('focus-mode:rest-toggle', drawer.querySelector('.focus-rest-drawer-toggle'))
      addGroup('focus-mode:rest-body', drawer.querySelector('.focus-rest-drawer-body'))
    }

    const switchEl = header.querySelector('.focus-switch')
    const switchStyle = switchEl
      ? {
          checked: switchEl.getAttribute('aria-checked') === 'true',
          backgroundColor: getComputedStyle(switchEl).backgroundColor,
          color: getComputedStyle(switchEl).color,
          borderColor: getComputedStyle(switchEl).borderTopColor,
          backgroundImage: getComputedStyle(switchEl).backgroundImage,
          effectiveBackground: effectiveBackground(switchEl)
        }
      : null

    const contrastSamples = []
    for (const selector of [
      '.focus-switch',
      '.focus-switch-label',
      '.focus-rest-drawer-toggle',
      '.focus-rest-drawer-summary',
      '.focus-rest-drawer-action',
      '.bot-focus-pending-summary',
      '.bot-focus-pending-time',
      '.bot-focus-pending-row .bot-home-name',
      '.bot-focus-pending-row .pa-items-tag'
    ]) {
      for (const el of document.querySelectorAll(selector)) {
        if (!isVisible(el)) continue
        const style = getComputedStyle(el)
        contrastSamples.push({
          selector,
          label: labelOf(el),
          color: style.color,
          backgroundColor: effectiveBackground(el),
          fontSizePx: Number.parseFloat(style.fontSize) || 0,
          fontWeight: style.fontWeight
        })
      }
    }

    return {
      viewport,
      viewportWidth: window.innerWidth,
      theme,
      colorScheme: getComputedStyle(root).colorScheme,
      containers,
      elements,
      groups,
      contrastSamples,
      switchStyle
    }
  }, viewportLabel)
}
