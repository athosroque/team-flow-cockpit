// Team Flow Cockpit — Cinematic director (Item #206, Estágio 1)
//
// Motor determinístico frame-a-frame em HiDPI Retina 2x (30 fps):
// - Cursor SVG nítido estilo orca.dev (seta escura com borda branca + sombra)
// - Movimento em curva Bézier cúbica com easing easeInOutCubic
// - Hover highlight + clique com encolhimento (scale 0.84) e ripple 8px -> 44px
// - Câmera cinematográfica com zoom vetorial real via CDP Page.captureScreenshot({ clip, scale })
//   (o Chromium re-rasteriza o DOM vetorial na escala ampliada — zero embossamento de fonte!)
// - Clamping de câmera para nunca expor área vazia e manter o cursor sempre visível
// - Enquadramento fixo em 960x600 lógicos @ deviceScaleFactor 2 -> 1920x1200 reais por frame
export const CINEMATIC_FPS = 30
export const CINEMATIC_VIEWPORT = { width: 960, height: 600 }

// Larguras de clip (em CSS px) múltiplas de 8 -> altura = largura * 5/8 inteira e saída
// sempre exata 1920x1200 (W * 2 * (960 / W) = 1920; H * 2 * (960 / W) = 1200).
export const CLIP_WIDTHS = []
for (let width = 624; width <= 960; width += 8) CLIP_WIDTHS.push(width)

export const ZOOM_MIN = 1
export const ZOOM_MAX = 960 / 624

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

export function lerp(start, end, progress) {
  return start + (end - start) * progress
}

export function easeInOutCubic(t) {
  const x = clamp(t, 0, 1)
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}

export function easeOutCubic(t) {
  const x = clamp(t, 0, 1)
  return 1 - Math.pow(1 - x, 3)
}

// Cubic-bezier solver (x1,y1,x2,y2) -> função easing(x). Usado no pan/zoom da câmera
// com a curva cinematográfica cubic-bezier(0.22, 1, 0.36, 1).
export function createCubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1
  const bx = 3 * (x2 - x1) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by
  const sampleX = (t) => ((ax * t + bx) * t + cx) * t
  const sampleY = (t) => ((ay * t + by) * t + cy) * t
  const sampleDerivativeX = (t) => (3 * ax * t + 2 * bx) * t + cx
  return (x) => {
    const target = clamp(x, 0, 1)
    if (target === 0 || target === 1) return target
    let t = target
    for (let i = 0; i < 8; i += 1) {
      const delta = sampleX(t) - target
      if (Math.abs(delta) < 1e-6) return sampleY(t)
      const slope = sampleDerivativeX(t)
      if (Math.abs(slope) < 1e-6) break
      t = clamp(t - delta / slope, 0, 1)
    }
    let low = 0
    let high = 1
    t = target
    for (let i = 0; i < 24; i += 1) {
      const value = sampleX(t)
      if (Math.abs(value - target) < 1e-6) break
      if (value > target) high = t
      else low = t
      t = (low + high) / 2
    }
    return sampleY(t)
  }
}

export const cinematicEase = createCubicBezier(0.22, 1, 0.36, 1)

function cubicPoint(t, p0, p1, p2, p3) {
  const u = 1 - t
  const uu = u * u
  const tt = t * t
  return {
    x: uu * u * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + tt * t * p3.x,
    y: uu * u * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + tt * t * p3.y
  }
}

export function quantizeClipWidth(zoom, viewportWidth = CINEMATIC_VIEWPORT.width) {
  const desired = clamp(viewportWidth / zoom, CLIP_WIDTHS[0], CLIP_WIDTHS[CLIP_WIDTHS.length - 1])
  let best = CLIP_WIDTHS[0]
  let bestDistance = Infinity
  for (const width of CLIP_WIDTHS) {
    const distance = Math.abs(width - desired)
    if (distance < bestDistance) {
      bestDistance = distance
      best = width
    }
  }
  return best
}

/**
 * Converte o estado da câmera (zoom + centro desejado) em um clip CDP que:
 * - produz exatamente 2*viewport.width x 2*viewport.height pixels (1920x1200)
 * - nunca expõe área vazia fora do viewport (clamp em x/y)
 * - mantém o cursor dentro da área visível (margem em px lógicos)
 */
export function computeCameraClip(camera, cursor, viewport = CINEMATIC_VIEWPORT, margin = 26) {
  const width = quantizeClipWidth(camera.zoom, viewport.width)
  const height = (width * viewport.height) / viewport.width
  const maxX = viewport.width - width
  const maxY = viewport.height - height
  let x = clamp(camera.cx - width / 2, 0, maxX)
  let y = clamp(camera.cy - height / 2, 0, maxY)
  if (width < viewport.width) {
    const low = Math.max(0, cursor.x + margin - width)
    const high = Math.min(maxX, cursor.x - margin)
    x = low <= high ? clamp(x, low, high) : clamp(cursor.x - margin, 0, maxX)
  } else {
    x = 0
  }
  if (height < viewport.height) {
    const low = Math.max(0, cursor.y + margin - height)
    const high = Math.min(maxY, cursor.y - margin)
    y = low <= high ? clamp(y, low, high) : clamp(cursor.y - margin, 0, maxY)
  } else {
    y = 0
  }
  // Com --force-device-scale-factor=2 e viewport 960x600, a saída do CDP é
  // width * DSF(2) * scale = 2 * viewport.width -> scale = viewport.width / width.
  const scale = viewport.width / width
  return { x: Math.round(x), y: Math.round(y), width, height, scale }
}

export const CURSOR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M2.6 2.2 L2.6 23.2 L8.4 17.8 L12.3 26 L15.9 24.3 L12.1 16.3 L20.2 15.9 Z" fill="#0f172a" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/></svg>'

export const CINEMATIC_CSS = `
html, body { scrollbar-width: none !important; }
::-webkit-scrollbar { width: 0 !important; height: 0 !important; display: none !important; }
*, *::before, *::after {
  transition: none !important;
  animation: none !important;
  scroll-behavior: auto !important;
  caret-color: transparent !important;
}
#cinematic-cursor {
  position: fixed;
  left: 0;
  top: 0;
  width: 28px;
  height: 28px;
  z-index: 2147483646;
  pointer-events: none;
  transform-origin: 0 0;
  will-change: transform;
  filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.5)) drop-shadow(0 0 1px rgba(255, 255, 255, 0.4));
}
#cinematic-cursor svg { display: block; width: 28px; height: 28px; }
#cinematic-ripple {
  position: fixed;
  left: 0;
  top: 0;
  z-index: 2147483645;
  pointer-events: none;
  border-radius: 999px;
  border: 2px solid rgba(56, 189, 248, 0.95);
  background: rgba(56, 189, 248, 0.16);
  box-shadow: 0 0 0 4px rgba(56, 189, 248, 0.16), 0 0 18px rgba(56, 189, 248, 0.55);
  box-sizing: border-box;
  display: none;
}
#cinematic-fade {
  position: fixed;
  inset: 0;
  background: #0f1117;
  z-index: 2147483647;
  pointer-events: none;
  opacity: 0;
  display: none;
}
[data-cinematic-hover="1"] {
  outline: 2px solid rgba(56, 189, 248, 0.82) !important;
  outline-offset: 2px !important;
}
`

export class CinematicDirector {
  constructor(page, options = {}) {
    this.page = page
    this.fps = options.fps ?? CINEMATIC_FPS
    this.viewport = options.viewport ?? { ...CINEMATIC_VIEWPORT }
    this.onFrame = options.onFrame ?? (async () => {})
    this.polish = options.polish ?? null
    this.polishPending = true
    this.cursorMargin = options.cursorMargin ?? 26
    this.frameIndex = 0
    const start = options.cursorStart ?? { x: 480, y: 340 }
    this.cursor = { x: start.x, y: start.y }
    this.camera = { zoom: 1, cx: this.viewport.width / 2, cy: this.viewport.height / 2 }
    this.ripple = null
    this.clickFrame = null
    this.fadeOpacity = 0
    this.bendSign = 1
    this.cdp = null
    this.installed = false
    this.outputWidth = this.viewport.width * 2
    this.outputHeight = this.viewport.height * 2
  }

  get frameCount() {
    return this.frameIndex
  }

  get virtualTime() {
    return this.frameIndex / this.fps
  }

  async install() {
    if (this.installed) return
    this.cdp = await this.page.context().newCDPSession(this.page)
    await this.page.addStyleTag({ content: CINEMATIC_CSS })
    await this.page.evaluate((svg) => {
      for (const id of ['cinematic-cursor', 'cinematic-ripple', 'cinematic-fade']) {
        document.getElementById(id)?.remove()
      }
      const cursor = document.createElement('div')
      cursor.id = 'cinematic-cursor'
      cursor.setAttribute('aria-hidden', 'true')
      cursor.innerHTML = svg
      document.body.appendChild(cursor)
      const ripple = document.createElement('div')
      ripple.id = 'cinematic-ripple'
      ripple.setAttribute('aria-hidden', 'true')
      document.body.appendChild(ripple)
      const fade = document.createElement('div')
      fade.id = 'cinematic-fade'
      fade.setAttribute('aria-hidden', 'true')
      document.body.appendChild(fade)
    }, CURSOR_SVG)
    this.installed = true
  }

  markDirty() {
    this.polishPending = true
  }

  setCursor(point) {
    this.cursor.x = point.x
    this.cursor.y = point.y
  }

  setCamera({ zoom, focus }) {
    if (typeof zoom === 'number') this.camera.zoom = clamp(zoom, ZOOM_MIN, ZOOM_MAX)
    if (focus && typeof focus.x === 'number') {
      this.camera.cx = focus.x
      this.camera.cy = focus.y
    }
  }

  setFade(opacity) {
    this.fadeOpacity = clamp(opacity, 0, 1)
  }

  async resolvePoint(target) {
    if (target && typeof target === 'object') {
      if (target.selector) {
        const rect = await this.selectorRect(target.selector)
        return {
          x: rect.x + rect.width * (target.fx ?? 0.5) + (target.dx ?? 0),
          y: rect.y + rect.height * (target.fy ?? 0.5) + (target.dy ?? 0)
        }
      }
      if (typeof target.x === 'number' && typeof target.y === 'number') return { x: target.x, y: target.y }
      throw new Error('resolvePoint: alvo inválido')
    }
    if (typeof target === 'string') {
      const rect = await this.selectorRect(target)
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    }
    throw new Error('resolvePoint: alvo ausente')
  }

  async selectorRect(selector, options = {}) {
    const rect = await this.page.evaluate((sel) => {
      const candidates = Array.from(document.querySelectorAll(sel))
      for (const element of candidates) {
        const style = getComputedStyle(element)
        if (style.display === 'none' || style.visibility === 'hidden') continue
        const rect = element.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) continue
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      }
      return null
    }, selector)
    if (!rect) {
      const label = options.label ?? selector
      throw new Error(`cinematic: seletor não encontrado/visível: ${label}`)
    }
    return rect
  }

  async setHover(target) {
    await this.clearHover()
    if (!target) return
    const selector = typeof target === 'string' ? target : target.selector
    if (!selector) return
    await this.page.evaluate((sel) => {
      const element = Array.from(document.querySelectorAll(sel)).find((candidate) => {
        const rect = candidate.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      })
      if (element) element.setAttribute('data-cinematic-hover', '1')
    }, selector)
  }

  async clearHover() {
    await this.page.evaluate(() => {
      for (const element of document.querySelectorAll('[data-cinematic-hover="1"]')) {
        element.removeAttribute('data-cinematic-hover')
      }
    })
  }

  async hover(target, seconds = 0.24) {
    await this.setHover(target)
    if (seconds > 0) await this.hold(seconds)
  }

  async exec(fn, arg) {
    const result = await this.page.evaluate(fn, arg)
    this.polishPending = true
    return result
  }

  async _applyDomState() {
    if (this.polishPending && this.polish) {
      this.polishPending = false
      try {
        await this.polish()
      } catch {}
    }
    let cursorScale = 1
    if (this.clickFrame !== null) {
      const age = (this.frameIndex - this.clickFrame) / this.fps
      if (age < 0.07) cursorScale = 0.84
      else if (age < 0.22) cursorScale = 0.84 + 0.16 * easeOutCubic((age - 0.07) / 0.15)
    }
    let ripple = null
    if (this.ripple) {
      const age = (this.frameIndex - this.ripple.startFrame) / this.fps
      if (age < this.ripple.duration) {
        const progress = age / this.ripple.duration
        const diameter = 8 + (44 - 8) * easeOutCubic(progress)
        const opacity = Math.max(0, 1 - Math.pow(progress, 1.35))
        ripple = { x: this.ripple.x, y: this.ripple.y, diameter, opacity }
      } else {
        this.ripple = null
      }
    }
    const state = {
      cursor: { x: this.cursor.x, y: this.cursor.y, scale: cursorScale },
      ripple,
      fade: this.fadeOpacity
    }
    return this.page.evaluate((payload) => {
      const cursorEl = document.getElementById('cinematic-cursor')
      if (cursorEl) {
        const x = payload.cursor.x - 2.6
        const y = payload.cursor.y - 2.2
        cursorEl.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${payload.cursor.scale.toFixed(3)})`
        cursorEl.style.opacity = '1'
      }
      const rippleEl = document.getElementById('cinematic-ripple')
      if (rippleEl) {
        if (payload.ripple) {
          const d = payload.ripple.diameter
          rippleEl.style.display = 'block'
          rippleEl.style.width = `${d.toFixed(2)}px`
          rippleEl.style.height = `${d.toFixed(2)}px`
          rippleEl.style.opacity = payload.ripple.opacity.toFixed(3)
          rippleEl.style.transform = `translate3d(${(payload.ripple.x - d / 2).toFixed(2)}px, ${(payload.ripple.y - d / 2).toFixed(2)}px, 0)`
        } else {
          rippleEl.style.display = 'none'
        }
      }
      const fadeEl = document.getElementById('cinematic-fade')
      if (fadeEl) {
        fadeEl.style.opacity = payload.fade.toFixed(3)
        fadeEl.style.display = payload.fade > 0.001 ? 'block' : 'none'
      }
      return { scrollX: window.scrollX, scrollY: window.scrollY }
    }, state)
  }

  async _capture() {
    const scroll = await this._applyDomState()
    const viewportClip = computeCameraClip(this.camera, this.cursor, this.viewport, this.cursorMargin)
    // O clip do CDP é interpretado em coordenadas do documento; somamos o scroll da janela
    // (o viewport é a região pintada em [scrollY, scrollY + altura]).
    const clip = {
      ...viewportClip,
      x: viewportClip.x + Math.round(scroll?.scrollX ?? 0),
      y: viewportClip.y + Math.round(scroll?.scrollY ?? 0)
    }
    const shot = await this.cdp.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      clip
    })
    const buffer = Buffer.from(shot.data, 'base64')
    if (!this.firstFrameChecked) {
      const width = buffer.readUInt32BE(16)
      const height = buffer.readUInt32BE(20)
      if (width !== this.outputWidth || height !== this.outputHeight) {
        throw new Error(
          `cinematic: frame ${width}x${height} diferente do esperado ${this.outputWidth}x${this.outputHeight} (clip=${JSON.stringify(clip)})`
        )
      }
      this.firstFrameChecked = true
    }
    const meta = {
      frameIndex: this.frameIndex,
      time: this.frameIndex / this.fps,
      clip,
      viewportClip,
      cursor: { x: this.cursor.x, y: this.cursor.y }
    }
    await this.onFrame(buffer, meta)
    this.frameIndex += 1
    return buffer
  }

  async hold(seconds) {
    const frames = Math.max(1, Math.round(seconds * this.fps))
    for (let index = 0; index < frames; index += 1) {
      await this._capture()
    }
  }

  _bezierPath(start, end) {
    const dx = end.x - start.x
    const dy = end.y - start.y
    const distance = Math.hypot(dx, dy)
    const sign = this.bendSign
    this.bendSign *= -1
    if (distance < 4) {
      return { p0: start, p1: start, p2: end, p3: end }
    }
    const perpX = -dy / distance
    const perpY = dx / distance
    const bend = Math.min(150, Math.max(16, distance * 0.16)) * sign
    return {
      p0: start,
      p1: { x: start.x + dx * 0.28 + perpX * bend, y: start.y + dy * 0.28 + perpY * bend },
      p2: { x: start.x + dx * 0.72 + perpX * bend * 0.42, y: start.y + dy * 0.72 + perpY * bend * 0.42 },
      p3: end
    }
  }

  async moveCursorTo(target, options = {}) {
    const seconds = options.seconds ?? 0.45
    const end = await this.resolvePoint(target)
    const start = { x: this.cursor.x, y: this.cursor.y }
    const path = this._bezierPath(start, end)
    const frames = Math.max(1, Math.round(seconds * this.fps))
    for (let index = 0; index < frames; index += 1) {
      const progress = frames <= 1 ? 1 : index / (frames - 1)
      const eased = easeInOutCubic(progress)
      const point = cubicPoint(eased, path.p0, path.p1, path.p2, path.p3)
      this.cursor.x = point.x
      this.cursor.y = point.y
      await this._capture()
    }
    this.cursor.x = end.x
    this.cursor.y = end.y
    return end
  }

  async _resolveScrollTarget(scroll) {
    if (scroll.kind === 'window') {
      return this.page.evaluate(({ selector, offset, rawY }) => {
        const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
        let target = rawY
        if (typeof target !== 'number') {
          const element = document.querySelector(selector)
          if (!element) throw new Error('scroll target ausente: ' + selector)
          target = element.getBoundingClientRect().top + window.scrollY - offset
        }
        return { from: window.scrollY, to: Math.min(Math.max(0, target), max) }
      }, {
        selector: scroll.selector ?? null,
        offset: scroll.offset ?? 0,
        rawY: typeof scroll.y === 'number' ? scroll.y : null
      })
    }
    if (scroll.kind === 'drawer') {
      const result = await this.page.evaluate(({ selector, offset, rawY }) => {
        const drawer = document.getElementById('drawer')
        if (!drawer) throw new Error('drawer ausente')
        const max = Math.max(0, drawer.scrollHeight - drawer.clientHeight)
        let target = rawY
        if (typeof target !== 'number') {
          const element = drawer.querySelector(selector)
          if (!element) throw new Error('drawer scroll target ausente: ' + selector)
          const top = element.getBoundingClientRect().top - drawer.getBoundingClientRect().top + drawer.scrollTop
          target = top - offset
        }
        return { from: drawer.scrollTop, to: Math.min(Math.max(0, target), max) }
      }, { selector: scroll.selector ?? null, offset: scroll.offset ?? 0, rawY: typeof scroll.y === 'number' ? scroll.y : null })
      return result
    }
    throw new Error(`scroll kind inválido: ${scroll.kind}`)
  }

  async _applyScroll(kind, value) {
    await this.page.evaluate(
      ({ scrollKind, position }) =>
        new Promise((resolve) => {
          if (scrollKind === 'window') window.scrollTo(0, position)
          else {
            const drawer = document.getElementById('drawer')
            if (drawer) drawer.scrollTop = position
          }
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))
        }),
      { scrollKind: kind, position: value }
    )
  }

  async animate(options = {}) {
    const seconds = options.seconds ?? 0.5
    const fromCursor = { x: this.cursor.x, y: this.cursor.y }
    const toCursor = options.cursorTo ? await this.resolvePoint(options.cursorTo) : null
    const cursorPath = toCursor ? this._bezierPath(fromCursor, toCursor) : null
    const fromCamera = { ...this.camera }
    let toCamera = null
    if (options.camera) {
      const focus = options.camera.focus
      let point = null
      if (focus) point = await this.resolvePoint(focus)
      toCamera = {
        zoom: options.camera.zoom ?? fromCamera.zoom,
        cx: point ? point.x : fromCamera.cx,
        cy: point ? point.y : fromCamera.cy
      }
    }
    const scrollTarget = options.scroll ? await this._resolveScrollTarget(options.scroll) : null
    const frames = Math.max(1, Math.round(seconds * this.fps))
    for (let index = 0; index < frames; index += 1) {
      const progress = frames <= 1 ? 1 : index / (frames - 1)
      const easedCursor = easeInOutCubic(progress)
      const easedCamera = cinematicEase(progress)
      if (scrollTarget) {
        await this._applyScroll(options.scroll.kind, Math.round(lerp(scrollTarget.from, scrollTarget.to, easedCursor)))
      }
      if (cursorPath) {
        const point = cubicPoint(easedCursor, cursorPath.p0, cursorPath.p1, cursorPath.p2, cursorPath.p3)
        this.cursor.x = point.x
        this.cursor.y = point.y
      }
      if (toCamera) {
        this.camera.zoom = lerp(fromCamera.zoom, toCamera.zoom, easedCamera)
        this.camera.cx = lerp(fromCamera.cx, toCamera.cx, easedCamera)
        this.camera.cy = lerp(fromCamera.cy, toCamera.cy, easedCamera)
      }
      await this._capture()
    }
    if (scrollTarget) await this._applyScroll(options.scroll.kind, Math.round(scrollTarget.to))
    if (toCursor) {
      this.cursor.x = toCursor.x
      this.cursor.y = toCursor.y
    }
    if (toCamera) {
      this.camera.zoom = toCamera.zoom
      this.camera.cx = toCamera.cx
      this.camera.cy = toCamera.cy
    }
    if (options.markDirty) this.markDirty()
  }

  async animateFade({ from = 0, to = 1, seconds = 0.25 }) {
    const frames = Math.max(1, Math.round(seconds * this.fps))
    for (let index = 0; index < frames; index += 1) {
      const progress = frames <= 1 ? 1 : index / (frames - 1)
      this.fadeOpacity = clamp(lerp(from, to, easeInOutCubic(progress)), 0, 1)
      await this._capture()
    }
    this.fadeOpacity = clamp(to, 0, 1)
  }

  async click(target, options = {}) {
    const {
      move = true,
      moveSeconds = 0.42,
      hoverSeconds = 0.22,
      rippleSeconds = 0.42,
      highlight = true,
      beforeClick = null,
      afterClick = null
    } = options
    let point
    if (move) {
      point = await this.moveCursorTo(target, { seconds: moveSeconds })
    } else {
      point = await this.resolvePoint(target)
      this.cursor.x = point.x
      this.cursor.y = point.y
    }
    if (highlight) await this.setHover(target)
    if (hoverSeconds > 0) await this.hold(hoverSeconds)
    const selector = typeof target === 'string' ? target : target?.selector
    if (!selector) throw new Error('cinematic click: alvo precisa de seletor DOM')
    this.ripple = { x: point.x, y: point.y, startFrame: this.frameIndex, duration: rippleSeconds }
    this.clickFrame = this.frameIndex
    if (beforeClick) await beforeClick(point)
    await this.page.evaluate((sel) => {
      const element = Array.from(document.querySelectorAll(sel)).find((candidate) => {
        const rect = candidate.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      })
      if (!element) throw new Error('cinematic click: elemento ausente: ' + sel)
      element.click()
    }, selector)
    this.polishPending = true
    if (afterClick) await afterClick(point)
    await this.hold(rippleSeconds)
    if (highlight) await this.clearHover()
    return point
  }
}

export function frameSequenceFps(frames, durationSeconds) {
  return frames / Math.max(0.001, durationSeconds)
}
