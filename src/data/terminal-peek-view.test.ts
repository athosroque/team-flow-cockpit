// Testes da camada browser-safe do Peek de Terminal ao Vivo: decisão de oferta,
// renderização HTML bilíngue, estados loading/erro/sucesso e escape contra XSS.
import { assert, test } from 'orca/testing'
import type { TerminalPeekResult, WorkerExecution } from '../types'
import {
  isTerminalCapabilityError,
  renderTerminalPeekHtml,
  shouldOfferTerminalPeek,
  type TerminalPeekViewState
} from './terminal-peek-view'
import { formatBrasiliaClock } from './view-helpers'

function peekWorker(
  overrides: Partial<
    Pick<
      WorkerExecution,
      'workspaceId' | 'state' | 'permissionBlocked' | 'lastOutputAtMs' | 'kind' | 'handle' | 'terminal'
    >
  > & { structuredHostOwned?: boolean } = {}
) {
  return {
    workspaceId: 'ws-1',
    state: 'working' as const,
    ...overrides
  }
}

const CAPTURED_AT = Date.UTC(2026, 0, 15, 15, 4, 5)

function successResult(overrides: Partial<TerminalPeekResult> = {}): TerminalPeekResult {
  return {
    ok: true,
    terminalId: 'term-1',
    terminalTitle: 'opencode',
    lines: ['linha 1', 'linha 2'],
    truncated: false,
    capturedAtMs: CAPTURED_AT,
    ...overrides
  }
}

test('shouldOfferTerminalPeek decide por estado, permissão, stale e workspace', () => {
  const now = 1_800_000_000_000
  assert.equal(shouldOfferTerminalPeek(peekWorker({ state: 'working' }), now), true)
  assert.equal(shouldOfferTerminalPeek(peekWorker({ state: 'waiting' }), now), true)
  assert.equal(
    shouldOfferTerminalPeek(peekWorker({ state: 'succeeded', permissionBlocked: true }), now),
    true
  )
  assert.equal(
    shouldOfferTerminalPeek(peekWorker({ state: 'failed', permissionBlocked: true }), now),
    true
  )
  assert.equal(
    shouldOfferTerminalPeek(peekWorker({ state: 'working', lastOutputAtMs: now - 180_001 }), now),
    true
  )
  assert.equal(
    shouldOfferTerminalPeek(
      peekWorker({ state: 'working', lastOutputAtMs: now - 10_000 }),
      now,
      5_000
    ),
    true
  )
  assert.equal(shouldOfferTerminalPeek(peekWorker({ workspaceId: '' }), now), false)
  assert.equal(shouldOfferTerminalPeek(peekWorker({ workspaceId: '   ' }), now), false)
  assert.equal(shouldOfferTerminalPeek(peekWorker({ state: 'succeeded' }), now), false)
  assert.equal(shouldOfferTerminalPeek(peekWorker({ state: 'failed' }), now), false)
  assert.equal(
    shouldOfferTerminalPeek(
      peekWorker({ state: 'succeeded', lastOutputAtMs: now - 999_999 }),
      now
    ),
    false
  )
})

test('shouldOfferTerminalPeek nunca oferece Terminal para sessão estruturada/sem PTY ou structworker', () => {
  const now = 1_800_000_000_000
  assert.equal(shouldOfferTerminalPeek(peekWorker({ kind: 'session' }), now), false)
  assert.equal(shouldOfferTerminalPeek(peekWorker({ structuredHostOwned: true }), now), false)
  assert.equal(
    shouldOfferTerminalPeek(
      peekWorker({ handle: 'structworker_9822882d-a5b7-47f6-9fcc-ab9d087aa210' }),
      now
    ),
    false
  )
  assert.equal(
    shouldOfferTerminalPeek(
      peekWorker({ terminal: 'STRUCTWORKER_9822882D-A5B7-47F6-9FCC-AB9D087AA210' }),
      now
    ),
    false
  )
  // Worker PTY real (sem handle estruturado) continua oferecendo o botão.
  assert.equal(
    shouldOfferTerminalPeek(peekWorker({ state: 'working', handle: 'terminal-1' }), now),
    true
  )
  assert.equal(
    shouldOfferTerminalPeek(
      peekWorker({ state: 'waiting', permissionBlocked: true, terminal: 'terminal-2' }),
      now
    ),
    true
  )
})

test('isTerminalCapabilityError reconhece a recusa de terminal:read e ignora erro genérico', () => {
  assert.equal(
    isTerminalCapabilityError(new Error('plugin does not have the "terminal:read" capability')),
    true
  )
  assert.equal(
    isTerminalCapabilityError({
      code: 'capability_denied',
      message: 'plugin does not have the "terminal:read" capability'
    }),
    true
  )
  assert.equal(isTerminalCapabilityError(new Error('Nenhum terminal aberto neste workspace.')), false)
  assert.equal(isTerminalCapabilityError('timeout ao ler terminal'), false)
  assert.equal(isTerminalCapabilityError(null), false)
})

test('renderTerminalPeekHtml renderiza loading bilíngue com botões de atualizar e fechar', () => {
  const state: TerminalPeekViewState = {
    workspaceId: 'ws-1',
    hostId: 'local',
    loading: true
  }
  const pt = renderTerminalPeekHtml(state, 'pt-BR')
  assert.ok(pt.includes('<div class="terminal-peek" data-peek-workspace="ws-1">'))
  assert.ok(pt.includes('Carregando saída do terminal…'))
  assert.ok(pt.includes('data-peek-terminal="ws-1"'))
  assert.ok(pt.includes('data-peek-host="local"'))
  assert.ok(pt.includes('data-close-peek="ws-1"'))
  assert.ok(pt.includes('Atualizar'))
  assert.ok(pt.includes('Fechar'))
  assert.equal(pt.includes('data-focus-terminal'), false)
  assert.equal(pt.includes('terminal-peek-out'), false)

  const en = renderTerminalPeekHtml(state, 'en')
  assert.ok(en.includes('Loading terminal output…'))
  assert.ok(en.includes('Refresh'))
  assert.ok(en.includes('Close'))
  assert.equal(en.includes('Carregando saída do terminal…'), false)

  const defaultLocale = renderTerminalPeekHtml({ workspaceId: 'ws-1', loading: true })
  assert.ok(defaultLocale.includes('Carregando saída do terminal…'))
})

test('renderTerminalPeekHtml renderiza sucesso com título, carimbo BRT e botão de foco', () => {
  const state: TerminalPeekViewState = {
    workspaceId: 'ws-1',
    hostId: 'runtime:remote-1',
    result: successResult()
  }
  const html = renderTerminalPeekHtml(state, 'pt-BR')
  assert.ok(html.includes('opencode'))
  assert.ok(html.includes(formatBrasiliaClock(CAPTURED_AT)))
  assert.ok(html.includes('12:04:05 BRT'))
  assert.ok(html.includes('Focar Terminal ↗'))
  assert.ok(html.includes('data-focus-terminal="term-1"'))
  assert.ok(html.includes('data-peek-terminal="ws-1"'))
  assert.ok(html.includes('data-peek-host="runtime:remote-1"'))
  assert.ok(html.includes('data-close-peek="ws-1"'))
  assert.ok(html.includes('<pre class="terminal-peek-out">linha 1\nlinha 2</pre>'))
  assert.equal(html.includes('Saída truncada'), false)
  assert.equal(html.includes('Sem saída recente'), false)

  const en = renderTerminalPeekHtml(state, 'en')
  assert.ok(en.includes('Focus Terminal ↗'))
  assert.ok(en.includes('Refresh'))
  assert.ok(en.includes('Close'))
})

test('renderTerminalPeekHtml usa fallback Terminal, aviso de vazio e aviso de truncado em pt-BR e en', () => {
  const emptyState: TerminalPeekViewState = {
    workspaceId: 'ws-1',
    result: successResult({ terminalTitle: '', lines: [] })
  }
  const emptyPt = renderTerminalPeekHtml(emptyState, 'pt-BR')
  assert.ok(emptyPt.includes('>Terminal<'))
  assert.ok(emptyPt.includes('<pre class="terminal-peek-out"></pre>'))
  assert.ok(emptyPt.includes('Sem saída recente do terminal.'))
  const emptyEn = renderTerminalPeekHtml(emptyState, 'en')
  assert.ok(emptyEn.includes('No recent terminal output.'))

  const truncatedState: TerminalPeekViewState = {
    workspaceId: 'ws-1',
    result: successResult({ truncated: true })
  }
  const truncatedPt = renderTerminalPeekHtml(truncatedState, 'pt-BR')
  assert.ok(truncatedPt.includes('Saída truncada'))
  const truncatedEn = renderTerminalPeekHtml(truncatedState, 'en')
  assert.ok(truncatedEn.includes('Output truncated'))
})

test('renderTerminalPeekHtml exibe estado de erro bilíngue sem pre', () => {
  const state: TerminalPeekViewState = {
    workspaceId: 'ws-1',
    result: {
      ok: false,
      lines: [],
      capturedAtMs: CAPTURED_AT,
      error: 'Nenhum terminal aberto neste workspace.'
    }
  }
  const pt = renderTerminalPeekHtml(state, 'pt-BR')
  assert.ok(pt.includes('Nenhum terminal aberto neste workspace.'))
  assert.equal(pt.includes('terminal-peek-out'), false)
  assert.equal(pt.includes('data-focus-terminal'), false)

  const noMessage = renderTerminalPeekHtml(
    { workspaceId: 'ws-1', result: { ok: false, lines: [], capturedAtMs: CAPTURED_AT } },
    'en'
  )
  assert.ok(noMessage.includes('Could not read the terminal.'))
})

test('renderTerminalPeekHtml mostra recusa de capability como nota limpa (sem erro vermelho)', () => {
  const state: TerminalPeekViewState = {
    workspaceId: 'ws-1',
    result: {
      ok: false,
      lines: [],
      capturedAtMs: CAPTURED_AT,
      capabilityDenied: true,
      error: 'plugin does not have the "terminal:read" capability'
    }
  }
  const pt = renderTerminalPeekHtml(state, 'pt-BR')
  assert.ok(pt.includes('terminal-peek-note terminal-peek-unavailable'))
  assert.ok(pt.includes('permissão terminal:read não concedida'))
  assert.equal(pt.includes('terminal-peek-error'), false)
  assert.equal(pt.includes('plugin does not have'), false)

  const en = renderTerminalPeekHtml(state, 'en')
  assert.ok(en.includes('terminal:read permission not granted'))
  assert.equal(en.includes('terminal-peek-error'), false)
  assert.equal(en.includes('plugin does not have'), false)
})

test('renderTerminalPeekHtml escapa HTML contra XSS em título, linhas, workspace, host e erro', () => {
  const payload = `<script>alert("xss")</script> & 'aspas' > "duplas"`
  const state: TerminalPeekViewState = {
    workspaceId: `ws"><script>alert(1)</script>&'`,
    hostId: `local" onmouseover="alert(1)`,
    result: {
      ok: true,
      terminalId: `term"><img src=x onerror="alert(1)">`,
      terminalTitle: `<img src=x onerror="alert('t')"> & "t"`,
      lines: [payload, `<b>negrito</b> & 'x' "y"`],
      truncated: true,
      capturedAtMs: CAPTURED_AT
    }
  }
  const html = renderTerminalPeekHtml(state, 'pt-BR')
  assert.equal(html.includes('<script>'), false)
  assert.equal(html.includes('<img'), false)
  assert.equal(html.includes('<b>negrito</b>'), false)
  assert.equal(html.includes('onerror="alert'), false)
  assert.ok(
    html.includes(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;aspas&#39; &gt; &quot;duplas&quot;'
    )
  )
  assert.ok(html.includes('&lt;b&gt;negrito&lt;/b&gt; &amp; &#39;x&#39; &quot;y&quot;'))
  assert.ok(
    html.includes(
      'data-peek-workspace="ws&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;&amp;&#39;"'
    )
  )
  assert.ok(html.includes('data-peek-host="local&quot; onmouseover=&quot;alert(1)"'))
  assert.ok(
    html.includes(
      'data-focus-terminal="term&quot;&gt;&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"'
    )
  )
  assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(&#39;t&#39;)&quot;&gt; &amp; &quot;t&quot;'))
  assert.ok(html.includes('Saída truncada'))

  const errorHtml = renderTerminalPeekHtml(
    {
      workspaceId: 'ws-1',
      result: {
        ok: false,
        lines: [],
        capturedAtMs: CAPTURED_AT,
        error: `<script>alert('erro')</script> & "x"`
      }
    },
    'pt-BR'
  )
  assert.equal(errorHtml.includes('<script>'), false)
  assert.ok(errorHtml.includes('&lt;script&gt;alert(&#39;erro&#39;)&lt;/script&gt; &amp; &quot;x&quot;'))
})
