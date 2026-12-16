// Testes do leitor SSH de avatares remotos: parsing, TTL, cache-busting incremental,
// fallback seguro e executável explícito no Windows. Nenhum SSH real é executado.
import { execFile } from 'node:child_process'
import { assert, test } from 'orca/testing'
import { encodePng, pngToDataUrl } from './png'
import {
  clearRemoteBotAvatarCache,
  loadRemoteBotRecords,
  parseRemoteBotMetadata,
  REMOTE_CACHE_TTL_MS,
  REMOTE_SSH_TIMEOUT_MS,
  remoteSshExecutable
} from './remote-bot-avatars'

const PROD_ID = '00000000-0000-4000-8000-000000000007'
const CEB_ID = '00000000-0000-4000-8000-000000000006'

interface MockCall {
  file: string
  args: string[]
  options: Record<string, unknown>
}

type MockResult = { error?: unknown; stdout?: string }

function createMock(
  handler: (call: MockCall, index: number) => MockResult
): { calls: MockCall[]; exec: typeof execFile } {
  const calls: MockCall[] = []
  const exec = ((
    file: string,
    args: string[],
    options: Record<string, unknown>,
    callback: (error: unknown, stdout: string, stderr: string) => void
  ) => {
    const call = { file, args, options }
    calls.push(call)
    const result = handler(call, calls.length - 1)
    if (result.error) callback(result.error, '', 'ssh error')
    else callback(null, result.stdout ?? '', '')
  }) as unknown as typeof execFile
  return { calls, exec }
}

/** Extrai as pastas do passo 2 (avatares); `null` quando a chamada é o passo 1 (metadados). */
function requestedAvatarFolders(args: string[]): string[] | null {
  const command = args[args.length - 1] ?? ''
  const match = command.match(/\| base64 -d\)" ([A-Za-z0-9+/=]+);/)
  if (!match) return null
  return JSON.parse(Buffer.from(match[1], 'base64').toString('utf8')) as string[]
}

function samplePng(seed: number): Buffer {
  const size = 4
  const data = new Uint8Array(size * size * 4)
  for (let index = 0; index < size * size; index += 1) {
    data[index * 4] = (seed * 40 + index) % 256
    data[index * 4 + 1] = (seed * 17) % 256
    data[index * 4 + 2] = (seed * 91) % 256
    data[index * 4 + 3] = 255
  }
  return encodePng({ width: size, height: size, data })
}

function metadataEntry(overrides: {
  folder: string
  id?: string | null
  name?: string | null
  agent?: string | null
  avatar?: string | null
  avatarColor?: string | null
  avatarRevision?: number | null
  specialty?: string | null
  generatedOverMascot?: string | null
  launchModel?: string | null
  launchEffort?: string | null
  mtimeMs?: number | null
  size?: number | null
}): Record<string, unknown> {
  return {
    folder: overrides.folder,
    id: overrides.id === undefined ? null : overrides.id,
    name: overrides.name === undefined ? overrides.folder : overrides.name,
    agent: overrides.agent === undefined ? 'opencode' : overrides.agent,
    avatar: overrides.avatar === undefined ? 'upload:seed' : overrides.avatar,
    avatarColor: overrides.avatarColor === undefined ? '#0284c7' : overrides.avatarColor,
    avatarRevision: overrides.avatarRevision === undefined ? 1 : overrides.avatarRevision,
    specialty: overrides.specialty === undefined ? null : overrides.specialty,
    generatedOverMascot:
      overrides.generatedOverMascot === undefined ? null : overrides.generatedOverMascot,
    launchModel: overrides.launchModel === undefined ? null : overrides.launchModel,
    launchEffort: overrides.launchEffort === undefined ? null : overrides.launchEffort,
    mtimeMs: overrides.mtimeMs === undefined ? null : overrides.mtimeMs,
    size: overrides.size === undefined ? null : overrides.size
  }
}

test('parseRemoteBotMetadata: extrai bot.json e stat de avatar.png ignorando inválidos', () => {
  const entries = parseRemoteBotMetadata(
    JSON.stringify([
      {
        folder: 'build-bot',
        id: PROD_ID,
        name: 'Build Bot',
        agent: 'opencode',
        avatar: 'upload:abc',
        avatarColor: '#0284c7',
        avatarRevision: 3,
        specialty: 'Slicer A1 · Blender',
        generatedOverMascot: null,
        launchModel: 'opencode-go/deepseek-v4.1-flash',
        launchEffort: 'high',
        mtimeMs: 1234.5,
        size: 5678
      },
      {
        folder: 'sem-avatar',
        id: 'bot-x',
        name: 'Sem Avatar',
        agent: 'opencode',
        avatar: 'mascot:A1',
        avatarColor: null,
        avatarRevision: null,
        specialty: null,
        generatedOverMascot: 'mascot:A1',
        mtimeMs: null,
        size: null
      },
      { name: 'sem folder' },
      null,
      'texto'
    ])
  )
  assert.equal(entries.length, 2)
  assert.deepEqual(entries[0], {
    folder: 'build-bot',
    id: PROD_ID,
    name: 'Build Bot',
    agent: 'opencode',
    avatar: 'upload:abc',
    avatarColor: '#0284c7',
    avatarRevision: 3,
    specialty: 'Slicer A1 · Blender',
    generatedOverMascot: null,
    launchModel: 'opencode-go/deepseek-v4.1-flash',
    launchEffort: 'high',
    mtimeMs: 1234.5,
    size: 5678
  })
  assert.equal(entries[1].folder, 'sem-avatar')
  assert.equal(entries[1].generatedOverMascot, 'mascot:A1')
  assert.equal(entries[1].launchModel, null)
  assert.equal(entries[1].launchEffort, null)
  assert.equal(entries[1].mtimeMs, null)
  assert.equal(entries[1].size, null)
  assert.equal(entries[1].avatarRevision, null)

  const nested = parseRemoteBotMetadata(
    JSON.stringify([
      {
        folder: 'nested-bot',
        launch: { model: 'claude-opus-4-6', options: { effort: 'medium' } }
      }
    ])
  )
  assert.equal(nested[0].launchModel, 'claude-opus-4-6')
  assert.equal(nested[0].launchEffort, 'medium')
})

test('cache TTL de 120s evita SSH em polls normais e reconsulta com force ou TTL expirado', async () => {
  const target = 'env-ttl'
  clearRemoteBotAvatarCache()
  let now = 5_000_000
  const png = samplePng(1)
  const expectedDataUrl = pngToDataUrl(png, 64)
  const metadata = [
    metadataEntry({
      folder: 'build-bot',
      id: PROD_ID,
      name: 'Build Bot',
      agent: 'opencode',
      avatar: 'upload:prod',
      avatarColor: '#0284c7',
      avatarRevision: 4,
      specialty: 'Slicer A1 · Blender',
      launchModel: 'opencode-go/deepseek-v4.1-flash',
      launchEffort: 'high',
      mtimeMs: 1111,
      size: 2222
    })
  ]
  const avatarRequests: string[][] = []
  const { calls, exec } = createMock((call) => {
    const requested = requestedAvatarFolders(call.args)
    if (!requested) return { stdout: JSON.stringify(metadata) }
    avatarRequests.push(requested)
    return {
      stdout: JSON.stringify(
        requested.map((folder) => ({ folder, data: png.toString('base64') }))
      )
    }
  })
  const options = { execFile: exec, platform: 'linux' as const, now: () => now }

  const first = await loadRemoteBotRecords(target, options)
  assert.equal(calls.length, 2)
  assert.equal(first.length, 1)
  const record = first[0]
  assert.equal(record.folder, 'build-bot')
  assert.equal(record.id, PROD_ID)
  assert.equal(record.name, 'Build Bot')
  assert.equal(record.agent, 'opencode')
  assert.equal(record.avatar.kind, 'data')
  assert.equal(record.avatar.src, expectedDataUrl)
  assert.equal(record.avatarRaw, 'upload:prod')
  assert.equal(record.avatarColor, '#0284c7')
  assert.equal(record.avatarRevision, 4)
  assert.equal(record.avatarMtimeMs, 1111)
  assert.equal(record.avatarSize, 2222)
  assert.equal(record.fullRoleLabel, 'Slicer A1 · Blender')
  assert.equal(record.rawAgent, 'opencode')
  assert.equal(record.launchModel, 'opencode-go/deepseek-v4.1-flash')
  assert.equal(record.launchEffort, 'high')
  assert.deepEqual(avatarRequests, [['build-bot']])

  now += REMOTE_CACHE_TTL_MS - 1
  const second = await loadRemoteBotRecords(target, options)
  assert.equal(calls.length, 2)
  assert.equal(second[0].avatar.src, expectedDataUrl)

  now += 1
  const third = await loadRemoteBotRecords(target, options)
  assert.equal(calls.length, 3)
  assert.equal(avatarRequests.length, 1)
  assert.equal(third[0].avatar.src, expectedDataUrl)

  const fourth = await loadRemoteBotRecords(target, { ...options, force: true })
  assert.equal(calls.length, 4)
  assert.equal(avatarRequests.length, 1)
  assert.equal(fourth[0].avatar.src, expectedDataUrl)
})

test('cache-busting incremental só baixa avatar.png quando mtimeMs/size/avatarRevision muda', async () => {
  const target = 'env-bust'
  clearRemoteBotAvatarCache()
  const pngs = {
    a: samplePng(1),
    b: samplePng(2),
    c: samplePng(3),
    d: samplePng(4),
    e: samplePng(5),
    f: samplePng(6)
  }
  let metadata = [
    metadataEntry({
      folder: 'build-bot',
      id: PROD_ID,
      name: 'Build Bot',
      avatarRevision: 1,
      mtimeMs: 100,
      size: 10
    }),
    metadataEntry({
      folder: 'crawler-bot',
      id: CEB_ID,
      name: 'Crawler Bot',
      avatarRevision: 1,
      mtimeMs: 200,
      size: 20
    })
  ]
  let avatarByFolder: Record<string, Buffer> = {
    'build-bot': pngs.a,
    'crawler-bot': pngs.b
  }
  const avatarRequests: string[][] = []
  const { calls, exec } = createMock((call) => {
    const requested = requestedAvatarFolders(call.args)
    if (!requested) return { stdout: JSON.stringify(metadata) }
    avatarRequests.push(requested)
    return {
      stdout: JSON.stringify(
        requested
          .filter((folder) => avatarByFolder[folder])
          .map((folder) => ({ folder, data: avatarByFolder[folder].toString('base64') }))
      )
    }
  })
  const options = { execFile: exec, platform: 'linux' as const, now: () => 1_000 }

  const initial = await loadRemoteBotRecords(target, options)
  assert.equal(calls.length, 2)
  assert.deepEqual([...avatarRequests[0]].sort(), ['build-bot', 'crawler-bot'])
  assert.equal(
    initial.find((record) => record.folder === 'build-bot')?.avatar.src,
    pngToDataUrl(pngs.a, 64)
  )
  assert.equal(
    initial.find((record) => record.folder === 'crawler-bot')?.avatar.src,
    pngToDataUrl(pngs.b, 64)
  )

  metadata = [
    metadataEntry({
      folder: 'build-bot',
      id: PROD_ID,
      name: 'Build Bot',
      avatarRevision: 1,
      mtimeMs: 100,
      size: 10
    }),
    metadataEntry({
      folder: 'crawler-bot',
      id: CEB_ID,
      name: 'Crawler Bot',
      avatarRevision: 2,
      mtimeMs: 200,
      size: 20
    })
  ]
  avatarByFolder = { 'crawler-bot': pngs.c }
  const revisionChanged = await loadRemoteBotRecords(target, { ...options, force: true })
  assert.equal(calls.length, 4)
  assert.deepEqual(avatarRequests[1], ['crawler-bot'])
  assert.equal(
    revisionChanged.find((record) => record.folder === 'build-bot')?.avatar.src,
    pngToDataUrl(pngs.a, 64)
  )
  assert.equal(
    revisionChanged.find((record) => record.folder === 'crawler-bot')?.avatar.src,
    pngToDataUrl(pngs.c, 64)
  )

  metadata = [
    metadataEntry({
      folder: 'build-bot',
      id: PROD_ID,
      name: 'Build Bot',
      avatarRevision: 1,
      mtimeMs: 101,
      size: 10
    }),
    metadataEntry({
      folder: 'crawler-bot',
      id: CEB_ID,
      name: 'Crawler Bot',
      avatarRevision: 2,
      mtimeMs: 200,
      size: 20
    })
  ]
  avatarByFolder = { 'build-bot': pngs.d }
  const mtimeChanged = await loadRemoteBotRecords(target, { ...options, force: true })
  assert.equal(calls.length, 6)
  assert.deepEqual(avatarRequests[2], ['build-bot'])
  assert.equal(
    mtimeChanged.find((record) => record.folder === 'build-bot')?.avatar.src,
    pngToDataUrl(pngs.d, 64)
  )
  assert.equal(
    mtimeChanged.find((record) => record.folder === 'crawler-bot')?.avatar.src,
    pngToDataUrl(pngs.c, 64)
  )

  metadata = [
    metadataEntry({
      folder: 'build-bot',
      id: PROD_ID,
      name: 'Build Bot',
      avatarRevision: 1,
      mtimeMs: 101,
      size: 11
    }),
    metadataEntry({
      folder: 'crawler-bot',
      id: CEB_ID,
      name: 'Crawler Bot',
      avatarRevision: 2,
      mtimeMs: 200,
      size: 20
    })
  ]
  avatarByFolder = { 'build-bot': pngs.e }
  const sizeChanged = await loadRemoteBotRecords(target, { ...options, force: true })
  assert.equal(calls.length, 8)
  assert.deepEqual(avatarRequests[3], ['build-bot'])
  assert.equal(
    sizeChanged.find((record) => record.folder === 'build-bot')?.avatar.src,
    pngToDataUrl(pngs.e, 64)
  )
  assert.equal(
    sizeChanged.find((record) => record.folder === 'crawler-bot')?.avatar.src,
    pngToDataUrl(pngs.c, 64)
  )

  metadata = [
    metadataEntry({
      folder: 'build-bot',
      id: PROD_ID,
      name: 'Build Bot',
      avatarRevision: 2,
      mtimeMs: 101,
      size: 11
    }),
    metadataEntry({
      folder: 'crawler-bot',
      id: CEB_ID,
      name: 'Crawler Bot',
      avatarRevision: 2,
      mtimeMs: 200,
      size: 20
    })
  ]
  avatarByFolder = { 'build-bot': pngs.f }
  const secondRevision = await loadRemoteBotRecords(target, { ...options, force: true })
  assert.equal(calls.length, 10)
  assert.deepEqual(avatarRequests[4], ['build-bot'])
  assert.equal(
    secondRevision.find((record) => record.folder === 'build-bot')?.avatar.src,
    pngToDataUrl(pngs.f, 64)
  )
  assert.equal(
    secondRevision.find((record) => record.folder === 'crawler-bot')?.avatar.src,
    pngToDataUrl(pngs.c, 64)
  )

  const unchanged = await loadRemoteBotRecords(target, { ...options, force: true })
  assert.equal(calls.length, 11)
  assert.equal(avatarRequests.length, 5)
  assert.equal(
    unchanged.find((record) => record.folder === 'build-bot')?.avatar.src,
    pngToDataUrl(pngs.f, 64)
  )
  assert.equal(
    unchanged.find((record) => record.folder === 'crawler-bot')?.avatar.src,
    pngToDataUrl(pngs.c, 64)
  )
})

test('falha/timeout do SSH preserva último cache válido ou devolve [] sem lançar erro', async () => {
  const target = 'env-fallback'
  clearRemoteBotAvatarCache()
  const png = samplePng(9)
  const expectedDataUrl = pngToDataUrl(png, 64)
  const metadata = [
    metadataEntry({
      folder: 'build-bot',
      id: PROD_ID,
      name: 'Build Bot',
      avatarRevision: 1,
      mtimeMs: 300,
      size: 30
    })
  ]
  let fail = false
  const { calls, exec } = createMock((call) => {
    const requested = requestedAvatarFolders(call.args)
    if (fail) {
      const timeoutError = Object.assign(new Error('ssh timed out'), {
        code: 'ETIMEDOUT',
        killed: true
      })
      return { error: timeoutError }
    }
    if (!requested) return { stdout: JSON.stringify(metadata) }
    return {
      stdout: JSON.stringify(requested.map((folder) => ({ folder, data: png.toString('base64') })))
    }
  })
  const options = { execFile: exec, platform: 'linux' as const, now: () => 2_000 }

  const first = await loadRemoteBotRecords(target, options)
  assert.equal(calls.length, 2)
  assert.equal(first[0]?.avatar.src, expectedDataUrl)

  fail = true
  const second = await loadRemoteBotRecords(target, { ...options, force: true })
  assert.equal(calls.length, 3)
  assert.equal(second.length, 1)
  assert.equal(second[0]?.avatar.src, expectedDataUrl)

  const never = await loadRemoteBotRecords('env-never', { ...options, force: true })
  assert.deepEqual(never, [])
})

test('onError opcional reporta falha de SSH (metadados/avatares) preservando fallback de cache', async () => {
  clearRemoteBotAvatarCache()
  const target = 'env-diagnostico'
  const png = samplePng(3)
  const expected = pngToDataUrl(png, 64)
  let metadata = [
    metadataEntry({
      folder: 'build-bot',
      id: PROD_ID,
      name: 'Build Bot',
      avatarRevision: 1,
      mtimeMs: 100,
      size: 10
    })
  ]
  let failMetadata = false
  let failAvatars = false
  const { exec } = createMock((call) => {
    const requested = requestedAvatarFolders(call.args)
    if (!requested) {
      if (failMetadata) {
        return { error: Object.assign(new Error('ssh metadata down'), { code: 'EIO' }) }
      }
      return { stdout: JSON.stringify(metadata) }
    }
    if (failAvatars) {
      return { error: Object.assign(new Error('ssh avatars down'), { code: 'EIO' }) }
    }
    return {
      stdout: JSON.stringify(
        requested.map((folder) => ({ folder, data: png.toString('base64') }))
      )
    }
  })
  const events: Array<{ target: string; stage: string; message: string }> = []
  const options = {
    execFile: exec,
    platform: 'linux' as const,
    now: () => 5_000,
    onError: (info: { target: string; stage: string; message: string }) => events.push(info)
  }

  const first = await loadRemoteBotRecords(target, options)
  assert.equal(first[0]?.avatar.src, expected)
  assert.equal(events.length, 0, 'sucesso não chama diagnóstico')

  failMetadata = true
  const cached = await loadRemoteBotRecords(target, { ...options, force: true })
  assert.equal(cached[0]?.avatar.src, expected)
  assert.equal(events.length, 1)
  assert.equal(events[0].target, target)
  assert.equal(events[0].stage, 'metadata')
  assert.match(events[0].message, /ssh metadata down/)

  failMetadata = false
  failAvatars = true
  metadata = [
    metadataEntry({
      folder: 'build-bot',
      id: PROD_ID,
      name: 'Build Bot Novo',
      avatarRevision: 2,
      mtimeMs: 200,
      size: 20
    })
  ]
  const degradedAvatars = await loadRemoteBotRecords(target, { ...options, force: true })
  assert.equal(degradedAvatars[0]?.name, 'Build Bot Novo')
  assert.equal(degradedAvatars[0]?.avatar.src, expected)
  assert.equal(events.length, 2)
  assert.equal(events[1].stage, 'avatars')
  assert.match(events[1].message, /ssh avatars down/)

  // Callback que lança não pode derrubar o fallback de cache.
  failMetadata = true
  const throwingStages: string[] = []
  const stillSafe = await loadRemoteBotRecords(target, {
    ...options,
    force: true,
    onError: (info: { stage: string }) => {
      throwingStages.push(info.stage)
      throw new Error('callback explodiu')
    }
  })
  assert.equal(stillSafe[0]?.name, 'Build Bot Novo')
  assert.equal(stillSafe[0]?.avatar.src, expected)
  assert.deepEqual(throwingStages, ['metadata'])

  const neverEvents: Array<{ stage: string }> = []
  const never = await loadRemoteBotRecords('env-nunca-diagnostico', {
    execFile: exec,
    platform: 'linux',
    now: () => 5_000,
    onError: (info: { stage: string }) => neverEvents.push(info)
  })
  assert.deepEqual(never, [])
  assert.deepEqual(neverEvents, [{ stage: 'metadata', target: 'env-nunca-diagnostico', message: 'ssh metadata down' }])
})

test('win32 usa ssh.exe explícito e alvo local/vazio não spawna SSH', async () => {
  clearRemoteBotAvatarCache()
  assert.equal(REMOTE_CACHE_TTL_MS, 120_000)
  assert.equal(REMOTE_SSH_TIMEOUT_MS, 6_000)
  assert.equal(remoteSshExecutable('win32'), 'C:\\Windows\\System32\\OpenSSH\\ssh.exe')
  assert.equal(remoteSshExecutable('linux'), 'ssh')
  assert.equal(remoteSshExecutable('darwin'), 'ssh')

  const { calls, exec } = createMock(() => ({ stdout: '[]' }))
  assert.deepEqual(
    await loadRemoteBotRecords('local', { execFile: exec, platform: 'win32', now: () => 1 }),
    []
  )
  assert.deepEqual(
    await loadRemoteBotRecords('   ', { execFile: exec, platform: 'win32', now: () => 1 }),
    []
  )
  assert.equal(calls.length, 0)

  await loadRemoteBotRecords('paired-env', {
    execFile: exec,
    platform: 'win32',
    now: () => 1
  })
  assert.equal(calls.length, 1)
  const call = calls[0]
  assert.equal(call.file, 'C:\\Windows\\System32\\OpenSSH\\ssh.exe')
  assert.deepEqual(call.args.slice(0, 5), [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=4',
    'paired-env'
  ])
  assert.equal(call.options.timeout, REMOTE_SSH_TIMEOUT_MS)
  assert.equal(call.options.shell, false)
  assert.equal(call.options.windowsHide, true)
})
