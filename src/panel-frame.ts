// Renderização do cockpit HTML (barra tática, pendências, esteira em tabela, bots em grade
// densa + drawer Inspector). Sem rede e sem bibliotecas: só DOM, CSS local e assets do plugin.
import './protocol'
import { applyIncomingSnapshot } from './panel/actions'
import { bindPanelEvents } from './panel/events'
import { render, startRelativeTicker } from './panel/render'
import { esc, isSnapshotPayload } from './panel/shared'
import { initPanelState, panelState } from './panel/state'
import { buildDemoSnapshot } from './data/demo-fixture'

initPanelState()
bindPanelEvents()

function applyDemoTheme(theme: string | null): void {
  const style = document.documentElement.style
  if (theme === 'dark') {
    style.setProperty('--orca-background', '#0f1117')
    style.setProperty('--orca-card', '#161a23')
    style.setProperty('--orca-foreground', '#e5e7eb')
    style.setProperty('--orca-muted-foreground', '#9ca3af')
    style.setProperty('--orca-border', '#272e3f')
  } else if (theme === 'light') {
    style.setProperty('--orca-background', '#ffffff')
    style.setProperty('--orca-card', '#f8f9fb')
    style.setProperty('--orca-foreground', '#171717')
    style.setProperty('--orca-muted-foreground', '#6b7280')
    style.setProperty('--orca-border', '#e5e7eb')
  }
}

async function load(): Promise<void> {
  const params =
    typeof window !== 'undefined' && window.location?.search
      ? new URLSearchParams(window.location.search)
      : null
  if (params?.get('demo') === '1') {
    applyDemoTheme(params.get('theme'))
    const demoLang = params.get('lang') === 'pt-BR' ? 'pt-BR' : 'en'
    panelState.snapshot = buildDemoSnapshot(demoLang)
    render()
    return
  }
  try {
    const initial = await orca.plugin.request('snapshot:initial')
    if (!isSnapshotPayload(initial)) throw new Error('resposta inválida do worker')
    if (!applyIncomingSnapshot(initial)) {
      render()
      startRelativeTicker()
      return
    }
    render()
    startRelativeTicker()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    panelState.root.innerHTML = `<div class="cockpit"><div class="empty-hint">Não foi possível carregar o snapshot: ${esc(message)}</div></div>`
  }
}

void load()
