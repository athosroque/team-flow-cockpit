import { assert, test } from 'orca/testing'
import {
  applyOverlayToBotRecord,
  defaultLocalOverlayPath,
  expandHomePath,
  loadLocalOverlay,
  parseLocalOverlay
} from './local-overlay'
import { encodePng } from './png'
import type { BotFsRecord } from '../types'

function record(overrides: Partial<BotFsRecord> = {}): BotFsRecord {
  return {
    folder: 'bot-folder',
    id: 'bot-id',
    name: 'Bot Name',
    agent: 'opencode',
    avatarRaw: null,
    avatarColor: null,
    generatedOverMascot: null,
    avatarRevision: null,
    avatarPngPath: null,
    avatarMtimeMs: null,
    avatarSize: null,
    avatar: { kind: 'fallback', src: null },
    ...overrides
  }
}

test('overlay local é opcional e silencioso quando ausente, vazio ou inválido', async () => {
  assert.deepEqual(await loadLocalOverlay({ configPath: '/tmp/a.json', readTextFile: async () => null }), {})
  assert.deepEqual(await loadLocalOverlay({ configPath: '/tmp/a.json', readTextFile: async () => '' }), {})
  assert.deepEqual(await loadLocalOverlay({ configPath: '/tmp/a.json', readTextFile: async () => 'not-json' }), {})
  assert.deepEqual(await loadLocalOverlay({ configPath: '/tmp/a.json', readTextFile: async () => '[]' }), {})
  assert.deepEqual(
    await loadLocalOverlay({
      configPath: '/tmp/a.json',
      readTextFile: async () => JSON.stringify({ botRoles: [], ownerName: 42 })
    }),
    {}
  )
})

test('overlay local usa caminho explícito e carrega campos suportados', async () => {
  let requestedPath = ''
  const overlay = await loadLocalOverlay({
    configPath: 'C:/local/overlay.json',
    readTextFile: async (filePath) => {
      requestedPath = filePath
      return JSON.stringify({
        ownerName: '  Alice  ',
        remoteLabel: 'Workstation',
        targetEnvironment: '  my-remote-host  ',
        botRoles: { 'bot-folder': 'Papel customizado' },
        botAccents: { 'Bot Name': '#112233' },
        botStages: { 'Bot Name': 'integration' },
        stageLabels: { integration: '3·Entrega' },
        botAvatars: {},
        unknownField: 'ignored'
      })
    }
  })
  assert.equal(requestedPath, 'C:/local/overlay.json')
  assert.equal(overlay.ownerName, 'Alice')
  assert.equal(overlay.remoteLabel, 'Workstation')
  assert.equal(overlay.targetEnvironment, 'my-remote-host')
  assert.deepEqual(overlay.botRoles, { 'bot-folder': 'Papel customizado' })
  assert.deepEqual(overlay.botAccents, { 'Bot Name': '#112233' })
  assert.deepEqual(overlay.botStages, { 'Bot Name': 'integration' })
  assert.deepEqual(overlay.stageLabels, { integration: '3·Entrega' })
  assert.equal('botAvatars' in overlay, false)
})

test('overlay local aceita targetEnvironment opcional e normaliza sem alterar comportamento quando ausente', async () => {
  const absent = await parseLocalOverlay({ ownerName: 'Alice' })
  assert.equal('targetEnvironment' in absent, false)

  const normalized = await parseLocalOverlay({ targetEnvironment: '  my-remote-host  ' })
  assert.equal(normalized.targetEnvironment, 'my-remote-host')

  const blank = await parseLocalOverlay({ targetEnvironment: '   ' })
  assert.equal('targetEnvironment' in blank, false)

  const invalid = await parseLocalOverlay({ targetEnvironment: 42 })
  assert.equal('targetEnvironment' in invalid, false)
})

test('overlay local reduz botAvatars locais para data URL e ignora avatar inválido', async () => {
  const seenPaths: string[] = []
  const overlay = await parseLocalOverlay(
    {
      botAvatars: {
        'bot-folder': 'avatars/custom.png',
        broken: 'avatars/missing.png'
      }
    },
    {
      baseDir: '/base',
      avatarDataUrl: async (filePath) => {
        seenPaths.push(filePath)
        return filePath.replace(/\\/g, '/').endsWith('custom.png')
          ? 'data:image/png;base64,AAAA'
          : null
      }
    }
  )
  assert.deepEqual(overlay.botAvatars, { 'bot-folder': 'data:image/png;base64,AAAA' })
  assert.equal(seenPaths.length, 2)
})

test('overlay local fica desligado por padrão (não lê disco quando configPath está vazio)', async () => {
  let called = 0
  const overlay = await loadLocalOverlay({
    configPath: '',
    homeDir: '/home/user',
    readTextFile: async () => {
      called += 1
      return JSON.stringify({ ownerName: 'Alice' })
    }
  })
  assert.equal(called, 0)
  assert.deepEqual(overlay, {})

  const whitespace = await loadLocalOverlay({
    configPath: '   ',
    homeDir: '/home/user',
    readTextFile: async () => {
      called += 1
      return JSON.stringify({ ownerName: 'Alice' })
    }
  })
  assert.equal(called, 0)
  assert.deepEqual(whitespace, {})

  assert.equal(
    defaultLocalOverlayPath('/home/user').replace(/\\/g, '/').endsWith('/.orca/team-flow-cockpit.local.json'),
    true
  )
})

test('expandHomePath e loadLocalOverlay expandem ~ cross-OS (Windows, macOS, Linux)', async () => {
  assert.equal(expandHomePath('', '/home/alice'), '')
  assert.equal(expandHomePath('~', '/home/alice'), '/home/alice')
  assert.equal(
    expandHomePath('~/.orca/team-flow-cockpit.local.json', '/home/alice').replace(/\\/g, '/'),
    '/home/alice/.orca/team-flow-cockpit.local.json'
  )
  assert.equal(
    expandHomePath('~\\.orca\\overlay.json', 'C:\\Users\\alice').replace(/\\/g, '/'),
    'C:/Users/alice/.orca/overlay.json'
  )
  assert.equal(expandHomePath('/etc/overlay.json', '/home/alice'), '/etc/overlay.json')

  let requestedPath = ''
  const overlay = await loadLocalOverlay({
    configPath: '~/.orca/team-flow-cockpit.local.json',
    homeDir: '/Users/alice',
    readTextFile: async (filePath) => {
      requestedPath = filePath
      return JSON.stringify({ ownerName: 'Alice' })
    }
  })
  assert.equal(
    requestedPath.replace(/\\/g, '/'),
    '/Users/alice/.orca/team-flow-cockpit.local.json'
  )
  assert.equal(overlay.ownerName, 'Alice')
})

test('applyOverlayToBotRecord casa pasta, id e nome sem diferenciar caixa', () => {
  const base = record()
  assert.equal(applyOverlayToBotRecord(base, {}), base)

  const byFolder = applyOverlayToBotRecord(base, {
    botRoles: { 'BOT-FOLDER': 'Papel por pasta' },
    botAccents: { 'BOT-FOLDER': '#010203' },
    botAvatars: { 'BOT-FOLDER': 'data:image/png;base64,AAAA' }
  })
  assert.equal(byFolder.fullRoleLabel, 'Papel por pasta')
  assert.equal(byFolder.avatarColor, '#010203')
  assert.deepEqual(byFolder.avatar, { kind: 'data', src: 'data:image/png;base64,AAAA' })

  const byId = applyOverlayToBotRecord(base, { botRoles: { 'BOT-ID': 'Papel por id' } })
  assert.equal(byId.fullRoleLabel, 'Papel por id')

  const byName = applyOverlayToBotRecord(base, { botAccents: { 'bot name': '#abcdef' } })
  assert.equal(byName.avatarColor, '#abcdef')
  assert.deepEqual(byName.avatar, base.avatar)
})


test('overlay local converte PNG real de botAvatars via pngToDataUrl sem arquivo externo', async () => {
  const png = encodePng({ width: 2, height: 2, data: new Uint8Array(2 * 2 * 4).fill(200) })
  const overlay = await parseLocalOverlay(
    { botAvatars: { 'bot-folder': 'local.png' } },
    { baseDir: '/base', readAvatarFile: async () => png }
  )
  assert.match(overlay.botAvatars?.['bot-folder'] ?? '', /^data:image\/png;base64,/)
})
