// Testes do Peek de Terminal ao Vivo (worker): sanitização ANSI, resolução de workspace
// com respeito a hostId, escolha de terminal, clamp de maxLines e foco com fallback.
import { assert, test } from 'orca/testing'
import type { OpenHost, WorkspaceRow } from './open-actions'
import {
  focusWorkerTerminal,
  peekWorkerTerminal,
  sanitizeTerminalLines,
  stripAnsi
} from './terminal-peek'

interface Call {
  method: string
  params: unknown
}

function fakeHost(
  options: {
    methods?: string[]
    workspaces?: WorkspaceRow[]
    terminals?: unknown
    readResult?: unknown
    focusResult?: unknown
    onCall?: (method: string, params: unknown) => unknown
  } = {}
): { host: OpenHost; calls: Call[] } {
  const methods = new Set(
    options.methods ?? ['workspace.list', 'terminal.list', 'terminal.read', 'terminal.focus']
  )
  const calls: Call[] = []
  const host: OpenHost = {
    has: (method) => methods.has(method),
    call: async (method, params) => {
      calls.push({ method, params })
      if (options.onCall) {
        const overridden = options.onCall(method, params)
        if (overridden !== undefined) return overridden
      }
      if (method === 'workspace.list') return { workspaces: options.workspaces ?? [] }
      if (method === 'terminal.list') return options.terminals ?? { terminals: [] }
      if (method === 'terminal.read') return options.readResult ?? { lines: [], truncated: false }
      if (method === 'terminal.focus') return options.focusResult ?? { focused: true }
      return {}
    }
  }
  return { host, calls }
}

const fixedNow = () => 1_800_000_000_000

test('stripAnsi remove CSI, OSC, escapes curtos e controles C0/C1', () => {
  assert.equal(stripAnsi('\x1b[31mvermelho\x1b[0m'), 'vermelho')
  assert.equal(stripAnsi('\x1b[1;32;40mok\x1b[?25l'), 'ok')
  assert.equal(stripAnsi('\x1b[38;5;208mlaranja\x1b[0m'), 'laranja')
  assert.equal(stripAnsi('\x1b]0;título da aba\x07saída'), 'saída')
  assert.equal(stripAnsi('\x1b]0;título\x1b\\saída'), 'saída')
  assert.equal(stripAnsi('\x1bMtexto\x1b\\'), 'texto')
  assert.equal(stripAnsi('a\x00b\x07c\x08d\x0be\x0cf\x1fg\x7fh\x80i\x9fj'), 'abcdefghij')
  assert.equal(stripAnsi('a\r\nb\rc'), 'a\nb\nc')
})

test('sanitizeTerminalLines aplica stripAnsi e trunca linhas acima de 400 caracteres', () => {
  const long = 'x'.repeat(450)
  const lines = sanitizeTerminalLines(['\x1b[32mok\x1b[0m', long])
  assert.equal(lines[0], 'ok')
  assert.equal(lines[1].length, 400)
  assert.ok(lines[1].endsWith('…'))
  assert.equal(lines[1].slice(0, 399), 'x'.repeat(399))

  const custom = sanitizeTerminalLines(['abcdefghij'], 6)
  assert.equal(custom[0], 'abcde…')
  assert.equal(custom[0].length, 6)
})

test('peekWorkerTerminal devolve erro amigável quando workspace não é informado', async () => {
  const { host, calls } = fakeHost()
  const result = await peekWorkerTerminal(host, { workspaceId: '   ' }, fixedNow)
  assert.deepEqual(result, {
    ok: false,
    lines: [],
    capturedAtMs: 1_800_000_000_000,
    error: 'Workspace não informado.'
  })
  assert.equal(calls.length, 0)
})

test('peekWorkerTerminal devolve erro amigável quando terminal.list ou terminal.read não existem', async () => {
  const noList = fakeHost({ methods: ['workspace.list', 'terminal.read'] })
  const resList = await peekWorkerTerminal(noList.host, { workspaceId: 'ws-1' }, fixedNow)
  assert.deepEqual(resList, {
    ok: false,
    lines: [],
    capturedAtMs: 1_800_000_000_000,
    capabilityDenied: true,
    error: 'Leitura de terminal indisponível neste Orca.'
  })
  assert.equal(noList.calls.length, 0)

  const noRead = fakeHost({ methods: ['workspace.list', 'terminal.list'] })
  const resRead = await peekWorkerTerminal(noRead.host, { workspaceId: 'ws-1' }, fixedNow)
  assert.deepEqual(resRead, {
    ok: false,
    lines: [],
    capturedAtMs: 1_800_000_000_000,
    capabilityDenied: true,
    error: 'Leitura de terminal indisponível neste Orca.'
  })
  assert.equal(noRead.calls.length, 0)
})

test('peekWorkerTerminal trata recusa de terminal:read com mensagem limpa e marca capabilityDenied', async () => {
  const { host } = fakeHost({
    terminals: { terminals: [{ id: 'term-1', title: 'opencode', isActive: true }] },
    onCall: (method) => {
      if (method !== 'terminal.read') return undefined
      const error = new Error('plugin does not have the "terminal:read" capability') as Error & {
        code: string
      }
      error.code = 'capability_denied'
      throw error
    }
  })
  const result = await peekWorkerTerminal(host, { workspaceId: 'ws-1' }, fixedNow)
  assert.equal(result.ok, false)
  assert.equal(result.capabilityDenied, true)
  assert.equal(result.error, 'Leitura de terminal indisponível neste Orca.')
  assert.equal(/plugin does not have|capability_denied/i.test(result.error ?? ''), false)
  assert.deepEqual(result.lines, [])
})

test('peekWorkerTerminal lê terminal PTY real quando o host concede terminal:read', async () => {
  const { host, calls } = fakeHost({
    terminals: {
      terminals: [
        { id: 'term-worker', title: 'opencode worker', isActive: true },
        { id: 'term-bash', title: 'bash' }
      ]
    },
    readResult: { lines: ['\x1b[32mPRONTO\x1b[0m', 'linha 2'], truncated: false }
  })
  const result = await peekWorkerTerminal(host, { workspaceId: 'ws-1' }, fixedNow)
  assert.equal(result.ok, true)
  assert.equal(result.capabilityDenied, undefined)
  assert.equal(result.terminalId, 'term-worker')
  assert.deepEqual(result.lines, ['PRONTO', 'linha 2'])
  assert.deepEqual(calls.at(-1), {
    method: 'terminal.read',
    params: { terminalId: 'term-worker', maxLines: 35 }
  })
})

test('peekWorkerTerminal informa quando não há terminal aberto no workspace', async () => {
  const { host, calls } = fakeHost({ terminals: { terminals: [] } })
  const result = await peekWorkerTerminal(host, { workspaceId: 'ws-1' }, fixedNow)
  assert.deepEqual(result, {
    ok: false,
    lines: [],
    capturedAtMs: 1_800_000_000_000,
    error: 'Nenhum terminal aberto neste workspace.'
  })
  assert.equal(calls.some((call) => call.method === 'terminal.read'), false)
})

test('peekWorkerTerminal prioriza terminal de agente/worker e, sem ele, escolhe o último', async () => {
  const agentLast = fakeHost({
    terminals: {
      terminals: [
        { id: 'shell-1', title: 'bash' },
        { id: 'agent-1', title: 'opencode worker' }
      ]
    },
    readResult: { lines: ['saída'], truncated: false }
  })
  const resLast = await peekWorkerTerminal(agentLast.host, { workspaceId: 'ws-1' }, fixedNow)
  assert.equal(resLast.ok, true)
  assert.equal(resLast.terminalId, 'agent-1')
  assert.equal(resLast.terminalTitle, 'opencode worker')
  assert.deepEqual(resLast.lines, ['saída'])
  assert.equal(resLast.truncated, false)
  assert.deepEqual(agentLast.calls.at(-1), {
    method: 'terminal.read',
    params: { terminalId: 'agent-1', maxLines: 35 }
  })

  const agentFirst = fakeHost({
    terminals: {
      terminals: [
        { id: 'agent-1', title: 'Claude Code' },
        { id: 'shell-1', title: 'zsh' }
      ]
    },
    readResult: { lines: ['ok'] }
  })
  const resFirst = await peekWorkerTerminal(agentFirst.host, { workspaceId: 'ws-1' }, fixedNow)
  assert.equal(resFirst.terminalId, 'agent-1')

  const shells = fakeHost({
    terminals: {
      terminals: [
        { id: 'shell-1', title: 'bash' },
        { id: 'shell-2', title: 'zsh' }
      ]
    },
    readResult: { lines: ['ok'] }
  })
  const resShells = await peekWorkerTerminal(shells.host, { workspaceId: 'ws-1' }, fixedNow)
  assert.equal(resShells.terminalId, 'shell-2')

  const active = fakeHost({
    terminals: {
      terminals: [
        { id: 'term-1', title: 'bash', isActive: true },
        { id: 'term-2', title: 'zsh' }
      ]
    },
    readResult: { lines: ['ok'] }
  })
  const resActive = await peekWorkerTerminal(active.host, { workspaceId: 'ws-1' }, fixedNow)
  assert.equal(resActive.terminalId, 'term-1')

  const directArray = fakeHost({
    terminals: [{ id: 'only', title: 'codex' }],
    readResult: { lines: ['ok'] }
  })
  const resArray = await peekWorkerTerminal(directArray.host, { workspaceId: 'ws-1' }, fixedNow)
  assert.equal(resArray.terminalId, 'only')
})

test('peekWorkerTerminal resolve workspace por identityKey e usa o id canônico', async () => {
  const { host, calls } = fakeHost({
    workspaces: [
      { id: 'ws-local-other', identityKey: 'other', hostId: 'local' },
      { id: 'ws-target', identityKey: 'repo-1::/work/ui', hostId: 'local' }
    ],
    terminals: { terminals: [{ id: 't-1', title: 'opencode' }] },
    readResult: { lines: ['ok'] }
  })
  const result = await peekWorkerTerminal(
    host,
    { workspaceId: 'identity:repo-1::/work/ui', hostId: 'local' },
    fixedNow
  )
  assert.equal(result.ok, true)
  assert.deepEqual(calls.find((call) => call.method === 'terminal.list'), {
    method: 'terminal.list',
    params: { workspaceId: 'ws-target' }
  })
})

test('peekWorkerTerminal recusa cross-host silencioso quando hostId diverge', async () => {
  const mismatch = fakeHost({
    workspaces: [{ id: 'ws-1', hostId: 'local' }],
    terminals: { terminals: [{ id: 't-1', title: 'opencode' }] },
    readResult: { lines: ['segredo'] }
  })
  const resMismatch = await peekWorkerTerminal(
    mismatch.host,
    { workspaceId: 'ws-1', hostId: 'runtime:remote-1' },
    fixedNow
  )
  assert.equal(resMismatch.ok, false)
  assert.equal(resMismatch.lines.length, 0)
  assert.match(resMismatch.error ?? '', /host/i)
  assert.equal(mismatch.calls.some((call) => call.method === 'terminal.list'), false)
  assert.equal(mismatch.calls.some((call) => call.method === 'terminal.read'), false)

  const missingRemote = fakeHost({
    workspaces: [{ id: 'ws-local', hostId: 'local' }],
    terminals: { terminals: [{ id: 't-1', title: 'opencode' }] }
  })
  const resMissing = await peekWorkerTerminal(
    missingRemote.host,
    { workspaceId: 'ws-remote', hostId: 'runtime:remote-1' },
    fixedNow
  )
  assert.equal(resMissing.ok, false)
  assert.match(resMissing.error ?? '', /host/i)
  assert.equal(missingRemote.calls.some((call) => call.method === 'terminal.list'), false)

  const localVsRemote = fakeHost({
    workspaces: [{ id: 'ws-1', hostId: 'runtime:remote-1' }],
    terminals: { terminals: [{ id: 't-1', title: 'opencode' }] }
  })
  const resLocal = await peekWorkerTerminal(
    localVsRemote.host,
    { workspaceId: 'ws-1', hostId: 'local' },
    fixedNow
  )
  assert.equal(resLocal.ok, false)
  assert.equal(localVsRemote.calls.some((call) => call.method === 'terminal.list'), false)
})

test('peekWorkerTerminal aceita workspace remoto quando hostId confere', async () => {
  const { host, calls } = fakeHost({
    workspaces: [{ id: 'ws-remote', identityKey: 'remote::/repo', hostId: 'runtime:remote-1' }],
    terminals: { terminals: [{ id: 't-remote', title: 'codex' }] },
    readResult: { lines: ['remoto'] }
  })
  const result = await peekWorkerTerminal(
    host,
    { workspaceId: 'remote::/repo', hostId: 'runtime:remote-1' },
    fixedNow
  )
  assert.equal(result.ok, true)
  assert.deepEqual(result.lines, ['remoto'])
  assert.deepEqual(calls.find((call) => call.method === 'terminal.list'), {
    method: 'terminal.list',
    params: { workspaceId: 'ws-remote' }
  })
})

test('peekWorkerTerminal faz clamp de maxLines entre 5 e 100 com default 35', async () => {
  const cases: { input?: number; expected: number }[] = [
    { input: undefined, expected: 35 },
    { input: Number.NaN, expected: 35 },
    { input: 1, expected: 5 },
    { input: -20, expected: 5 },
    { input: 42, expected: 42 },
    { input: 500, expected: 100 }
  ]
  for (const { input, expected } of cases) {
    const { host, calls } = fakeHost({
      terminals: { terminals: [{ id: 't-1', title: 'opencode' }] },
      readResult: { lines: ['ok'], truncated: false }
    })
    const result = await peekWorkerTerminal(
      host,
      { workspaceId: 'ws-1', ...(input === undefined ? {} : { maxLines: input }) },
      fixedNow
    )
    assert.equal(result.ok, true)
    assert.deepEqual(calls.at(-1), {
      method: 'terminal.read',
      params: { terminalId: 't-1', maxLines: expected }
    })
  }
})

test('peekWorkerTerminal sanitiza linhas e aplica limite de 400 caracteres', async () => {
  const { host } = fakeHost({
    terminals: { terminals: [{ id: 't-1', title: 'opencode' }] },
    readResult: {
      lines: ['\x1b[31merro\x1b[0m', 'y'.repeat(500), 'controle\x07aqui'],
      truncated: true
    }
  })
  const result = await peekWorkerTerminal(host, { workspaceId: 'ws-1' }, fixedNow)
  assert.equal(result.ok, true)
  assert.deepEqual(result.lines.slice(0, 2), ['erro', `${'y'.repeat(399)}…`])
  assert.equal(result.lines[1].length, 400)
  assert.equal(result.lines[2], 'controleaqui')
  assert.equal(result.truncated, true)
})

test('peekWorkerTerminal divide texto corrido, pega as últimas maxLines e marca truncated', async () => {
  const { host } = fakeHost({
    terminals: { terminals: [{ id: 't-1', title: 'opencode' }] },
    readResult: { text: 'l1\nl2\nl3\nl4\nl5\nl6\nl7' }
  })
  const result = await peekWorkerTerminal(host, { workspaceId: 'ws-1', maxLines: 5 }, fixedNow)
  assert.equal(result.ok, true)
  assert.deepEqual(result.lines, ['l3', 'l4', 'l5', 'l6', 'l7'])
  assert.equal(result.truncated, true)
})

test('peekWorkerTerminal aceita string direta, content, output e array direto de terminais', async () => {
  const directString = fakeHost({
    terminals: [{ id: 't-1', title: 'opencode' }],
    readResult: 'a\nb'
  })
  const resString = await peekWorkerTerminal(directString.host, { workspaceId: 'ws-1' }, fixedNow)
  assert.deepEqual(resString.lines, ['a', 'b'])
  assert.equal(resString.truncated, false)

  const content = fakeHost({
    terminals: { terminals: [{ id: 't-1', title: 'opencode' }] },
    readResult: { content: 'c1\nc2' }
  })
  const resContent = await peekWorkerTerminal(content.host, { workspaceId: 'ws-1' }, fixedNow)
  assert.deepEqual(resContent.lines, ['c1', 'c2'])

  const output = fakeHost({
    terminals: { terminals: [{ id: 't-1', title: 'opencode' }] },
    readResult: { output: 'o1\no2', truncated: true }
  })
  const resOutput = await peekWorkerTerminal(output.host, { workspaceId: 'ws-1' }, fixedNow)
  assert.deepEqual(resOutput.lines, ['o1', 'o2'])
  assert.equal(resOutput.truncated, true)
})

test('peekWorkerTerminal captura exceções da Host API sem lançar', async () => {
  const listError = fakeHost({
    onCall: (method) => {
      if (method === 'terminal.list') throw new Error('lista quebrou')
      return undefined
    }
  })
  const resList = await peekWorkerTerminal(listError.host, { workspaceId: 'ws-1' }, fixedNow)
  assert.equal(resList.ok, false)
  assert.deepEqual(resList.lines, [])
  assert.equal(resList.capturedAtMs, 1_800_000_000_000)
  assert.match(resList.error ?? '', /lista quebrou/)

  const readError = fakeHost({
    terminals: { terminals: [{ id: 't-1', title: 'opencode' }] },
    onCall: (method) => {
      if (method === 'terminal.read') throw new Error('leitura quebrou')
      return undefined
    }
  })
  const resRead = await peekWorkerTerminal(readError.host, { workspaceId: 'ws-1' }, fixedNow)
  assert.equal(resRead.ok, false)
  assert.match(resRead.error ?? '', /leitura quebrou/)

  const workspaceError = fakeHost({
    workspaces: [],
    terminals: { terminals: [{ id: 't-1', title: 'opencode' }] },
    readResult: { lines: ['ok'] },
    onCall: (method) => {
      if (method === 'workspace.list') throw new Error('workspace list quebrou')
      return undefined
    }
  })
  const resWs = await peekWorkerTerminal(workspaceError.host, { workspaceId: 'ws-1' }, fixedNow)
  assert.equal(resWs.ok, true)
  assert.deepEqual(resWs.lines, ['ok'])
})

test('focusWorkerTerminal foca com sucesso, recusa, captura exceção e valida entrada', async () => {
  const okHost = fakeHost({ focusResult: { focused: true } })
  const okRes = await focusWorkerTerminal(okHost.host, { terminalId: '  term-1  ' })
  assert.deepEqual(okRes, { ok: true, focused: true })
  assert.deepEqual(okHost.calls, [
    { method: 'terminal.focus', params: { terminalId: 'term-1' } }
  ])

  const refusedHost = fakeHost({ focusResult: { focused: false } })
  const refused = await focusWorkerTerminal(refusedHost.host, { terminalId: 'term-1' })
  assert.deepEqual(refused, {
    ok: false,
    focused: false,
    error: 'Não foi possível focar o terminal.'
  })

  const errorHost = fakeHost({
    onCall: (method) => {
      if (method === 'terminal.focus') throw new Error('foco quebrou')
      return undefined
    }
  })
  const failed = await focusWorkerTerminal(errorHost.host, { terminalId: 'term-1' })
  assert.equal(failed.ok, false)
  assert.equal(failed.focused, false)
  assert.match(failed.error ?? '', /foco quebrou/)

  const missing = fakeHost({ methods: [] })
  const unavailable = await focusWorkerTerminal(missing.host, { terminalId: 'term-1' })
  assert.deepEqual(unavailable, {
    ok: false,
    focused: false,
    error: 'Foco de terminal indisponível neste Orca.'
  })
  assert.equal(missing.calls.length, 0)

  const empty = fakeHost({ methods: ['terminal.focus'] })
  const emptyRes = await focusWorkerTerminal(empty.host, { terminalId: '   ' })
  assert.deepEqual(emptyRes, {
    ok: false,
    focused: false,
    error: 'Terminal não informado.'
  })
  assert.equal(empty.calls.length, 0)
})
