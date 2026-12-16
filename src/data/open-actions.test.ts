// Testes das ações de navegação alinhadas à Host API 1.11: `bot.open`/`workspace.open`
// com `hostId` opcional (sem `chatId`), detecção por feature e fallback do CLI.
import { assert, test } from 'orca/testing'
import { goHomeBack, openBot, openWorkspace, type OpenHost } from './open-actions'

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

const botInput = { botId: 'bot-cur', botName: 'Profile Bot', folder: 'profileBot' }

test('goHomeBack usa commands.run com worktree.history.back quando disponível', async () => {
  const { host, calls } = fakeHost({
    methods: ['commands.run'],
    onCall: () => ({ ran: true })
  })
  const result = await goHomeBack(host, botInput)
  assert.deepEqual(result, { ok: true })
  assert.deepEqual(calls, [
    { method: 'commands.run', params: { action: 'worktree.history.back' } }
  ])
})

test('goHomeBack cai no openBot quando commands.run falha ou não existe', async () => {
  const failed = fakeHost({
    methods: ['commands.run'],
    onCall: () => {
      throw Object.assign(new Error('not permitted'), { code: 'not_permitted' })
    }
  })
  const fromError = await goHomeBack(failed.host, botInput)
  assert.deepEqual(fromError, { ok: false, reason: 'paired_bot_not_openable_yet', fallbackCommand: "orca bot chats --bot 'Profile Bot'", message: "O bot Profile Bot ainda não abre pelo painel; use o comando abaixo." })

  const unavailable = fakeHost({ methods: ['workspace.list', 'workspace.open'], workspaces: [] })
  const result = await goHomeBack(unavailable.host, {
    ...botInput,
    chatId: 'home-1'
  })
  assert.deepEqual(result, { ok: false, reason: 'paired_bot_not_openable_yet', fallbackCommand: "orca bot chats open 'home-1' --bot 'Profile Bot'", message: "O bot Profile Bot ainda não abre pelo painel; use o comando abaixo." })
  assert.equal(unavailable.calls.some((call) => call.method === 'commands.run'), false)
})

test('goHomeBack cai no openBot local quando commands.run retorna sem ran', async () => {
  const { host, calls } = fakeHost({
    methods: ['commands.run', 'workspace.list', 'workspace.open'],
    workspaces: [{ id: 'ws-cur', name: 'Profile Bot', path: 'C:\\Users\\user\\.orca\\bots\\profileBot' }],
    onCall: (method) => {
      if (method === 'commands.run') return {}
      if (method === 'workspace.list') {
        return {
          workspaces: [
            { id: 'ws-cur', name: 'Profile Bot', path: 'C:\\Users\\user\\.orca\\bots\\profileBot' }
          ]
        }
      }
      return { opened: true }
    }
  })
  const result = await goHomeBack(host, botInput)
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'ws-cur' })
  assert.equal(calls[0].method, 'commands.run')
})

test('goHomeBack sem fallback informa erro claro quando não há commands.run', async () => {
  const { host } = fakeHost({ workspaces: [] })
  const result = await goHomeBack(host, undefined)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'history_back_unavailable')
})

test('openBot abre o workspace local correspondente ao bot', async () => {
  const { host, calls } = fakeHost({
    workspaces: [{ id: 'ws-cur', name: 'Profile Bot', path: 'C:\\Users\\user\\.orca\\bots\\profileBot' }]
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
  const result = await openBot(host, { ...botInput, chatId: 'chat-1', hostId: 'ssh:remote' })
  assert.deepEqual(result, { ok: true, opened: 'bot' })
  assert.deepEqual(calls.at(-1), {
    method: 'bot.open',
    params: { botId: 'bot-cur', hostId: 'ssh:remote' }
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
    "orca bot chats open 'chat-9' --bot 'Profile Bot'"
  )
})

test('openBot sem chat devolve o comando de listagem como fallback', async () => {
  const { host } = fakeHost({ workspaces: [] })
  const result = await openBot(host, botInput)
  assert.equal(result.fallbackCommand, "orca bot chats --bot 'Profile Bot'")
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
  assert.equal(result.fallbackCommand, "orca bot chats --bot 'Profile Bot'")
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
  const result = await openWorkspace(host, { workspaceId: 'folder:abc', hostId: 'ssh:remote' })
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'folder:abc' })
  assert.deepEqual(calls.at(-1), {
    method: 'workspace.open',
    params: { workspaceId: 'folder:abc', hostId: 'ssh:remote' }
  })
})

test('openWorkspace pareado sem hostId (Orca antigo) devolve ok:false e worktree activate', async () => {
  const { host } = fakeHost({ workspaces: [] })
  const result = await openWorkspace(host, { workspaceId: 'folder:abc', host: 'ssh:remote' })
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
  const result = await openWorkspace(host, { workspaceId: 'folder:abc', hostId: 'ssh:remote' })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'unavailable')
  assert.equal(result.fallbackCommand, "orca worktree activate --worktree 'folder:abc'")
})

// --- hostId canônico e logging (Host API 1.11) -----------------------------------------

test('openBot remoto não abre workspace local homônimo (hostId difere)', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: [
      { id: 'ws-local', name: 'Profile Bot', path: 'C:\\Users\\user\\.orca\\bots\\profileBot', hostId: 'local' }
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
      { id: 'ws-cur-local', name: 'Profile Bot', path: 'C:\\Users\\user\\.orca\\bots\\profileBot', hostId: 'local' }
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
    workspaces: [{ id: 'ws-bot-110', name: 'Profile Bot', hostId: 'runtime:abc' }]
  })
  const resBot = await openBot(botRemote110.host, { ...botInput, hostId: 'runtime:abc' })
  assert.deepEqual(resBot, { ok: true, opened: 'workspace', workspaceId: 'ws-bot-110' })
  assert.deepEqual(botRemote110.calls.at(-1), {
    method: 'workspace.open',
    params: { workspaceId: 'ws-bot-110' }
  })
})

test('openWorkspace local (hostId ausente ou local) ausente de workspace.list tenta workspace.open direto antes do fallback CLI', async () => {
  const byWorkspaceId = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: []
  })
  const resMissing = await openWorkspace(byWorkspaceId.host, { workspaceId: 'folder:local-1' })
  assert.deepEqual(resMissing, {
    ok: true,
    opened: 'workspace',
    workspaceId: 'folder:local-1'
  })
  assert.deepEqual(byWorkspaceId.calls.at(-1), {
    method: 'workspace.open',
    params: { workspaceId: 'folder:local-1' }
  })

  const byIdentity = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: []
  })
  const resIdentity = await openWorkspace(byIdentity.host, {
    workspaceId: 'folder:local-2',
    identityKey: 'repo-1::/work/ui',
    hostId: 'local'
  })
  assert.deepEqual(resIdentity, {
    ok: true,
    opened: 'workspace',
    workspaceId: 'identity:repo-1::/work/ui'
  })
  assert.deepEqual(byIdentity.calls.at(-1), {
    method: 'workspace.open',
    params: { workspaceId: 'identity:repo-1::/work/ui' }
  })
})

test('openWorkspace local cai no fallback com mensagem local precisa quando workspace.open direto falha', async () => {
  const expectedMessage =
    'Não foi possível localizar/abrir este workspace localmente neste host; use o comando abaixo.'
  const failOpen = (method: string): unknown => {
    if (method === 'workspace.open') {
      throw Object.assign(new Error('workspace sumiu'), { code: 'workspace_not_found' })
    }
    return { workspaces: [] }
  }

  const missingHostId = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: [],
    onCall: failOpen
  })
  const resMissing = await openWorkspace(missingHostId.host, { workspaceId: 'folder:local-1' })
  assert.equal(resMissing.ok, false)
  assert.equal(resMissing.message, expectedMessage)
  assert.equal(resMissing.message?.includes('host pareado'), false)

  const explicitLocal = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: [],
    onCall: failOpen
  })
  const resLocal = await openWorkspace(explicitLocal.host, {
    workspaceId: 'folder:local-2',
    hostId: 'local'
  })
  assert.equal(resLocal.ok, false)
  assert.equal(resLocal.message, expectedMessage)
  assert.equal(resLocal.message?.includes('host pareado'), false)
})

test('openWorkspace normaliza refs/heads/ ao comparar branch', async () => {
  const rowWithRefs = fakeHost({
    workspaces: [{ id: 'ws-1', name: 'ui', branch: 'refs/heads/fix/login', hostId: 'local' }]
  })
  const fromRefs = await openWorkspace(rowWithRefs.host, {
    workspaceId: 'desconhecido',
    branch: 'fix/login'
  })
  assert.deepEqual(fromRefs, { ok: true, opened: 'workspace', workspaceId: 'ws-1' })

  const rowClean = fakeHost({
    workspaces: [{ id: 'ws-2', name: 'ui', branch: 'fix/login', hostId: 'local' }]
  })
  const toRefs = await openWorkspace(rowClean.host, {
    workspaceId: 'desconhecido',
    branch: 'refs/heads/fix/login'
  })
  assert.deepEqual(toRefs, { ok: true, opened: 'workspace', workspaceId: 'ws-2' })
})

test('openWorkspace casa identityKey com ou sem prefixo identity:', async () => {
  const rowPrefixed = fakeHost({
    workspaces: [{ id: 'identity:repo-1::/work/ui', name: 'ui', hostId: 'local' }]
  })
  const unprefixedInput = await openWorkspace(rowPrefixed.host, {
    workspaceId: 'id:outro',
    identityKey: 'repo-1::/work/ui'
  })
  assert.equal(unprefixedInput.ok, true)
  assert.equal(unprefixedInput.workspaceId, 'identity:repo-1::/work/ui')

  const rowPlain = fakeHost({
    workspaces: [{ id: 'repo-1::/work/ui', name: 'ui', hostId: 'local' }]
  })
  const prefixedInput = await openWorkspace(rowPlain.host, {
    workspaceId: 'id:outro',
    identityKey: 'identity:repo-1::/work/ui'
  })
  assert.equal(prefixedInput.ok, true)
  assert.equal(prefixedInput.workspaceId, 'repo-1::/work/ui')
})
