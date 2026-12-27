import { currentDrawerItem, currentDrawerItemKey } from './shared'
import { isTerminalItemStatus, panelState } from './state'

/** Preserva o estado expandido/recolhido de "Pronto quando" no Drawer durante refreshes ao vivo. */
export function syncDrawerDoneStateDom(): void {
  if (panelState.drawer.hidden) return
  const key = currentDrawerItemKey()
  if (!key) return
  const expanded = panelState.expandedDrawerDone.has(key)
  const box = panelState.drawer.querySelector<HTMLElement>('[data-dom-key="drawer-done"]')
  if (!box) return
  const state = expanded ? 'expanded' : 'collapsed'
  if (box.getAttribute('data-drawer-done-state') !== state) {
    box.setAttribute('data-drawer-done-state', state)
  }
  box.classList.toggle('is-expanded', expanded)
  box.classList.toggle('is-collapsed', !expanded)
  const open = expanded ? 'true' : 'false'
  if (box.getAttribute('data-open') !== open) box.setAttribute('data-open', open)
  const toggle = box.querySelector<HTMLElement>('[data-toggle-drawer-done="1"]')
  if (toggle && toggle.getAttribute('aria-expanded') !== open) {
    toggle.setAttribute('aria-expanded', open)
  }
  const preview = box.querySelector<HTMLElement>('[data-done-preview]')
  if (preview) {
    const previewState = expanded ? '0' : '1'
    if (preview.getAttribute('data-done-preview') !== previewState) {
      preview.setAttribute('data-done-preview', previewState)
    }
    if (expanded) preview.setAttribute('hidden', '')
    else preview.removeAttribute('hidden')
    if (preview.hidden !== expanded) preview.hidden = expanded
  }
  const body = box.querySelector<HTMLElement>('[data-dom-key="drawer-done-body"]')
  if (body && body.hidden !== !expanded) body.hidden = !expanded
}

/** Remove selos `ao vivo` obsoletos do Drawer quando o item/nó selecionado já encerrou. */
export function syncDrawerLiveStateDom(): void {
  if (panelState.drawer.hidden) return
  const item = currentDrawerItem()
  const terminal = Boolean(item && isTerminalItemStatus(item.status))
  const metaLive = panelState.drawer.querySelectorAll<HTMLElement>(
    '[data-telemetry-badge="live"], [data-drawer-live-chip]'
  )
  if (terminal) {
    for (const node of Array.from(metaLive)) node.remove()
  }
  const inspectorLive = panelState.drawer.querySelectorAll<HTMLElement>(
    '.exec-inspector-telemetry.is-live'
  )
  if (inspectorLive.length === 0) return
  const inspector = panelState.drawer.querySelector<HTMLElement>('[data-exec-inspector]')
  const statePill = inspector?.querySelector<HTMLElement>('.exec-inspector-head .exec-state')
  const selectedRunning = /\bst-work\b/.test(String(statePill?.className ?? ''))
  if (!terminal && selectedRunning) return
  for (const node of Array.from(inspectorLive)) node.remove()
}
