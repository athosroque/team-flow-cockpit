// Testes das ações de navegação alinhadas à Host API 1.11: `bot.open`/`workspace.open`
// com `hostId` opcional (sem `chatId`), detecção por feature e fallback do CLI.
import { assert, test } from 'orca/testing'
import {
  botFallback,
  goHomeBack,
  matchesBotWorkspace,
  openBot,
  openWorkspace,
  workspaceFallback,
  type OpenHost
} from './open-actions'

interface Call {
  method: string
  params: unknown
}

function fakeHost(options: {
  methods?: string[]
  workspaces?: {
    id: string
    name?: string
    path?: string
    kind?: string | null
    branch?: string | null
    hostId?: string | null
  }[]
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
  assert.deepEqual(fromError, { ok: false, reason: 'paired_bot_not_openable_yet', fallbackCommand: botFallback(botInput, process.platform), message: "O bot Profile Bot ainda não abre pelo painel; use o comando abaixo." })

  const unavailable = fakeHost({ methods: ['workspace.list', 'workspace.open'], workspaces: [] })
  const result = await goHomeBack(unavailable.host, {
    ...botInput,
    chatId: 'home-1'
  })
  assert.deepEqual(result, { ok: false, reason: 'paired_bot_not_openable_yet', fallbackCommand: botFallback({ ...botInput, chatId: 'home-1' }, process.platform), message: "O bot Profile Bot ainda não abre pelo painel; use o comando abaixo." })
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
  const result = await openBot(host, { ...botInput, chatId: 'chat-9' }, undefined, 'linux')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'paired_bot_not_openable_yet')
  assert.equal(
    result.fallbackCommand,
    "orca bot chats open 'chat-9' --bot 'Profile Bot'"
  )
})

test('openBot sem chat devolve o comando de listagem como fallback', async () => {
  const { host } = fakeHost({ workspaces: [] })
  const result = await openBot(host, botInput, undefined, 'linux')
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
  const result = await openBot(host, botInput, undefined, 'linux')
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
  const result = await openWorkspace(host, { workspaceId: 'folder:abc', host: 'ssh:remote' }, undefined, 'linux')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'paired_workspace_not_openable_yet')
  assert.equal(result.fallbackCommand, "orca worktree activate --worktree 'folder:abc'")
})

test('openWorkspace sem workspace.open nem bot.open na Host API devolve fallback', async () => {
  const { host } = fakeHost({ methods: ['workspace.list'], workspaces: [] })
  const result = await openWorkspace(host, { workspaceId: 'wt-1', identityKey: 'repo-1::/w' }, undefined, 'linux')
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
  const result = await openWorkspace(host, { workspaceId: 'wt-1' }, undefined, 'linux')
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
  const result = await openWorkspace(host, { workspaceId: 'folder:abc', hostId: 'ssh:remote' }, undefined, 'linux')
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
    workspaces: [
      {
        id: 'ws-bot-110',
        name: 'Profile Bot',
        path: 'C:\\Users\\user\\.orca\\bots\\profileBot',
        hostId: 'runtime:abc'
      }
    ]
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

// --- Bloco B: descoberta de bots, modelos e ações de abertura ---------------------------

test('matchesBotWorkspace rejeita repo git homônimo e aceita pasta/home de bot ou kind folder', () => {
  const input = { botId: 'bot-profile', botName: 'Profile Bot', folder: 'profileBot' }
  assert.equal(
    matchesBotWorkspace(
      { id: 'git-1', name: 'Profile Bot', path: 'C:\\work\\profile-bot', kind: 'repo' },
      input
    ),
    false,
    'repositório git comum com o mesmo nome do bot não pode casar'
  )
  assert.equal(
    matchesBotWorkspace({ id: 'git-2', name: 'Profile Bot', path: '/home/user/repos/profile-bot' }, input),
    false
  )
  assert.equal(
    matchesBotWorkspace(
      { id: 'ws-bot', name: 'Profile Bot', path: 'C:\\Users\\user\\.orca\\bots\\profileBot' },
      input
    ),
    true
  )
  assert.equal(
    matchesBotWorkspace({ id: 'ws-bot-2', name: 'Outro Nome', path: '/home/user/.orca/bots/profileBot' }, input),
    true
  )
  assert.equal(
    matchesBotWorkspace(
      { id: 'ws-folder', name: 'Profile Bot', path: '/repo/profile-bot', kind: 'folder' },
      input
    ),
    true
  )
  assert.equal(
    matchesBotWorkspace(
      { id: 'ws-folder-2', name: 'Outro Bot', path: '/repo/profile-bot', kind: 'folder' },
      input
    ),
    false
  )
  assert.equal(
    matchesBotWorkspace(
      {
        id: 'ws-outro-host',
        name: 'Profile Bot',
        path: 'C:\\Users\\user\\.orca\\bots\\profileBot',
        hostId: 'runtime:abc'
      },
      { ...input, hostId: 'local' }
    ),
    false
  )
})

test('openBot ignora repo git homônimo e escolhe a pasta de bot real', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open'],
    workspaces: [
      {
        id: 'repo-git',
        name: 'Profile Bot',
        path: 'C:\\work\\profile-bot',
        branch: 'main',
        kind: 'repo'
      },
      {
        id: 'ws-bot',
        name: 'Profile Bot',
        path: 'C:\\Users\\user\\.orca\\bots\\profileBot',
        hostId: 'local'
      }
    ]
  })
  const result = await openBot(host, botInput)
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'ws-bot' })
  assert.deepEqual(calls.at(-1), {
    method: 'workspace.open',
    params: { workspaceId: 'ws-bot' }
  })
})

test('openBot não abre repo git homônimo quando não há workspace de bot', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'bot.open'],
    workspaces: [
      {
        id: 'repo-git',
        name: 'Profile Bot',
        path: '/home/user/work/profile-bot',
        branch: 'main',
        kind: 'repo'
      }
    ]
  })
  const result = await openBot(host, botInput)
  assert.deepEqual(result, { ok: true, opened: 'bot' })
  assert.equal(calls.some((call) => call.method === 'workspace.open'), false)
  assert.deepEqual(calls.at(-1), { method: 'bot.open', params: { botId: 'bot-cur' } })
})

test('openWorkspace checa host.has("workspace.open") explicitamente antes de chamar workspace.open', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'bot.open'],
    workspaces: [{ id: 'wt-1', name: 'feat/ui', branch: 'feat/ui', hostId: 'local' }]
  })
  const result = await openWorkspace(host, { workspaceId: 'wt-1' }, undefined, 'win32')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'paired_workspace_not_openable_yet')
  assert.equal(result.fallbackCommand, "orca.exe worktree activate --worktree 'id:wt-1'")
  assert.equal(calls.some((call) => call.method === 'workspace.open'), false)
})

test('botFallback usa orca.exe com aspas simples escapadas no PowerShell e mantém POSIX nos demais SOs', () => {
  const input = { botId: 'bot-profile', botName: "O'Brien Bot", chatId: "chat '1'" }
  assert.equal(
    botFallback(input, 'win32'),
    "orca.exe bot chats open 'chat ''1''' --bot 'O''Brien Bot'"
  )
  assert.equal(
    botFallback({ botId: 'bot-profile', botName: "O'Brien Bot" }, 'win32'),
    "orca.exe bot chats --bot 'O''Brien Bot'"
  )
  assert.equal(
    botFallback(input, 'linux'),
    "orca bot chats open 'chat '\\''1'\\''' --bot 'O'\\''Brien Bot'"
  )
  assert.equal(
    botFallback(input, 'darwin'),
    "orca bot chats open 'chat '\\''1'\\''' --bot 'O'\\''Brien Bot'"
  )
})

test('workspaceFallback usa orca.exe no PowerShell e orca nos demais SOs', () => {
  assert.equal(
    workspaceFallback({ workspaceId: 'ws-1', identityKey: "repo::/it's" }, 'win32'),
    "orca.exe worktree activate --worktree 'identity:repo::/it''s'"
  )
  assert.equal(
    workspaceFallback({ workspaceId: 'ws-1', identityKey: "repo::/it's" }, 'linux'),
    "orca worktree activate --worktree 'identity:repo::/it'\\''s'"
  )
  assert.equal(
    workspaceFallback({ workspaceId: 'folder:abc' }, 'win32'),
    "orca.exe worktree activate --worktree 'folder:abc'"
  )
  assert.equal(
    workspaceFallback({ workspaceId: 'folder:abc' }, 'darwin'),
    "orca worktree activate --worktree 'folder:abc'"
  )
})

test('openBot e openWorkspace aceitam platform injetável no fallback', async () => {
  const botWin = fakeHost({ workspaces: [] })
  const botWinResult = await openBot(botWin.host, botInput, undefined, 'win32')
  assert.equal(botWinResult.fallbackCommand, "orca.exe bot chats --bot 'Profile Bot'")

  const botPosix = fakeHost({ workspaces: [] })
  const botPosixResult = await openBot(botPosix.host, botInput, undefined, 'linux')
  assert.equal(botPosixResult.fallbackCommand, "orca bot chats --bot 'Profile Bot'")

  const wsWin = fakeHost({ workspaces: [] })
  const wsWinResult = await openWorkspace(
    wsWin.host,
    { workspaceId: 'folder:abc', host: 'ssh:remote' },
    undefined,
    'win32'
  )
  assert.equal(wsWinResult.fallbackCommand, "orca.exe worktree activate --worktree 'folder:abc'")
})

test('Host API verificada (.orca/types 1.10): sem método nativo de chat específico; openBot mantém a Home via workspace.open sem chamar método inexistente', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open'],
    workspaces: [
      {
        id: 'ws-home',
        name: 'Profile Bot',
        path: 'C:\\Users\\user\\.orca\\bots\\profileBot',
        kind: 'folder'
      }
    ]
  })
  assert.equal(host.has('bot.open'), false)
  assert.equal(host.has('bots.chats.open'), false)

  const result = await openBot(host, {
    ...botInput,
    chatId: 'chat-new-especifico',
    hostId: 'local'
  })
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'ws-home' })
  assert.deepEqual(calls.at(-1), {
    method: 'workspace.open',
    params: { workspaceId: 'ws-home' }
  })
  assert.equal(
    calls.some(
      (call) =>
        call.method === 'bot.open' ||
        call.method === 'bots.chats.open' ||
        call.method === 'bots.chat.open' ||
        call.method.includes('chat')
    ),
    false
  )
})

// --- Item 174: foco direto na aba da sessão do worker (agents.list + terminal.focus) ---

const WORKER_SESSION_UUID = '33333333-3333-4333-8333-333333333333'

test('Item 174: openWorkspace com sessionId foca a aba do worker direto sem chamar workspace.open', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'agents.list', 'terminal.focus'],
    workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }],
    onCall: (method) => {
      if (method === 'workspace.list') return { workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }] }
      if (method === 'agents.list') {
        return {
          agents: [
            { terminalId: 'term-cmd', sessionId: '44444444-4444-4444-8444-444444444444' },
            { terminalId: 'term-worker', sessionId: WORKER_SESSION_UUID }
          ]
        }
      }
      if (method === 'terminal.focus') return { focused: true }
      if (method === 'workspace.open') return { opened: true }
      return {}
    }
  })
  const result = await openWorkspace(host, { workspaceId: 'ws-worker', sessionId: WORKER_SESSION_UUID })
  assert.deepEqual(result, {
    ok: true,
    opened: 'workspace',
    workspaceId: 'ws-worker',
    focusedSession: true
  })
  assert.deepEqual(calls, [
    { method: 'workspace.list', params: { includeStatus: false } },
    { method: 'agents.list', params: { workspaceId: 'ws-worker' } },
    { method: 'terminal.focus', params: { terminalId: 'term-worker' } }
  ])
})

test('Item 174: openWorkspace cai no workspace.open quando terminal.focus não confirma foco', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'agents.list', 'terminal.focus'],
    workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }],
    onCall: (method) => {
      if (method === 'workspace.list') return { workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }] }
      if (method === 'agents.list') {
        return { agents: [{ terminalId: 'term-worker', sessionId: WORKER_SESSION_UUID }] }
      }
      if (method === 'terminal.focus') return { focused: false }
      if (method === 'workspace.open') return { opened: true }
      return {}
    }
  })
  const result = await openWorkspace(host, { workspaceId: 'ws-worker', sessionId: WORKER_SESSION_UUID })
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'ws-worker' })
  assert.equal(calls.some((call) => call.method === 'workspace.open'), true)
  assert.equal(calls.filter((call) => call.method === 'terminal.focus').length, 2)
})

test('Item 174: openWorkspace sem agents.list/terminal.focus mantém fallback workspace.open', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open'],
    workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }]
  })
  const result = await openWorkspace(host, { workspaceId: 'ws-worker', sessionId: WORKER_SESSION_UUID })
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'ws-worker' })
  assert.equal(calls.some((call) => call.method === 'agents.list' || call.method === 'terminal.focus'), false)
  assert.deepEqual(calls.at(-1), { method: 'workspace.open', params: { workspaceId: 'ws-worker' } })
})

test('Item 174: openWorkspace sem agent correspondente à sessão degrada para workspace.open', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'agents.list', 'terminal.focus'],
    workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }],
    onCall: (method) => {
      if (method === 'workspace.list') return { workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }] }
      if (method === 'agents.list') {
        return { agents: [{ terminalId: 'term-cmd', sessionId: '44444444-4444-4444-8444-444444444444' }] }
      }
      if (method === 'workspace.open') return { opened: true }
      return {}
    }
  })
  const result = await openWorkspace(host, { workspaceId: 'ws-worker', sessionId: WORKER_SESSION_UUID })
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'ws-worker' })
  assert.equal(calls.some((call) => call.method === 'terminal.focus'), false)
  assert.deepEqual(calls.at(-1), { method: 'workspace.open', params: { workspaceId: 'ws-worker' } })
})

test('Item 174: openWorkspace sem sessionId nunca chama agents.list/terminal.focus', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'agents.list', 'terminal.focus'],
    workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }]
  })
  const result = await openWorkspace(host, { workspaceId: 'ws-worker', sessionId: '   ' })
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'ws-worker' })
  assert.equal(calls.some((call) => call.method === 'agents.list' || call.method === 'terminal.focus'), false)
  assert.deepEqual(calls.at(-1), { method: 'workspace.open', params: { workspaceId: 'ws-worker' } })
})

// --- Item 180: cold open (worktree fechada) e foco da aba nativa do agente ---

test('Item 180: cold open com chat nativo (sessionId do provider) reabre o workspace após hidratar sem chamar terminal.focus', async () => {
  let focusedWorkspace = ''
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'agents.list', 'terminal.focus', 'workspace.readContext'],
    workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }],
    onCall: (method, params) => {
      if (method === 'workspace.list') {
        return { workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }] }
      }
      if (method === 'agents.list') {
        return {
          agents: [
            {
              terminalId: null,
              sessionId: 'ses_d4c112bfcffeFgm1y8n9vxf7i1',
              state: 'working'
            }
          ]
        }
      }
      if (method === 'workspace.open') {
        focusedWorkspace = (params as { workspaceId: string }).workspaceId
        return { opened: true }
      }
      if (method === 'workspace.readContext') {
        return focusedWorkspace
          ? { workspaceId: focusedWorkspace, branch: 'feat/worker', displayName: 'worker', terminals: [] }
          : null
      }
      return {}
    }
  })
  const result = await openWorkspace(
    host,
    { workspaceId: 'ws-worker', sessionId: WORKER_SESSION_UUID },
    undefined,
    process.platform,
    { sleep: async () => undefined, pollMs: 1, maxWaitMs: 1, settleMs: 0 }
  )
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'ws-worker' })
  assert.equal(calls.some((call) => call.method === 'terminal.focus'), false)
  assert.equal(calls.filter((call) => call.method === 'workspace.open').length, 2)
  assert.deepEqual(calls.at(-1), { method: 'workspace.open', params: { workspaceId: 'ws-worker' } })
})

test('Item 180: cold open aborta o refocus se o usuário já mudou para outro workspace', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'agents.list', 'terminal.focus', 'workspace.readContext'],
    workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }],
    onCall: (method) => {
      if (method === 'workspace.list') {
        return { workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }] }
      }
      if (method === 'agents.list') {
        return { agents: [{ terminalId: null, sessionId: 'ses_outro', state: 'working' }] }
      }
      if (method === 'workspace.open') return { opened: true }
      if (method === 'workspace.readContext') {
        return { workspaceId: 'ws-outro', branch: 'main', displayName: 'outro', terminals: [] }
      }
      return {}
    }
  })
  const result = await openWorkspace(
    host,
    { workspaceId: 'ws-worker', sessionId: WORKER_SESSION_UUID },
    undefined,
    process.platform,
    { sleep: async () => undefined, pollMs: 1, maxWaitMs: 2, settleMs: 0 }
  )
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'ws-worker' })
  assert.equal(calls.filter((call) => call.method === 'workspace.open').length, 1)
  assert.equal(calls.some((call) => call.method === 'terminal.focus'), false)
})

test('Item 180: runtime antigo sem workspace.readContext mantém apenas o workspace.open original', async () => {
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'agents.list', 'terminal.focus'],
    workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }],
    onCall: (method) => {
      if (method === 'workspace.list') {
        return { workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }] }
      }
      if (method === 'agents.list') {
        return { agents: [{ terminalId: null, sessionId: 'ses_outro', state: 'working' }] }
      }
      if (method === 'workspace.open') return { opened: true }
      return {}
    }
  })
  const result = await openWorkspace(host, { workspaceId: 'ws-worker', sessionId: WORKER_SESSION_UUID })
  assert.deepEqual(result, { ok: true, opened: 'workspace', workspaceId: 'ws-worker' })
  assert.equal(calls.filter((call) => call.method === 'workspace.open').length, 1)
  assert.equal(calls.some((call) => call.method === 'workspace.readContext'), false)
})

test('Item 180: agents.list de host mais novo com orcaSessionId ou address ainda foca terminal real', async () => {
  const byBab = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'agents.list', 'terminal.focus'],
    workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }],
    onCall: (method) => {
      if (method === 'workspace.list') {
        return { workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }] }
      }
      if (method === 'agents.list') {
        return {
          agents: [
            { terminalId: 'term-nativo', sessionId: 'ses_x', orcaSessionId: WORKER_SESSION_UUID }
          ]
        }
      }
      if (method === 'terminal.focus') return { focused: true }
      if (method === 'workspace.open') return { opened: true }
      return {}
    }
  })
  const fromField = await openWorkspace(byBab.host, {
    workspaceId: 'ws-worker',
    sessionId: WORKER_SESSION_UUID
  })
  assert.deepEqual(fromField, {
    ok: true,
    opened: 'workspace',
    workspaceId: 'ws-worker',
    focusedSession: true
  })
  assert.equal(byBab.calls.some((call) => call.method === 'workspace.open'), false)

  const byAddress = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'agents.list', 'terminal.focus'],
    workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }],
    onCall: (method) => {
      if (method === 'workspace.list') {
        return { workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }] }
      }
      if (method === 'agents.list') {
        return {
          agents: [
            { terminalId: 'term-nativo', sessionId: 'ses_x', address: `orca_session_id:${WORKER_SESSION_UUID}` }
          ]
        }
      }
      if (method === 'terminal.focus') return { focused: true }
      if (method === 'workspace.open') return { opened: true }
      return {}
    }
  })
  const fromAddress = await openWorkspace(byAddress.host, {
    workspaceId: 'ws-worker',
    sessionId: WORKER_SESSION_UUID
  })
  assert.deepEqual(fromAddress, {
    ok: true,
    opened: 'workspace',
    workspaceId: 'ws-worker',
    focusedSession: true
  })
  assert.equal(byAddress.calls.some((call) => call.method === 'workspace.open'), false)
})

test('Item 180: foco em terminal de worker legado é repetido depois do workspace.open e confirma foco', async () => {
  let focusAttempts = 0
  const { host, calls } = fakeHost({
    methods: ['workspace.list', 'workspace.open', 'agents.list', 'terminal.focus'],
    workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }],
    onCall: (method) => {
      if (method === 'workspace.list') {
        return { workspaces: [{ id: 'ws-worker', branch: 'feat/worker', hostId: 'local' }] }
      }
      if (method === 'agents.list') {
        return { agents: [{ terminalId: 'term-worker', sessionId: WORKER_SESSION_UUID }] }
      }
      if (method === 'terminal.focus') {
        focusAttempts += 1
        return { focused: focusAttempts > 1 }
      }
      if (method === 'workspace.open') return { opened: true }
      return {}
    }
  })
  const result = await openWorkspace(host, { workspaceId: 'ws-worker', sessionId: WORKER_SESSION_UUID })
  assert.deepEqual(result, {
    ok: true,
    opened: 'workspace',
    workspaceId: 'ws-worker',
    focusedSession: true
  })
  assert.equal(calls.some((call) => call.method === 'workspace.open'), true)
  assert.equal(calls.filter((call) => call.method === 'terminal.focus').length, 2)
})
