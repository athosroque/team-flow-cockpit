import { execFile } from 'node:child_process'
import { assert, test } from 'orca/testing'
import {
  CLI_CONCURRENCY,
  createBridge,
  ITEM_HISTORY_TTL_MS,
  mapWithConcurrency,
  MAX_BRIDGE_STATE_ENTRIES,
  MAX_ITEM_HISTORY_PAGES,
  pruneStateMap,
  resolveOrcaCommand,
  TTL
} from './orca-cli-bridge'

const TARGET = 'paired-env'

interface ExecLog {
  args: string[]
  remote: boolean
}

interface SimSeed {
  activeWorkers: number
}

function respostaCli(args: string[], seed: SimSeed): unknown {
  const remote = args.includes('--environment')
  if (args[0] === 'bot' && args[1] === 'list') {
    return {
      bots: remote
        ? Array.from({ length: 10 }, (_, i) => ({
            id: `r${i + 1}`,
            name: `Bot ${i + 1}`,
            agent: 'opencode'
          }))
        : [{ id: 'l1', name: 'Profile Bot', agent: 'opencode' }]
    }
  }
  if (args[0] === 'bot' && args[1] === 'item') return { items: [] }
  if (args[0] === 'bot' && args[1] === 'chats') return { chats: [] }
  if (args.includes('worker-list')) {
    return {
      workers: remote
        ? Array.from({ length: seed.activeWorkers }, (_, i) => ({
            dispatchId: `d${i + 1}`,
            taskId: `t${i + 1}`,
            state: 'working'
          }))
        : []
    }
  }
  if (args.includes('worktree') && args.includes('ps')) {
    return {
      worktrees: remote
        ? Array.from({ length: seed.activeWorkers }, (_, i) => ({
            worktreeId: `wt${i + 1}`,
            bot: `Bot ${i + 1}`,
            status: 'working'
          }))
        : []
    }
  }
  if (args.includes('worker-show')) return { dispatch: {}, projection: {} }
  if (args[0] === 'host' && args[1] === 'list') {
    return {
      hosts: [{ kind: 'environment', name: TARGET, id: 'abc', selector: `--environment ${TARGET}` }]
    }
  }
  return {}
}

interface SimResult {
  minutos: number
  workersAtivos: number
  chamadasTotais: number
  chamadasRemote: number
  concorrenciaMaxima: number
}

async function simularCiclos(minutos: number, seed: SimSeed): Promise<SimResult> {
  const clock = { now: 0 }
  const calls: ExecLog[] = []
  let active = 0
  let maxActive = 0
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    active += 1
    maxActive = Math.max(maxActive, active)
    calls.push({ args, remote: args.includes('--environment') })
    setImmediate(() => {
      active -= 1
      cb(null, JSON.stringify({ ok: true, result: respostaCli(args, seed) }), '')
    })
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true,
    now: () => clock.now
  })

  const bots = [
    ...Array.from({ length: 10 }, (_, i) => ({ name: `Bot ${i + 1}`, scope: 'remote' as const })),
    { name: 'Profile Bot', scope: 'local' as const }
  ]
  const workingBots = bots.slice(0, seed.activeWorkers)
  const dispatchIds = Array.from({ length: seed.activeWorkers }, (_, i) => `d${i + 1}`)
  const tickSegundos = 30
  const ciclos = Math.floor((minutos * 60) / tickSegundos)

  for (let ciclo = 0; ciclo < ciclos; ciclo += 1) {
    clock.now = ciclo * tickSegundos * 1000
    await Promise.all([
      bridge.botList(),
      bridge.workerList(),
      bridge.worktreePs(),
      bridge.remoteHostId()
    ])
    await mapWithConcurrency(workingBots, CLI_CONCURRENCY, (bot) =>
      bridge.botChats(bot.name, false, bot.scope)
    )
    await mapWithConcurrency(bots, CLI_CONCURRENCY, (bot) =>
      bridge.botItems(bot.name, false, bot.scope)
    )
    await Promise.all(dispatchIds.map((id) => bridge.workerShow(id)))
  }

  return {
    minutos,
    workersAtivos: seed.activeWorkers,
    chamadasTotais: calls.length,
    chamadasRemote: calls.filter((call) => call.remote).length,
    concorrenciaMaxima: maxActive
  }
}

test('eficiência: chamadas totais e ao Remote em 1 min e 5 min, ocioso vs 2 workers', async () => {
  const ocioso1 = await simularCiclos(1, { activeWorkers: 0 })
  const ocioso5 = await simularCiclos(5, { activeWorkers: 0 })
  const ativo1 = await simularCiclos(1, { activeWorkers: 2 })
  const ativo5 = await simularCiclos(5, { activeWorkers: 2 })
  console.log(
    'EFICIENCIA ' +
      JSON.stringify({ ocioso1, ocioso5, ativo1, ativo5 }, null, 2)
  )

  assert.equal(ocioso1.chamadasTotais, 22, 'ocioso 1 min: 22 chamadas totais')
  assert.equal(ocioso1.chamadasRemote, 15, 'ocioso 1 min: 15 chamadas ao Remote')
  assert.equal(ocioso5.chamadasTotais, 104, 'ocioso 5 min: 104 chamadas totais')
  assert.equal(ocioso5.chamadasRemote, 73, 'ocioso 5 min: 73 chamadas ao Remote')
  assert.equal(ativo1.chamadasTotais, 30, '2 workers 1 min: 30 chamadas totais')
  assert.equal(ativo1.chamadasRemote, 23, '2 workers 1 min: 23 chamadas ao Remote')
  assert.equal(ativo5.chamadasTotais, 144, '2 workers 5 min: 144 chamadas totais')
  assert.equal(ativo5.chamadasRemote, 113, '2 workers 5 min: 113 chamadas ao Remote')
  // Pico no primeiro ciclo: bot list + worker-list + worktree ps (2 escopos cada = 6)
  // mais host list local (1) disparados juntos, antes de itens/chats/worker-show.
  assert.equal(
    Math.max(
      ocioso1.concorrenciaMaxima,
      ocioso5.concorrenciaMaxima,
      ativo1.concorrenciaMaxima,
      ativo5.concorrenciaMaxima
    ),
    7,
    'concorrência máxima observada na coleta paralela do topo do ciclo'
  )
})

test('worktreePs mantém worktreeScope remote quando dedupeBy retém registro remote repetido no escopo local', async () => {
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    const remote = args.includes('--environment')
    if (args.includes('worktree') && args.includes('ps')) {
      const worktrees = remote
        ? [
            {
              worktreeId: 'folder:00000000-0000-4000-8000-000000000014',
              bot: 'Dev Bot',
              hostId: 'local',
              displayName: 'Dev Bot',
              status: 'working'
            }
          ]
        : [
            {
              worktreeId: 'folder:00000000-0000-4000-8000-000000000014',
              bot: 'Dev Bot',
              hostId: 'local',
              displayName: 'Dev Bot',
              status: 'working'
            },
            {
              worktreeId: 'wt-local-only',
              bot: 'Profile Bot',
              hostId: 'local',
              status: 'working'
            },
            {
              worktreeId: 'wt-local-com-host-remoto',
              bot: 'Repo Bot',
              hostId: 'runtime:remote-1',
              status: 'working'
            }
          ]
      cb(null, JSON.stringify({ ok: true, result: { worktrees } }), '')
      return
    }
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true
  })
  const worktrees = await bridge.worktreePs(true)
  assert.equal(
    worktrees.filter((tree) => tree.worktreeId === 'folder:00000000-0000-4000-8000-000000000014').length,
    1
  )
  assert.equal(
    bridge.worktreeScopeFor('folder:00000000-0000-4000-8000-000000000014'),
    'remote',
    'escopo local repetido não pode sobrescrever o registro remote retido por dedupeBy'
  )
  assert.equal(bridge.worktreeScopeFor('wt-local-only'), 'local')
  assert.equal(
    bridge.worktreeScopeFor('wt-local-com-host-remoto'),
    'remote',
    'hostId remoto (!== local) deve preservar escopo remote mesmo vindo do escopo local'
  )
})

test('resolveOrcaCommand cross-OS: cliPath explícito com ~ vence auto-detecção', () => {
  const posix = resolveOrcaCommand(
    'linux',
    { HOME: '/home/dev', PATH: '/usr/bin' },
    () => false,
    () => null,
    { cliPath: '~/bin/orca-custom', homeDir: '/home/dev' }
  )
  assert.equal(posix.replace(/\\/g, '/'), '/home/dev/bin/orca-custom')

  const winExe = 'C:\\Users\\dev\\.orca\\custom\\orca.exe'
  const win = resolveOrcaCommand(
    'win32',
    { USERPROFILE: 'C:\\Users\\dev', PATH: '' },
    (candidate) => candidate.replace(/\\/g, '/') === winExe.replace(/\\/g, '/'),
    () => 4096,
    { cliPath: '~\\.orca\\custom\\orca.exe', homeDir: 'C:\\Users\\dev' }
  )
  assert.equal(win.replace(/\\/g, '/'), winExe.replace(/\\/g, '/'))
})

test('resolveOrcaCommand cross-OS: detecta CLI do host Orca via execPath em macOS, Linux e Windows', () => {
  const macCli = '/Applications/Orca.app/Contents/Resources/bin/orca'
  assert.equal(
    resolveOrcaCommand(
      'darwin',
      { HOME: '/Users/dev', PATH: '' },
      (candidate) => candidate === macCli,
      () => 2048,
      { execPath: '/Applications/Orca.app/Contents/MacOS/Orca', homeDir: '/Users/dev' }
    ),
    macCli
  )

  const linuxIde = '/opt/orca/resources/bin/orca-ide'
  assert.equal(
    resolveOrcaCommand(
      'linux',
      { HOME: '/home/dev', PATH: '' },
      (candidate) => candidate === linuxIde,
      () => 2048,
      { execPath: '/opt/orca/orca', homeDir: '/home/dev' }
    ),
    linuxIde
  )

  const winCli = 'D:\\Apps\\Orca\\resources\\bin\\orca.exe'
  assert.equal(
    resolveOrcaCommand(
      'win32',
      { USERPROFILE: 'C:\\Users\\dev', PATH: '' },
      (candidate) => candidate.replace(/\\/g, '/') === winCli.replace(/\\/g, '/'),
      () => 4096,
      { execPath: 'D:\\Apps\\Orca\\Orca.exe', homeDir: 'C:\\Users\\dev' }
    ).replace(/\\/g, '/'),
    winCli.replace(/\\/g, '/')
  )
})

test('bridge(linux): auto-detecção faz fallback de orca para orca-ide sempre com shell: false', async () => {
  const calls: Array<{ file: string; shell: unknown }> = []
  const exec = ((file: string, _args: string[], options: { shell?: unknown }, cb: Function) => {
    calls.push({ file, shell: options.shell })
    if (file === 'orca') {
      cb(Object.assign(new Error('spawn orca ENOENT'), { code: 'ENOENT' }), '', '')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: { bots: [] } }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    env: { HOME: '/home/dev', PATH: '' },
    exists: () => false,
    execFile: exec,
    targetEnvironment: 'local'
  })
  const bots = await bridge.botList(true)
  assert.deepEqual(bots, [])
  assert.deepEqual(
    calls.map((entry) => entry.file),
    ['orca', 'orca-ide']
  )
  for (const call of calls) {
    assert.equal(call.shell, false)
  }
})

test('bridge.configure atualiza cliPath em runtime e listPairedServers filtra apenas hosts remotos', async () => {
  const seenFiles: string[] = []
  const exec = ((file: string, args: string[], options: { shell?: unknown }, cb: Function) => {
    assert.equal(options.shell, false)
    seenFiles.push(file)
    if (args[0] === 'host' && args[1] === 'list') {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            hosts: [
              { kind: 'local', id: 'local', name: 'Local' },
              { kind: 'environment', id: 'env-1', name: 'Workstation', selector: '--environment workstation' },
              { kind: 'environment', id: 'env-1', name: 'Workstation', selector: '--environment workstation' }
            ]
          }
        }),
        ''
      )
      return
    }
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    env: { HOME: '/home/dev', PATH: '' },
    exists: () => false,
    execFile: exec,
    targetEnvironment: 'local'
  })
  bridge.configure('local', true, '/custom/bin/orca')
  const servers = await bridge.listPairedServers(true)
  assert.deepEqual(seenFiles, ['/custom/bin/orca'])
  assert.deepEqual(servers, [{ id: 'env-1', name: 'Workstation', selector: 'workstation' }])
})

test('bridge(win32): --cursor aceita Base64/URL-safe no fallback cmd.exe e rejeita metacaracteres', async () => {
  const cursor = 'YWJj+ZGVm/==_-'
  const calls: Array<{ file: string; args: string[] }> = []
  const exec = ((file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push({ file, args })
    const line = args[args.length - 1] ?? ''
    if (line.includes(`--cursor ${cursor}`)) {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            workers: [{ dispatchId: 'd2', taskId: 't2', state: 'working' }],
            nextCursor: null
          }
        }),
        ''
      )
      return
    }
    cb(
      null,
      JSON.stringify({
        ok: true,
        result: {
          workers: [{ dispatchId: 'd1', taskId: 't1', state: 'working' }],
          nextCursor: cursor
        }
      }),
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'win32',
    command: 'C:\\Tools\\orca.cmd',
    env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
    exists: () => false,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  const workers = await bridge.workerList(true)
  assert.deepEqual(
    workers.map((worker) => worker.dispatchId),
    ['d1', 'd2']
  )
  assert.equal(calls.length, 2)
  assert.equal(calls[0].file, 'C:\\Windows\\System32\\cmd.exe')
  assert.match(calls[1].args[3], /--cursor YWJj\+ZGVm\/==_-/)

  for (const malicious of ['bad&calc', 'x|y', '100%', 'a^b', 'a(b)', 'a!b', 'a\nb', 'a"b']) {
    const spawned: string[][] = []
    const maliciousExec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
      spawned.push(args)
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: { workers: [], nextCursor: malicious }
        }),
        ''
      )
    }) as unknown as typeof execFile
    const maliciousBridge = createBridge({
      platform: 'win32',
      command: 'C:\\Tools\\orca.cmd',
      env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
      exists: () => false,
      execFile: maliciousExec,
      targetEnvironment: 'local',
      includeLocalBots: false
    })
    await assert.rejects(maliciousBridge.workerList(true), /inválido/)
    assert.equal(spawned.length, 1, `cursor malicioso "${malicious}" não pode spawnar 2ª página`)
  }
})

test('workerList: consulta local omite --include-remote com escopo remoto ativo e respeita raw.host', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    if (args.includes('worker-list')) {
      const remote = args.includes('--environment')
      const workers = remote
        ? [{ dispatchId: 'd-remote', taskId: 't', state: 'working', host: 'remote-host-x' }]
        : [
            {
              dispatchId: 'd-local',
              taskId: 't',
              state: 'working',
              host: 'local',
              coordinatedFrom: 'backend'
            },
            { dispatchId: 'd-leak', taskId: 't', state: 'working', host: 'remote-host-y' }
          ]
      cb(null, JSON.stringify({ ok: true, result: { workers } }), '')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: {} }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true
  })
  const workers = await bridge.workerList(true)
  assert.equal(workers.length, 3)
  const localCall = calls.find((args) => !args.includes('--environment'))
  const remoteCall = calls.find((args) => args.includes('--environment'))
  assert.ok(localCall)
  assert.equal(
    localCall.includes('--include-remote'),
    false,
    'consulta local não duplica workers remotos quando o escopo remote roda à parte'
  )
  assert.ok(remoteCall?.includes('--include-remote'))
  assert.equal(bridge.workerScopeFor('d-local'), 'local')
  assert.equal(bridge.workerScopeFor('d-remote'), 'remote')
  assert.equal(
    bridge.workerScopeFor('d-leak'),
    'remote',
    'raw.host remoto com escopo remote ativo registra workerScope remote'
  )
})

test('pruneStateMap limita entradas mantendo as mais recentes', () => {
  const map = new Map<number, number>()
  for (let index = 0; index < MAX_BRIDGE_STATE_ENTRIES + 10; index += 1) {
    map.set(index, index)
  }
  pruneStateMap(map)
  assert.equal(map.size, MAX_BRIDGE_STATE_ENTRIES)
  assert.equal(map.has(0), false)
  assert.equal(map.has(9), false)
  assert.equal(map.has(10), true)
  assert.equal(map.has(MAX_BRIDGE_STATE_ENTRIES + 9), true)
})

test('workerScope/worktreeScope são podados acima do teto de estado', async () => {
  let round = 0
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    if (args.includes('worker-list')) {
      const remote = args.includes('--environment')
      const base = round * 300
      const workers = remote
        ? []
        : Array.from({ length: 300 }, (_, index) => ({
            dispatchId: `d-local-${base + index}`,
            taskId: 't',
            state: 'working',
            host: 'local'
          }))
      cb(null, JSON.stringify({ ok: true, result: { workers } }), '')
      return
    }
    if (args.includes('worktree') && args.includes('ps')) {
      const remote = args.includes('--environment')
      const base = round * 300
      const worktrees = remote
        ? []
        : Array.from({ length: 300 }, (_, index) => ({
            worktreeId: `wt-local-${base + index}`,
            bot: 'b',
            hostId: 'local',
            status: 'working'
          }))
      cb(null, JSON.stringify({ ok: true, result: { worktrees } }), '')
      return
    }
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true
  })
  await bridge.workerList(true)
  await bridge.worktreePs(true)
  round = 1
  await bridge.workerList(true)
  await bridge.worktreePs(true)
  // 600 entradas > 512: as 88 mais antigas saem e voltam ao default remoto.
  assert.equal(bridge.workerScopeFor('d-local-0'), 'remote')
  assert.equal(bridge.workerScopeFor('d-local-599'), 'local')
  assert.equal(bridge.worktreeScopeFor('wt-local-0'), 'remote')
  assert.equal(bridge.worktreeScopeFor('wt-local-599'), 'local')
})

test('lastValid é podado acima do teto e perde o fallback das chaves mais antigas', async () => {
  let fail = false
  const clock = { now: 1_000 }
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    if (fail) {
      cb(Object.assign(new Error('falha sintética'), { code: 'EIO' }), '', '')
      return
    }
    const botIndex = args.indexOf('--bot')
    const botName = botIndex >= 0 ? args[botIndex + 1] : '?'
    cb(
      null,
      JSON.stringify({ ok: true, result: { items: [{ number: 1, title: `Item ${botName}` }] } }),
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true,
    now: () => clock.now
  })
  const total = MAX_BRIDGE_STATE_ENTRIES + 8
  for (let index = 0; index < total; index += 1) {
    await bridge.botItems(`Bot ${index}`, true)
  }
  fail = true
  clock.now += TTL.items + 1
  await assert.rejects(bridge.botItems('Bot 0', true))
  const stale = await bridge.botItems(`Bot ${total - 1}`, true)
  assert.equal(stale.length, 1, 'chave recente ainda usa o último valor válido')
})

test('logTimes é podado acima do teto e volta a logar a falha antiga sem esperar o throttle', async () => {
  const logs: string[] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    const botIndex = args.indexOf('--bot')
    const botName = botIndex >= 0 ? args[botIndex + 1] : '?'
    cb(Object.assign(new Error(`falha ${botName}`), { code: 'EIO' }), '', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true,
    now: () => 5_000
  })
  bridge.setLogger((line) => logs.push(line))
  const total = MAX_BRIDGE_STATE_ENTRIES + 8
  for (let index = 0; index < total; index += 1) {
    await bridge.botItems(`Bot ${index}`, true).catch(() => undefined)
  }
  assert.equal(logs.length, total)
  await bridge.botItems('Bot 0', true).catch(() => undefined)
  assert.equal(logs.length, total + 1, 'chave antiga podada deve logar de novo')
  assert.match(logs[logs.length - 1] ?? '', /Bot 0/)
  await bridge.botItems(`Bot ${total - 1}`, true).catch(() => undefined)
  assert.equal(logs.length, total + 1, 'chave recente continua throttada no mesmo instante')
})

test('botItemsAll pagina com --cursor, combina páginas e deduplica por number', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    const cursorIndex = args.indexOf('--cursor')
    const cursor = cursorIndex >= 0 ? args[cursorIndex + 1] : null
    if (!cursor) {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            items: [
              { number: 1, title: 'Primeiro', status: 'done' },
              { number: 2, title: 'Segundo', status: 'done' }
            ],
            nextCursor: 'page-2'
          }
        }),
        ''
      )
      return
    }
    cb(
      null,
      JSON.stringify({
        ok: true,
        result: {
          items: [
            { number: 2, title: 'Segundo repetido', status: 'done' },
            { number: 3, title: 'Terceiro', status: 'cancelled' }
          ],
          next_cursor: null
        }
      }),
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true
  })
  const result = await bridge.botItemsAll('Dev Bot')
  assert.equal(result.cached, false)
  assert.equal(result.truncated, false)
  assert.deepEqual(
    result.items.map((item) => item.number),
    [1, 2, 3]
  )
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0], ['bot', 'item', 'list', '--all', '--bot', 'Dev Bot', '--json'])
  assert.deepEqual(calls[1], [
    'bot',
    'item',
    'list',
    '--all',
    '--bot',
    'Dev Bot',
    '--cursor',
    'page-2',
    '--json'
  ])
})

test('botItemsAll marca truncated ao atingir MAX_ITEM_HISTORY_PAGES com nextCursor pendente', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    const cursorIndex = args.indexOf('--cursor')
    const page =
      cursorIndex >= 0 ? Number(String(args[cursorIndex + 1]).replace('page-', '')) : 1
    cb(
      null,
      JSON.stringify({
        ok: true,
        result: {
          items: [{ number: page, title: `Página ${page}`, status: 'done' }],
          nextCursor: `page-${page + 1}`
        }
      }),
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true
  })
  const result = await bridge.botItemsAll('Dev Bot')
  assert.equal(MAX_ITEM_HISTORY_PAGES, 5)
  assert.equal(result.truncated, true)
  assert.equal(result.cached, false)
  assert.equal(calls.length, MAX_ITEM_HISTORY_PAGES)
  assert.deepEqual(
    result.items.map((item) => item.number),
    [1, 2, 3, 4, 5]
  )
})

test('botItemsAll cacheia 5 min em chave items-all isolada de items: e force fura o cache', async () => {
  const calls: string[][] = []
  const clock = { now: 1_000_000 }
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    if (args.includes('--all')) {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            items: [{ number: 7, title: 'Finalizado', status: 'done' }],
            nextCursor: null
          }
        }),
        ''
      )
      return
    }
    cb(
      null,
      JSON.stringify({
        ok: true,
        result: {
          items: [{ number: 99, title: 'Ativo', status: 'in-progress' }],
          nextCursor: null
        }
      }),
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true,
    now: () => clock.now
  })
  assert.equal(ITEM_HISTORY_TTL_MS, 300_000)

  const first = await bridge.botItemsAll('Dev Bot')
  assert.equal(first.cached, false)
  assert.deepEqual(
    first.items.map((item) => item.number),
    [7]
  )
  assert.equal(calls.length, 1)

  const active = await bridge.botItems('Dev Bot')
  assert.deepEqual(
    active.map((item) => item.number),
    [99],
    'botItems não herda os itens do histórico'
  )
  assert.equal(calls.length, 2)
  await bridge.botItems('Dev Bot', true)
  assert.equal(calls.length, 3)

  clock.now += ITEM_HISTORY_TTL_MS - 1
  const cached = await bridge.botItemsAll('Dev Bot')
  assert.equal(cached.cached, true)
  assert.equal(cached.truncated, false)
  assert.deepEqual(
    cached.items.map((item) => item.number),
    [7]
  )
  assert.equal(calls.length, 3, 'cache de 5 min evita novo CLI')

  bridge.invalidateEventCaches('agent.status.changed', ['bot-items'])
  const afterEvent = await bridge.botItemsAll('Dev Bot')
  assert.equal(afterEvent.cached, true)
  assert.equal(calls.length, 3, 'invalidation de bot-items não derruba items-all')

  clock.now += 2
  const refreshed = await bridge.botItemsAll('Dev Bot')
  assert.equal(refreshed.cached, false)
  assert.equal(calls.length, 4, 'TTL dedicado expirado refaz a coleta')

  const forced = await bridge.botItemsAll('Dev Bot', true)
  assert.equal(forced.cached, false)
  assert.equal(calls.length, 5, 'force fura o cache de items-all')
})

test('botItemsAll ignora cursor inseguro fora de SAFE_CURSOR_ARG sem spawnar outra página', async () => {
  for (const malicious of ['bad&calc', 'x|y', '100%', 'a^b', 'a(b)', 'a!b', 'bad cursor', 'a"b']) {
    const calls: string[][] = []
    const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
      calls.push(args)
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: { items: [{ number: 1, title: 'Item', status: 'done' }], nextCursor: malicious }
        }),
        ''
      )
    }) as unknown as typeof execFile
    const bridge = createBridge({
      platform: 'linux',
      command: 'orca',
      execFile: exec,
      targetEnvironment: '',
      includeLocalBots: true
    })
    const result = await bridge.botItemsAll('Dev Bot')
    assert.equal(result.truncated, false)
    assert.deepEqual(
      result.items.map((item) => item.number),
      [1],
      `cursor malicioso "${malicious}" não pode virar item inválido`
    )
    assert.equal(calls.length, 1, `cursor malicioso "${malicious}" não pode spawnar 2ª página`)
  }
})
