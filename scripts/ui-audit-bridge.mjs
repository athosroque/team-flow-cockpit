function installBridge() {
  const config = window.__UI_AUDIT_CONFIG__ || {}
  const actions = []
  const THEMES = {
    dark: {
      colorScheme: 'dark',
      vars: {
        '--orca-background': '#0f1117',
        '--orca-card': '#161a23',
        '--orca-foreground': '#e5e7eb',
        '--orca-muted-foreground': '#9ca3af',
        '--orca-border': '#272e3f'
      }
    },
    light: {
      colorScheme: 'light',
      vars: {
        '--orca-background': '#ffffff',
        '--orca-card': '#f8f9fb',
        '--orca-foreground': '#171717',
        '--orca-muted-foreground': '#6b7280',
        '--orca-border': '#e5e7eb'
      }
    }
  }
  const pluginListeners = new Map()
  const hostListeners = new Map()
  let currentTheme = 'dark'

  function clone(value) {
    if (value === undefined) return null
    try {
      return JSON.parse(JSON.stringify(value))
    } catch {
      return null
    }
  }

  function record(type, method, payload) {
    actions.push({
      type,
      method,
      payload: payload === undefined ? null : clone(payload),
      ts: Date.now()
    })
  }

  function applyTheme(theme) {
    const selected = THEMES[theme] ? theme : 'dark'
    currentTheme = selected
    const tokens = THEMES[selected]
    const root = document.documentElement
    root.lang = config.lang || 'pt-BR'
    root.style.colorScheme = tokens.colorScheme
    for (const [name, value] of Object.entries(tokens.vars)) {
      root.style.setProperty(name, value)
    }
    root.setAttribute('data-ui-audit-theme', selected)
    for (const handler of (hostListeners.get('theme') || []).slice()) {
      try {
        handler({ theme: selected })
      } catch {}
    }
  }

  function snapshotClone() {
    return clone(config.snapshot)
  }

  function handleRequest(method, input) {
    switch (method) {
      case 'snapshot:initial':
      case 'snapshot:refresh':
      case 'bridge:reset-cache':
        return snapshotClone()
      case 'action:open-bot':
      case 'action:home-back':
        return { ok: true, opened: 'bot' }
      case 'action:open-workspace':
        return {
          ok: true,
          opened: 'workspace',
          ...(input && input.workspaceId ? { workspaceId: input.workspaceId } : {})
        }
      case 'action:terminal-peek':
        return {
          ok: false,
          lines: [],
          capturedAtMs: Date.now(),
          error: 'ui-audit mock: terminal-peek indisponível'
        }
      case 'action:terminal-focus':
        return { ok: false, error: 'ui-audit mock: terminal-focus indisponível' }
      case 'action:worker-report':
        return {
          dispatchId: input && input.dispatchId ? input.dispatchId : '',
          found: false,
          ...(input && input.workerLabel ? { workerLabel: input.workerLabel } : {}),
          ...(input && input.itemNumber !== undefined ? { itemNumber: input.itemNumber } : {}),
          ...(input && input.itemTitle ? { itemTitle: input.itemTitle } : {}),
          ...(input && input.title ? { title: input.title } : {}),
          error: 'ui-audit mock: sem relatório local'
        }
      case 'action:diagnostics-memory': {
        const emptySide = {
          ok: false,
          appMemoryBytes: null,
          appPrivateMemoryBytes: null,
          appCpu: null,
          totalMemoryBytes: null,
          totalPrivateMemoryBytes: null,
          totalCpu: null,
          host: null,
          worktreesCount: null,
          collectedAtMs: null,
          collectedAtBrt: null,
          error: 'ui-audit mock'
        }
        return {
          measuredAtMs: Date.now(),
          measuredAtBrt: '',
          local: emptySide,
          remote: { ...emptySide },
          remoteEnvironment: 'local'
        }
      }
      case 'action:item-insights': {
        const requested =
          input && typeof input.itemNumber === 'number' && Number.isFinite(input.itemNumber)
            ? input.itemNumber
            : 0
        const byNumber = config.itemInsightsByNumber
        if (byNumber && typeof byNumber === 'object') {
          const mapped = byNumber[String(requested)] ?? byNumber[requested]
          if (mapped && typeof mapped === 'object') return clone(mapped)
        }
        const single = config.itemInsights
        if (
          single &&
          typeof single === 'object' &&
          (single.itemNumber === undefined || Number(single.itemNumber) === requested)
        ) {
          return clone(single)
        }
        return {
          found: false,
          itemNumber: requested,
          generatedAtMs: config.nowMs ?? 0,
          workers: { total: 0, highContextCount: 0, items: [] },
          triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
          skills: { prescribed: [], read: [], comparison: [], longReads: [] },
          time: { buckets: [], overlapsResolvedByUnion: false }
        }
      }
      case 'action:items-history':
        return { ok: true, items: [], fetchedAtMs: Date.now(), cached: false }
      case 'action:alerts-snooze': {
        const minutes = input && typeof input.minutes === 'number' ? input.minutes : 0
        return { snoozedUntilMs: minutes > 0 ? Date.now() + minutes * 60_000 : null }
      }
      case 'settings:activate-paired-server':
        return { ok: false, error: 'ui-audit mock: servidores pareados desativados' }
      case 'hosts:list-paired':
        return { servers: [] }
      default:
        return { ok: true }
    }
  }

  window.__uiAuditActions = actions
  window.__uiAuditResetActions = () => {
    actions.length = 0
    return []
  }

  window.orca = {
    on(event, handler) {
      if (typeof handler !== 'function') return
      const list = hostListeners.get(event) || []
      list.push(handler)
      hostListeners.set(event, list)
    },
    plugin: {
      request(method, input) {
        record('plugin.request', String(method), input === undefined ? null : input)
        return Promise.resolve(handleRequest(method, input))
      },
      on(event, handler) {
        if (typeof handler !== 'function') return
        const list = pluginListeners.get(event) || []
        list.push(handler)
        pluginListeners.set(event, list)
      }
    },
    files: {
      saveAs(payload) {
        record('files.saveAs', 'orca.files.saveAs', payload)
        return Promise.resolve({ status: 'saved' })
      }
    },
    host: {
      call(method, payload) {
        record('host.call', 'orca.host.call', {
          method: String(method),
          input: payload === undefined ? null : payload
        })
        return Promise.resolve({ ok: true })
      }
    }
  }

  window.__uiAuditEmit = (event, payload) => {
    const list = (pluginListeners.get(event) || []).slice()
    for (const handler of list) handler(clone(payload))
    return list.length
  }
  window.__uiAuditSetTheme = (theme) => {
    applyTheme(theme)
    return currentTheme
  }
  window.__uiAuditGetConfig = () => ({
    theme: currentTheme,
    lang: config.lang || 'pt-BR',
    scenarioId: config.scenarioId || ''
  })

  const clipboardMock = {
    writeText(text) {
      record('clipboard.writeText', 'navigator.clipboard.writeText', { text: String(text) })
      return Promise.resolve()
    },
    readText() {
      return Promise.resolve('')
    }
  }
  try {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      get: () => clipboardMock
    })
  } catch {
    try {
      Object.defineProperty(Object.getPrototypeOf(navigator), 'clipboard', {
        configurable: true,
        get: () => clipboardMock
      })
    } catch {
      return
    }
  }

  const drawer = document.getElementById('drawer')
  if (drawer) {
    let drawerWasHidden = drawer.hasAttribute('hidden')
    const drawerObserver = new MutationObserver(() => {
      const hidden = drawer.hasAttribute('hidden')
      if (hidden === drawerWasHidden) return
      drawerWasHidden = hidden
      const titleEl = drawer.querySelector('.drawer-title, .inspector-title, h1, h2')
      record('ui.drawer', hidden ? 'ui.drawer.close' : 'ui.drawer.open', {
        open: !hidden,
        itemTitle: titleEl ? String(titleEl.textContent || '').trim() : ''
      })
    })
    drawerObserver.observe(drawer, { attributes: true, attributeFilter: ['hidden'] })
  }

  applyTheme(config.theme || 'dark')
}

export function buildBridgeScript() {
  return `(${installBridge.toString()})()\n`
}
