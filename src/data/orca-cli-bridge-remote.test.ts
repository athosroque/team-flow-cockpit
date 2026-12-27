import { execFile } from 'node:child_process'
import { assert, test } from 'orca/testing'
import {
  botServerLabel,
  CLI_CONCURRENCY,
  createBridge,
  extractStdoutFailureDetail,
  mapWithConcurrency,
  TTL
} from './orca-cli-bridge'

const TARGET = 'paired-env'

function hostListExec(hosts: unknown[]) {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    cb(null, JSON.stringify({ ok: true, result: { hosts } }), '')
  }) as unknown as typeof execFile
  return { exec, calls }
}

test('remoteHostId resolve runtime:<id> a partir de orca host list --json', async () => {
  const { exec, calls } = hostListExec([
    { kind: 'local', name: 'este-pc', id: 'local', selector: '' },
    { kind: 'environment', name: TARGET, id: 'abc-123', selector: `--environment ${TARGET}` }
  ])
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })
  assert.equal(await bridge.remoteHostId(), 'runtime:abc-123')
  assert.deepEqual(calls[0], ['host', 'list', '--json'])
})

test('remoteHostId retorna local quando targetEnvironment é local, sem chamar o CLI', async () => {
  const { exec, calls } = hostListExec([])
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  assert.equal(await bridge.remoteHostId(), 'local')
  assert.equal(calls.length, 0)
})

test('remoteHostId retorna null quando o host não é encontrado', async () => {
  const { exec } = hostListExec([
    { kind: 'environment', name: 'outro-ambiente', id: 'zzz', selector: '--environment outro-ambiente' }
  ])
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })
  assert.equal(await bridge.remoteHostId(), null)
})

test('remoteHostId retorna null quando a consulta falha', async () => {
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    cb(Object.assign(new Error('boom'), { code: 'EIO' }), '', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })
  assert.equal(await bridge.remoteHostId(), null)
})

test('remoteHostId mantém id já prefixado (runtime:/ssh:) e normaliza uuid puro', async () => {
  const { exec } = hostListExec([
    { kind: 'environment', name: TARGET, id: 'runtime:pre', selector: `--environment ${TARGET}` }
  ])
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })
  assert.equal(await bridge.remoteHostId(), 'runtime:pre')
})

test('rastreia escopo de bots, workers e worktrees por id e por nome', async () => {
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    const remote = args.includes('--environment')
    if (args.includes('bot') && args.includes('list')) {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            bots: remote
              ? [{ id: 'r1', name: 'RemoteBot', agent: 'opencode' }]
              : [{ id: 'l1', name: 'LocalBot', agent: 'opencode' }]
          }
        }),
        ''
      )
      return
    }
    if (args.includes('worker-list')) {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: { workers: [{ dispatchId: remote ? 'd-remote' : 'd-local', taskId: 't', state: 'working' }] }
        }),
        ''
      )
      return
    }
    if (args.includes('worktree') && args.includes('ps')) {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: { worktrees: [{ worktreeId: remote ? 'wt-remote' : 'wt-local', bot: 'x' }] }
        }),
        ''
      )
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
  await bridge.botList(true)
  await bridge.workerList(true)
  await bridge.worktreePs(true)
  assert.equal(bridge.botScopeFor('LocalBot'), 'local')
  assert.equal(bridge.botScopeFor('RemoteBot'), 'remote')
  assert.equal(bridge.botScopeFor('desconhecido', 'l1'), 'local')
  assert.equal(bridge.botScopeFor('desconhecido', 'r1'), 'remote')
  assert.equal(bridge.workerScopeFor('d-local'), 'local')
  assert.equal(bridge.workerScopeFor('d-remote'), 'remote')
  assert.equal(bridge.worktreeScopeFor('wt-local'), 'local')
  assert.equal(bridge.worktreeScopeFor('wt-remote'), 'remote')
})

test('workerList prefere o registro local completo ao stub remoto do mesmo dispatch e grava workerScope local', async () => {
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    const remote = args.includes('--environment')
    if (args.includes('worker-list')) {
      const workers = remote
        ? [
            {
              dispatchId: 'ctx_dup',
              taskId: 'task-dup',
              state: 'working',
              host: 'remote'
            },
            { dispatchId: 'ctx_remote_only', taskId: 'task-r', state: 'working', host: 'local' }
          ]
        : [
            {
              dispatchId: 'ctx_dup',
              taskId: 'task-dup',
              state: 'working',
              agent: 'opencode',
              workspace: 'wt-remote',
              host: 'local',
              terminal: 'term-1',
              coordinatedFrom: 'backend'
            }
          ]
      cb(null, JSON.stringify({ ok: true, result: { workers } }), '')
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
  const workers = await bridge.workerList(true)
  const merged = workers.find((worker) => worker.dispatchId === 'ctx_dup')
  assert.equal(workers.filter((worker) => worker.dispatchId === 'ctx_dup').length, 1)
  assert.equal(merged?.agent, 'opencode')
  assert.equal(merged?.workspace, 'wt-remote')
  assert.equal(merged?.host, 'local')
  assert.equal(bridge.workerScopeFor('ctx_dup'), 'local')
  assert.equal(bridge.workerScopeFor('ctx_remote_only'), 'remote')
})

test('mapWithConcurrency respeita o teto de spawns simultâneos e mantém a ordem', async () => {
  let active = 0
  let maxActive = 0
  const values = Array.from({ length: 12 }, (_, index) => index)
  const result = await mapWithConcurrency(values, 4, async (value) => {
    active += 1
    maxActive = Math.max(maxActive, active)
    await new Promise((resolve) => setTimeout(resolve, 5))
    active -= 1
    return value * 2
  })
  assert.equal(maxActive, 4, 'nunca passa de 4 execuções simultâneas')
  assert.deepEqual(result, values.map((value) => value * 2))
})

test('CLI_CONCURRENCY fica no intervalo de 3 a 4 spawns simultâneos', () => {
  assert.ok(CLI_CONCURRENCY >= 3 && CLI_CONCURRENCY <= 4)
})

test('chamadas remotas usam timeout maior que as locais', async () => {
  const timeouts: (number | undefined)[] = []
  const exec = ((_file: string, _args: string[], options: { timeout?: number }, cb: Function) => {
    timeouts.push(options?.timeout)
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false,
    timeoutMs: 8000,
    remoteTimeoutMs: 15000
  })
  await bridge.workerList(true)
  await bridge.hostList(true)
  assert.equal(timeouts[0], 15000, 'workerList remoto usa o timeout remoto')
  assert.equal(timeouts[1], 8000, 'host list local mantém o timeout curto')
})

test('botItems preserva a esteira em falha transitória e avisa nos diagnostics', async () => {
  let failing = false
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    if (failing) {
      cb(
        Object.assign(new Error('remote_runtime_unavailable'), {
          code: 'EIO',
          stderr: ''
        }),
        '',
        ''
      )
      return
    }
    cb(null, JSON.stringify({ ok: true, result: { items: [{ number: 1, title: 'Entregar' }] } }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })

  const first = await bridge.botItems('Dev Bot', true)
  assert.equal(first.length, 1)

  failing = true
  const stale = await bridge.botItems('Dev Bot', true)
  assert.equal(stale.length, 1, 'falha transitória não apaga os itens da esteira')
  assert.match(bridge.diagnostics() ?? '', /dados em cache \(degradados\)/)
  assert.match(bridge.diagnostics() ?? '', /CLI: EIO/)
})

test('resposta vazia bem-sucedida atualiza o cache e não fica presa no stale', async () => {
  let payload = { items: [{ number: 1, title: 'Entregar' }] }
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    cb(null, JSON.stringify({ ok: true, result: payload }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })

  assert.equal((await bridge.botItems('Dev Bot', true)).length, 1)
  payload = { items: [] }
  assert.equal(
    (await bridge.botItems('Dev Bot', true)).length,
    0,
    'lista vazia legítima substitui o último snapshot válido'
  )
  assert.doesNotMatch(bridge.diagnostics() ?? '', /dados em cache/)
})

test('workerList e worktreePs preservam workers/worktrees válidos em falha remota', async () => {
  let failing = false
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    if (failing) {
      cb(Object.assign(new Error('remote_runtime_unavailable'), { code: 'EIO' }), '', '')
      return
    }
    if (args.includes('worker-list')) {
      cb(
        null,
        JSON.stringify({ ok: true, result: { workers: [{ dispatchId: 'd-1', taskId: 't', state: 'working' }] } })
      )
      return
    }
    cb(
      null,
      JSON.stringify({ ok: true, result: { worktrees: [{ worktreeId: 'wt-1', bot: 'Dev Bot' }] } })
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })

  assert.equal((await bridge.workerList(true)).length, 1)
  assert.equal((await bridge.worktreePs(true)).length, 1)

  failing = true
  assert.equal((await bridge.workerList(true)).length, 1, 'workers válidos preservados')
  assert.equal((await bridge.worktreePs(true)).length, 1, 'worktrees válidas preservadas')
  assert.match(bridge.diagnostics() ?? '', /dados em cache \(degradados\)/)
})

test('remoteHostId preserva o hostId canônico quando o host list falha', async () => {
  let failing = false
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    if (failing) {
      cb(Object.assign(new Error('remote_runtime_unavailable'), { code: 'EIO' }), '', '')
      return
    }
    cb(
      null,
      JSON.stringify({
        ok: true,
        result: {
          hosts: [{ kind: 'environment', name: TARGET, id: 'abc', selector: `--environment ${TARGET}` }]
        }
      })
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })

  assert.equal(await bridge.remoteHostId(true), 'runtime:abc')
  failing = true
  assert.equal(await bridge.remoteHostId(true), 'runtime:abc', 'hostId válido preservado na falha')
})

test('extractStdoutFailureDetail lê JSON ok:false, texto puro e stdout vazio', () => {
  assert.equal(
    extractStdoutFailureDetail(
      '{"ok":false,"error":{"code":"remote_runtime_unavailable","message":"Could not connect to the remote Orca runtime."}}'
    ),
    'remote_runtime_unavailable: Could not connect to the remote Orca runtime.'
  )
  assert.equal(extractStdoutFailureDetail('{"ok":false,"error":"argumento inválido"}'), 'argumento inválido')
  assert.equal(
    extractStdoutFailureDetail('erro: remote_runtime_unavailable: Could not connect'),
    'erro: remote_runtime_unavailable: Could not connect'
  )
  assert.equal(extractStdoutFailureDetail('   \n '), undefined)
})

test('stderr vazio + stdout JSON ok:false registra código e mensagem no diagnostics', async () => {
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    const error = Object.assign(new Error('exit 1'), { code: 1 })
    cb(
      error,
      '{"ok":false,"error":{"code":"remote_runtime_unavailable","message":"Could not connect to the remote Orca runtime."}}',
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })
  await assert.rejects(bridge.workerList(true))
  const diagnostics = bridge.diagnostics() ?? ''
  assert.match(diagnostics, /CLI: 1/)
  assert.match(diagnostics, /remote_runtime_unavailable/)
  assert.match(diagnostics, /Could not connect to the remote Orca runtime\./)
})

test('stderr vazio + stdout texto simples registra a linha útil no diagnostics', async () => {
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    const error = Object.assign(new Error('exit 1'), { code: 1 })
    cb(error, 'erro: remote_runtime_unavailable: falha no túnel remota', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })
  await assert.rejects(bridge.workerList(true))
  assert.match(bridge.diagnostics() ?? '', /falha no túnel remota/)
})

test('botListLocalFailed: falha local com remoto OK expõe fallback e limpa ao recuperar/invalidar', async () => {
  let localFails = true
  const clock = { now: 1_000 }
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    const remote = args.includes('--environment')
    if (args[0] === 'bot' && args[1] === 'list') {
      if (!remote && localFails) {
        cb(Object.assign(new Error('timeout no cli local'), { code: 'ETIMEDOUT' }), '', '')
        return
      }
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            bots: remote
              ? [
                  { id: 'remote-bot-1', name: 'Remote Bot One', agent: 'opencode' },
                  { id: 'remote-paused-1', name: 'Local Bot One', agent: 'opencode', paused: true }
                ]
              : [{ id: 'local-bot-1', name: 'Local Bot One', agent: 'opencode' }]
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
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'remote-host-a',
    includeLocalBots: true,
    now: () => clock.now
  })

  assert.equal(bridge.botListLocalFailed(), false)
  const bots = await bridge.botList(true)
  assert.equal(bridge.botListLocalFailed(), true)
  assert.deepEqual(
    bots.map((bot) => bot.id).sort(),
    ['remote-bot-1', 'remote-paused-1']
  )
  const diagnostics = bridge.diagnostics() ?? ''
  assert.match(diagnostics, /@ local/)
  assert.doesNotMatch(diagnostics, /@ remote-host-a/)

  localFails = false
  clock.now += 1_000
  await bridge.botList(true)
  assert.equal(bridge.botListLocalFailed(), false)

  clock.now += TTL.bots + 1
  localFails = true
  const stale = await bridge.botList(true)
  assert.equal(
    bridge.botListLocalFailed(),
    true,
    'falha local com último valor válido (stale) ainda conta como falha do ciclo'
  )
  assert.ok(stale.some((bot) => bot.id === 'local-bot-1'), 'stale local preserva o bot local')
  assert.equal(stale.some((bot) => bot.id === 'remote-paused-1'), false)

  bridge.invalidate()
  assert.equal(bridge.botListLocalFailed(), false)

  const remoteOnly = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'remote-host-a',
    includeLocalBots: false,
    now: () => clock.now
  })
  await remoteOnly.botList(true)
  assert.equal(remoteOnly.botListLocalFailed(), false)
})

test('botList local descobre bots ativos com server sem opt-in e roteia cada ambiente pareado', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    if (args[0] === 'bot' && args[1] === 'list') {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            bots: [
              { id: 'l1', name: 'Local Bot', agent: 'opencode', paused: false, chats: { count: 1 } },
              {
                id: 'r1',
                name: 'Studio Bot',
                agent: 'opencode',
                paused: false,
                server: { name: 'remote-studio', on: 'studio-env' }
              },
              {
                id: 'r2',
                name: 'Runner Bot',
                agent: 'antigravity',
                server: { name: 'eu-runner', on: 'runner-id' }
              },
              {
                id: 'r-paused',
                name: 'Legacy Paused',
                agent: 'opencode',
                paused: true,
                server: { name: 'remote-studio', on: 'studio-env' }
              }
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
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: true
  })

  const bots = await bridge.botList(true)
  assert.deepEqual(bots.map((bot) => bot.id), ['l1', 'r1', 'r2'])
  assert.equal(
    calls.filter((args) => args[0] === 'bot' && args[1] === 'list').length,
    1,
    'descoberta local usa só o bot list sem --environment'
  )
  assert.equal(calls.some((args) => args.includes('--environment')), false)
  assert.equal(bridge.botScopeFor('Local Bot', 'l1'), 'local')
  assert.equal(bridge.botEnvironmentFor('Local Bot', 'l1'), null)
  assert.equal(bridge.botScopeFor('Studio Bot', 'r1'), 'remote')
  assert.equal(bridge.botEnvironmentFor('Studio Bot', 'r1'), 'studio-env')
  assert.equal(bridge.botScopeFor('Runner Bot', 'r2'), 'remote')
  assert.equal(bridge.botEnvironmentFor('Runner Bot', 'r2'), 'runner-id')
  assert.equal(bots.find((bot) => bot.id === 'r1')?.server?.name, 'remote-studio')
})

test('botList local: homônimo remoto pausado nunca sobrescreve, duplica ou corrompe bot local ativo', async () => {
  const localActiveWithRemotePaused = (shareId: boolean) => {
    const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
      if (args[0] === 'bot' && args[1] === 'list') {
        cb(
          null,
          JSON.stringify({
            ok: true,
            result: {
              bots: [
                { id: shareId ? 'same-id' : 'l1', name: 'Shared Bot', agent: 'opencode', paused: false },
                {
                  id: shareId ? 'same-id' : 'r-paused',
                  name: 'Shared Bot',
                  agent: 'opencode',
                  paused: true,
                  server: { name: 'remote-studio', on: 'studio-env' }
                }
              ]
            }
          }),
          ''
        )
        return
      }
      cb(null, '{"ok":true,"result":{}}', '')
    }) as unknown as typeof execFile
    return createBridge({
      platform: 'linux',
      command: 'orca',
      execFile: exec,
      targetEnvironment: 'local',
      includeLocalBots: true
    })
  }

  for (const shareId of [false, true]) {
    const bridge = localActiveWithRemotePaused(shareId)
    const bots = await bridge.botList(true)
    assert.equal(bots.length, 1, `shareId=${shareId}: só o bot local ativo permanece`)
    const local = bots[0]
    assert.equal(local.name, 'Shared Bot')
    assert.equal(local.paused, false)
    assert.equal(local.server, undefined, 'bot local não pode herdar server do remoto pausado')
    assert.equal(bridge.botScopeFor('Shared Bot', local.id), 'local')
    assert.equal(bridge.botScopeFor('Shared Bot'), 'local')
    assert.equal(bridge.botEnvironmentFor('Shared Bot', local.id), null)
  }
})

test('botList local preserva bot remoto ativo sem nome de ambiente como ssh fallback (sem hostId privado)', async () => {
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    if (args[0] === 'bot' && args[1] === 'list') {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            bots: [
              { id: 'r-unnamed', name: 'Unnamed Bot', agent: 'opencode', server: {} },
              {
                id: 'r-name-only',
                name: 'Name Only Bot',
                agent: 'opencode',
                server: { name: 'gpu-cloud', on: '' }
              }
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
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: true
  })

  const bots = await bridge.botList(true)
  assert.deepEqual(bots.map((bot) => bot.id), ['r-unnamed', 'r-name-only'])
  assert.equal(bridge.botScopeFor('Unnamed Bot', 'r-unnamed'), 'remote')
  assert.equal(bridge.botEnvironmentFor('Unnamed Bot', 'r-unnamed'), null)
  assert.equal(bridge.botScopeFor('Name Only Bot', 'r-name-only'), 'remote')
  assert.equal(bridge.botEnvironmentFor('Name Only Bot', 'r-name-only'), 'gpu-cloud')
  assert.equal(botServerLabel({ server: { name: 'remote-studio', on: 'studio-env' } }), 'remote-studio')
  assert.equal(botServerLabel({ server: { name: '', on: 'eu-runner' } }), 'eu-runner')
  assert.equal(botServerLabel({ server: {} }), null)
  assert.equal(botServerLabel(null), null)
})

test('noteFailure: chamada local não culpa o ambiente remoto configurado no diagnostics', async () => {
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    cb(Object.assign(new Error('falha sintetica'), { code: 'EIO' }), '', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'remote-host-a',
    includeLocalBots: true
  })

  await assert.rejects(bridge.botItems('local-bot-1', true, 'local'))
  const localDiagnostics = bridge.diagnostics() ?? ''
  assert.match(localDiagnostics, /@ local/)
  assert.doesNotMatch(localDiagnostics, /@ remote-host-a/)
  assert.match(localDiagnostics, /falha sintetica/)

  bridge.invalidate()
  await assert.rejects(bridge.botItems('remote-bot-1', true, 'remote'))
  const remoteDiagnostics = bridge.diagnostics() ?? ''
  assert.match(remoteDiagnostics, /@ remote-host-a/)
  assert.doesNotMatch(remoteDiagnostics, /@ local/)
})
