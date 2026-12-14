// Testes das ações de navegação alinhadas à Host API 1.11: `bot.open`/`workspace.open`
// com `hostId` opcional (sem `chatId`), detecção por feature e fallback do CLI.
import { assert, test } from 'orca/testing'
import { openBot, openWorkspace, type OpenHost } from './open-actions'

interface Call {
  method: string
  params: unknown
}

function fakeHost(options: {
  methods?: string[]
  workspaces?: { id: string; name?: string; path?: string; branch?: string | null; hostId?: string | null }[]
  onCall?: (method: string, params: unknown) => unknown
}): { host: OpenHost; calls: Call[] } {
  const methods = new Set(options.methods ?? ['workspace.list', 'workspace.open'])
  const calls: Call[] = []
  const host: OpenHost = {
    has: (method) => methods.has(method),
    call: async (method, params) => {
      calls.push({ method, params })
      if (options.onCall) return options.onCall(method, params)
      if (method === 'workspace.list') return { workspaces: options.workspaces ?? [] }
      if (method === 'workspace.open') return { opened: true }
      if (method === 'bot.open') return { opened: true }
      return {}
    }
  }
  return { host, calls }
}

const botInput = { botId: 'bot-cur', botName: 'Currículo', folder: 'curriculo' }

test('openBot abre o workspace local correspondente ao bot', async () => {
  const { host, calls } = fakeHost({
    workspaces: [{ id: 'ws-cur', name: 'Currículo', path: 'C:\\Users\\athos\\.orca\\bots\\curriculo' }]
  })
  const result = await openBot(host, botInput)
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'ws-cur' })
  assert.deepEqual(calls.at(-1), { method: 'workspace.open', params: { workspaceId: 'ws-cur' } })
})

test('openBot usa bot.open com hostId (sem chatId) para bot pareado', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: []
  })
  const result = await openBot(host, { ...botInput, chatId: 'chat-1', hostId: 'ssh:xeon' })
  assert.deepEqual(result, { ok: true, opened: 'bot' })
  assert.deepEqual(calls.at(-1), {
    method: 'bot.open',
    params: { botId: 'bot-cur', hostId: 'ssh:xeon' }
  })
})

test('openBot local sem hostId chama bot.open só com botId quando não há workspace listado', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: []
  })
  const result = await openBot(host, botInput)
  assert.deepEqual(result, { ok: true, opened: 'bot' })
  assert.deepEqual(calls.at(-1), { method: 'bot.open', params: { botId: 'bot-cur' } })
})

test('openBot pareado devolve ok:false e comando de fallback concreto', async () => {
  const { host } = fakeHost({ workspaces: [] })
  const result = await openBot(host, { ...botInput, chatId: 'chat-9' })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'paired_bot_not_openable_yet')
  assert.equal(
    result.fallbackCommand,
    "orca bot chats open 'chat-9' --bot 'Currículo'"
  )
})

test('openBot sem chat devolve o comando de listagem como fallback', async () => {
  const { host } = fakeHost({ workspaces: [] })
  const result = await openBot(host, botInput)
  assert.equal(result.fallbackCommand, "orca bot chats --bot 'Currículo'")
})

test('openBot cai no fallback quando bot.open falha', async () => {
  const { host } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: [],
    onCall: (method) => {
      if (method === 'bot.open') throw Object.assign(new Error('boom'), { code: 'bot_not_found' })
      return { workspaces: [] }
    }
  })
  const result = await openBot(host, botInput)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'action_failed')
  assert.equal(result.fallbackCommand, "orca bot chats --bot 'Currículo'")
})

test('openWorkspace abre por id local', async () => {
  const { host, calls } = fakeHost({
    workspaces: [{ id: 'wt-1', name: 'feat/ui', branch: 'feat/ui', hostId: 'local' }]
  })
  const result = await openWorkspace(host, { workspaceId: 'wt-1' })
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'wt-1' })
  assert.equal(calls.at(-1)?.method, 'workspace.open')
})

test('openWorkspace casa por identityKey e por branch', async () => {
  const byIdentity = fakeHost({
    workspaces: [{ id: 'repo-1::/work/ui', name: 'ui', branch: 'feat/ui', hostId: 'local' }]
  })
  const identity = await openWorkspace(byIdentity.host, {
    workspaceId: 'id:repo-1::/work/ui',
    identityKey: 'repo-1::/work/ui'
  })
  assert.equal(identity.ok, true)

  const byBranch = fakeHost({
    workspaces: [{ id: 'ws-b', name: 'ui', branch: 'fix/login', hostId: 'local' }]
  })
  const branch = await openWorkspace(byBranch.host, {
    workspaceId: 'desconhecido',
    branch: 'fix/login'
  })
  assert.equal(branch.ok, true)
  assert.equal(branch.workspaceId, 'ws-b')
})

test('openWorkspace pareado ausente de workspace.list abre com workspaceId + hostId na Host API 1.11+', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: []
  })
  const result = await openWorkspace(host, { workspaceId: 'folder:abc', hostId: 'ssh:xeon' })
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'folder:abc' })
  assert.deepEqual(calls.at(-1), {
    method: 'workspace.open',
    params: { workspaceId: 'folder:abc', hostId: 'ssh:xeon' }
  })
})

test('openWorkspace pareado sem hostId (Orca antigo) devolve ok:false e worktree activate', async () => {
  const { host } = fakeHost({ workspaces: [] })
  const result = await openWorkspace(host, { workspaceId: 'folder:abc', host: 'ssh:xeon' })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'paired_workspace_not_openable_yet')
  assert.equal(result.fallbackCommand, "orca worktree activate --worktree 'folder:abc'")
})

test('openWorkspace sem workspace.open nem bot.open na Host API devolve fallback', async () => {
  const { host } = fakeHost({ methods: ['workspace.list'], workspaces: [] })
  const result = await openWorkspace(host, { workspaceId: 'wt-1', identityKey: 'repo-1::/w' })
  assert.equal(result.ok, false)
  assert.equal(result.fallbackCommand, "orca worktree activate --worktree 'identity:repo-1::/w'")
})

test('openWorkspace cai no fallback quando workspace.open falha em Orca antigo', async () => {
  const { host } = fakeHost({
    workspaces: [{ id: 'wt-1', name: 'feat/ui', branch: 'feat/ui', hostId: 'local' }],
    onCall: (method) => {
      if (method === 'workspace.open') {
        throw Object.assign(new Error('sem workspace'), { code: 'workspace_not_found' })
      }
      return { workspaces: [{ id: 'wt-1', name: 'feat/ui', branch: 'feat/ui', hostId: 'local' }] }
    }
  })
  const result = await openWorkspace(host, { workspaceId: 'wt-1' })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'action_failed')
  assert.equal(result.fallbackCommand, "orca worktree activate --worktree 'id:wt-1'")
})

test('openWorkspace pareado mapeia host_not_found para unavailable', async () => {
  const { host } = fakeHost({
    workspaces: [],
    onCall: (method) => {
      if (method === 'workspace.open') {
        throw Object.assign(new Error('host sumiu'), { code: 'host_not_found' })
      }
      return { workspaces: [] }
    }
  })
  const result = await openWorkspace(host, { workspaceId: 'folder:abc', hostId: 'ssh:xeon' })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'unavailable')
  assert.equal(result.fallbackCommand, "orca worktree activate --worktree 'folder:abc'")
})

// --- hostId canônico e logging (Host API 1.11) -----------------------------------------

test('openBot remoto não abre workspace local homônimo (hostId difere)', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: [
      { id: 'ws-local', name: 'Currículo', path: 'C:\\Users\\athos\\.orca\\bots\\curriculo', hostId: 'local' }
    ]
  })
  const result = await openBot(host, { ...botInput, hostId: 'runtime:abc' })
  assert.deepEqual(result, { ok: true, opened: 'bot' })
  assert.equal(calls.some((call) => call.method === 'workspace.open'), false)
  assert.deepEqual(calls.at(-1), {
    method: 'bot.open',
    params: { botId: 'bot-cur', hostId: 'runtime:abc' }
  })
})

test('openWorkspace com hostId runtime chama workspace.open com o hostId na Host API 1.11+', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: []
  })
  const result = await openWorkspace(host, { workspaceId: 'folder:abc', hostId: 'runtime:abc' })
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'folder:abc' })
  assert.deepEqual(calls.at(-1), {
    method: 'workspace.open',
    params: { workspaceId: 'folder:abc', hostId: 'runtime:abc' }
  })
})

test('openBot loga a falha de bot.open com código e identificadores', async () => {
  const lines: string[] = []
  const { host } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: [],
    onCall: (method) => {
      if (method === 'bot.open') {
        throw Object.assign(new Error('bot sumiu'), { code: 'bot_not_found' })
      }
      return { workspaces: [] }
    }
  })
  await openBot(host, { ...botInput, hostId: 'runtime:abc' }, (line) => lines.push(line))
  assert.equal(lines.length, 1)
  assert.match(lines[0], /bot\.open/)
  assert.match(lines[0], /botId=bot-cur/)
  assert.match(lines[0], /hostId=runtime:abc/)
  assert.match(lines[0], /code=bot_not_found/)
  assert.match(lines[0], /bot sumiu/)
})

test('openWorkspace loga a falha de workspace.open', async () => {
  const lines: string[] = []
  const { host } = fakeHost({
    workspaces: [{ id: 'wt-1', name: 'feat/ui', hostId: 'runtime:abc' }],
    onCall: (method) => {
      if (method === 'workspace.open') {
        throw Object.assign(new Error('sem workspace'), { code: 'workspace_not_found' })
      }
      return { workspaces: [{ id: 'wt-1', name: 'feat/ui', hostId: 'runtime:abc' }] }
    }
  })
  await openWorkspace(host, { workspaceId: 'wt-1' }, (line) => lines.push(line))
  assert.equal(lines.length, 1)
  assert.match(lines[0], /workspace\.open/)
  assert.match(lines[0], /workspaceId=wt-1/)
  assert.match(lines[0], /code=workspace_not_found/)
  assert.match(lines[0], /sem workspace/)
})

test('openWorkspace com hostId local chama workspace.open apenas com { workspaceId } mesmo com bot.open', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: [{ id: 'wt-local', name: 'feat/local', branch: 'feat/local', hostId: 'local' }]
  })
  const result = await openWorkspace(host, { workspaceId: 'wt-local', hostId: 'local' })
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'wt-local' })
  assert.deepEqual(calls.at(-1), {
    method: 'workspace.open',
    params: { workspaceId: 'wt-local' }
  })
})

test('openBot com hostId local chama workspace.open apenas com { workspaceId }, sem hostId', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: [
      { id: 'ws-cur-local', name: 'Currículo', path: 'C:\\Users\\athos\\.orca\\bots\\curriculo', hostId: 'local' }
    ]
  })
  const result = await openBot(host, { ...botInput, hostId: 'local' })
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'ws-cur-local' })
  assert.deepEqual(calls.at(-1), {
    method: 'workspace.open',
    params: { workspaceId: 'ws-cur-local' }
  })
})

test('Host API 1.10 (!host.has("bot.open")): openWorkspace e openBot nunca enviam hostId em workspace.open', async () => {
  const wsLocal = fakeHost({
    methods: ['workspace.list', 'workspace.open'],
    workspaces: [{ id: 'wt-110', name: 'feat/110', hostId: 'local' }]
  })
  const resLocal = await openWorkspace(wsLocal.host, { workspaceId: 'wt-110', hostId: 'local' })
  assert.deepEqual(resLocal, { ok: true, opened: 'workspace', workspaceId: 'wt-110' })
  assert.deepEqual(wsLocal.calls.at(-1), {
    method: 'workspace.open',
    params: { workspaceId: 'wt-110' }
  })

  const wsRemote = fakeHost({
    methods: ['workspace.list', 'workspace.open'],
    workspaces: [{ id: 'wt-rem-110', name: 'feat/rem', hostId: 'runtime:abc' }]
  })
  const resRemote = await openWorkspace(wsRemote.host, { workspaceId: 'wt-rem-110', hostId: 'runtime:abc' })
  assert.deepEqual(resRemote, { ok: true, opened: 'workspace', workspaceId: 'wt-rem-110' })
  assert.deepEqual(wsRemote.calls.at(-1), {
    method: 'workspace.open',
    params: { workspaceId: 'wt-rem-110' }
  })

  const botRemote110 = fakeHost({
    methods: ['workspace.list', 'workspace.open'],
    workspaces: [{ id: 'ws-bot-110', name: 'Currículo', hostId: 'runtime:abc' }]
  })
  const resBot = await openBot(botRemote110.host, { ...botInput, hostId: 'runtime:abc' })
  assert.deepEqual(resBot, { ok: true, opened: 'workspace', workspaceId: 'ws-bot-110' })
  assert.deepEqual(botRemote110.calls.at(-1), {
    method: 'workspace.open',
    params: { workspaceId: 'ws-bot-110' }
  })
})

test('openWorkspace local (hostId ausente ou local) não encontrado em workspace.list exibe mensagem local precisa', async () => {
  const expectedMessage =
    'Não foi possível localizar/abrir este workspace localmente neste host; use o comando abaixo.'

  const missingHostId = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: []
  })
  const resMissing = await openWorkspace(missingHostId.host, { workspaceId: 'folder:local-1' })
  assert.equal(resMissing.ok, false)
  assert.equal(resMissing.message, expectedMessage)
  assert.equal(resMissing.message?.includes('host pareado'), false)

  const explicitLocal = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: []
  })
  const resLocal = await openWorkspace(explicitLocal.host, {
    workspaceId: 'folder:local-2',
    hostId: 'local'
  })
  assert.equal(resLocal.ok, false)
  assert.equal(resLocal.message, expectedMessage)
  assert.equal(resLocal.message?.includes('host pareado'), false)
})
