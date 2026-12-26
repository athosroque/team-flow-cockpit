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
      case 'action:items-history': {
        const windowMs = { '12h': 12 * 60 * 60 * 1000, '24h': 24 * 60 * 60 * 1000, '7d': 7 * 24 * 60 * 60 * 1000 }
        const requested = input && typeof input.window === 'string' ? input.window : '12h'
        const maxAgeMs = windowMs[requested] ?? windowMs['12h']
        const nowMs = typeof config.nowMs === 'number' ? config.nowMs : Date.now()
        const source = Array.isArray(config.doneHistoryItems) ? config.doneHistoryItems : []
        const items = source.filter((item) => {
          const ts =
            item && typeof item.closedAtMs === 'number'
              ? item.closedAtMs
              : item && typeof item.updatedAtMs === 'number'
                ? item.updatedAtMs
                : NaN
          return Number.isFinite(ts) && ts > 0 && nowMs - ts <= maxAgeMs
        })
        return {
          ok: true,
          items: clone(items) || [],
          fetchedAtMs: nowMs,
          cached: false,
          ...(config.doneHistoryTruncated ? { truncated: true } : {})
        }
      }
      case 'action:alerts-snooze': {
        const minutes = input && typeof input.minutes === 'number' ? input.minutes : 0
        return { snoozedUntilMs: minutes > 0 ? Date.now() + minutes * 60_000 : null }
      }
      case 'settings:activate-paired-server':
        return { ok: false, error: 'ui-audit mock: servidores pareados desativados' }
      case 'hosts:list-paired':
        return { servers: [] }
      case 'assets:bots': {
        const assets = config.assets && typeof config.assets === 'object' ? config.assets : null
        if (!assets) {
          return {
            assetsVersion: '',
            bots: {},
            sessionBots: { botIds: [], sessions: {} }
          }
        }
        const ifNone = input && typeof input.ifNoneMatchAssetsVersion === 'string'
          ? input.ifNoneMatchAssetsVersion
          : ''
        if (ifNone && assets.assetsVersion && ifNone === assets.assetsVersion) {
          return { assetsVersion: assets.assetsVersion, bots: {}, notModified: true }
        }
        return clone(assets)
      }
      case 'activity:detail': {
        const id = input && typeof input.id === 'string' ? input.id : ''
        const map = config.activityDetailsById && typeof config.activityDetailsById === 'object'
          ? config.activityDetailsById
          : null
        const detailText = map && typeof map[id] === 'string' ? map[id] : ''
        return detailText ? { ok: true, id, detailText } : { ok: false, id, detailText }
      }
      case 'item:details': {
        const itemUid = input && typeof input.itemUid === 'string' ? input.itemUid : ''
        const map = config.itemDetailsByUid && typeof config.itemDetailsByUid === 'object'
          ? config.itemDetailsByUid
          : null
        const payload = map && map[itemUid] && typeof map[itemUid] === 'object' ? map[itemUid] : null
        return payload ? { ok: true, itemUid, ...clone(payload) } : { ok: false, itemUid }
      }
      case 'rounds:details': {
        const provider = input && input.provider === 'antigravity' ? 'antigravity' : 'opencode'
        const sessionId = input && typeof input.sessionId === 'string' ? input.sessionId : ''
        const roundIndex = input && Number.isFinite(Number(input.roundIndex)) ? Math.max(0, Math.trunc(Number(input.roundIndex))) : 0
        const bySession =
          config.roundDetailsBySession && typeof config.roundDetailsBySession === 'object'
            ? config.roundDetailsBySession
            : null
        let source =
          bySession && bySession[sessionId] !== undefined ? bySession[sessionId] : config.roundDetails
        if (Array.isArray(source)) {
          source = source[roundIndex] ?? source[source.length - 1]
        }
        const base = {
          ok: true,
          provider,
          sessionId,
          roundIndex,
          durationResolution: provider === 'antigravity' ? 'sec' : 'ms',
          tools: []
        }
        if (source && typeof source === 'object') {
          const resolved = clone(source) || {}
          return {
            ...base,
            ...resolved,
            provider,
            sessionId,
            roundIndex,
            tools: Array.isArray(resolved.tools) ? resolved.tools : [],
            durationResolution:
              resolved.durationResolution || (provider === 'antigravity' ? 'sec' : 'ms')
          }
        }
        return base
      }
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
