import { assert, test } from 'orca/testing'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')

interface ManifestSetting {
  key: string
  default?: unknown
  type?: string
  enum?: unknown[]
  enumLabels?: string[]
  placeholder?: string
  minimum?: number
  maximum?: number
}

interface Manifest {
  $schema?: string
  version?: string
  publisher?: string
  license?: string
  author?: { name?: string; url?: string }
  repository?: string
  homepage?: string
  icon?: string
  cover?: { path?: string; alt?: string }
  screenshots?: Array<{ path?: string; alt?: string; caption?: string; theme?: string }>
  execution?: string
  capabilities?: Array<{ kind: string }>
  contributes?: { settings?: ManifestSetting[] }
}

function readManifest(): Manifest {
  return JSON.parse(readFileSync(resolve(ROOT, 'orca-plugin.json'), 'utf8')) as Manifest
}

function findSetting(manifest: Manifest, key: string): ManifestSetting | undefined {
  return manifest.contributes?.settings?.find((setting) => setting.key === key)
}

function pngDimensions(buf: Buffer): { width: number; height: number } {
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

function totalImageBytes(dir: string): number {
  let total = 0
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) total += totalImageBytes(full)
    else if (/\.(png|jpe?g|webp|svg)$/i.test(entry)) total += st.size
  }
  return total
}

test('manifesto: campos de publicação, licença, autor e publisher conforme v2', () => {
  const manifest = readManifest()
  assert.match(manifest.$schema ?? '', /^https:\/\/raw\.githubusercontent\.com\/stablyai\/orca\//)
  assert.equal(manifest.version, '1.4.0')
  assert.equal(manifest.publisher === undefined || manifest.publisher === 'athosroque', true)
  assert.equal(manifest.license, 'MIT')
  assert.equal(manifest.author?.name, 'athosroque')
  assert.equal(manifest.author?.url, 'https://github.com/athosroque')
  assert.equal(manifest.repository, 'https://github.com/athosroque/team-flow-cockpit')
  assert.equal(manifest.homepage, 'https://athosroque.github.io/team-flow-cockpit/')
  assert.equal(manifest.icon, 'assets/icon.png')
  assert.equal(manifest.execution, 'trusted-worker')
})

test('manifesto: capabilities mínimas de leitura/notificação/settings e workspace:write justificado', () => {
  const manifest = readManifest()
  const kinds = (manifest.capabilities ?? []).map((entry) => entry.kind)
  assert.deepEqual(kinds, [
    'workspace:read',
    'agent:read',
    'terminal:read',
    'notifications:show',
    'settings:own',
    'workspace:write'
  ])
})

test('manifesto: settings cross-OS completos (cliPath, language, localOverlayPath, targetEnvironment local)', () => {
  const manifest = readManifest()
  const cliPath = findSetting(manifest, 'cliPath')
  assert.equal(cliPath?.type, 'string')
  assert.equal(cliPath?.default, '')
  assert.equal(cliPath?.placeholder, 'Auto-detect')

  const language = findSetting(manifest, 'language')
  assert.equal(language?.type, 'string')
  assert.deepEqual(language?.enum, ['auto', 'en', 'pt-BR'])
  assert.deepEqual(language?.enumLabels, ['Follow Orca', 'English', 'Português (BR)'])
  assert.equal(language?.default, 'auto')

  const overlay = findSetting(manifest, 'localOverlayPath')
  assert.equal(overlay?.type, 'string')
  assert.equal(overlay?.default, '')

  assert.equal(findSetting(manifest, 'targetEnvironment')?.default, 'local')
  assert.equal(findSetting(manifest, 'remoteLabel')?.default, '')
  assert.equal(findSetting(manifest, 'ownerName')?.default, '')
  assert.equal(findSetting(manifest, 'refreshIntervalSeconds')?.default, 15)
  assert.equal(findSetting(manifest, 'includeLocalBots')?.default, true)
})

test('manifesto: thresholds opcionais preservam defaults atuais sem novas capabilities', () => {
  const manifest = readManifest()
  const kinds = (manifest.capabilities ?? []).map((entry) => entry.kind)
  assert.equal(kinds.length, 6)
  assert.equal(kinds.includes('terminal:read'), true)

  const memoryWarn = findSetting(manifest, 'memoryWarnPct')
  assert.equal(memoryWarn?.type, 'integer')
  assert.equal(memoryWarn?.default, 75)
  assert.equal(memoryWarn?.minimum, 50)
  assert.equal(memoryWarn?.maximum, 95)

  const memoryDanger = findSetting(manifest, 'memoryDangerPct')
  assert.equal(memoryDanger?.type, 'integer')
  assert.equal(memoryDanger?.default, 88)
  assert.equal(memoryDanger?.minimum, 60)
  assert.equal(memoryDanger?.maximum, 99)

  const staleOutput = findSetting(manifest, 'staleOutputSeconds')
  assert.equal(staleOutput?.type, 'integer')
  assert.equal(staleOutput?.default, 180)
  assert.equal(staleOutput?.minimum, 30)
  assert.equal(staleOutput?.maximum, 1800)
})

test('Fase 3: settings opt-in de notificação desligados por padrão preservam versão e capabilities', () => {
  const manifest = readManifest()
  assert.equal(manifest.version, '1.4.0')
  const kinds = (manifest.capabilities ?? []).map((entry) => entry.kind)
  assert.deepEqual(kinds, [
    'workspace:read',
    'agent:read',
    'terminal:read',
    'notifications:show',
    'settings:own',
    'workspace:write'
  ])
  const notifyFailure = findSetting(manifest, 'notifyOnWorkerFailure')
  assert.equal(notifyFailure?.type, 'boolean')
  assert.equal(notifyFailure?.default, false)
  const notifyStale = findSetting(manifest, 'notifyOnStaleWorker')
  assert.equal(notifyStale?.type, 'boolean')
  assert.equal(notifyStale?.default, false)
  assert.equal(manifest.contributes?.settings?.length, 15)
})

test('licença MIT, ícone 256x256, cover 1600x1000 e screenshots dark/light dentro dos limites v2', () => {
  const licensePath = resolve(ROOT, 'LICENSE')
  assert.equal(existsSync(licensePath), true)
  const license = readFileSync(licensePath, 'utf8')
  assert.ok(license.includes('MIT License'))
  assert.ok(license.includes('2026'))

  const icon = readFileSync(resolve(ROOT, 'assets/icon.png'))
  assert.equal(icon.length <= 256 * 1024, true)
  assert.deepEqual(pngDimensions(icon), { width: 256, height: 256 })
  const chunks: string[] = []
  let offset = 8
  while (offset + 8 <= icon.length) {
    const length = icon.readUInt32BE(offset)
    chunks.push(icon.toString('ascii', offset + 4, offset + 8))
    offset += 12 + length
  }
  assert.deepEqual(chunks, ['IHDR', 'IDAT', 'IEND'])

  const manifest = readManifest()
  assert.equal(manifest.cover?.path, 'assets/cover.png')
  assert.ok((manifest.cover?.alt ?? '').trim().length >= 10)
  const cover = readFileSync(resolve(ROOT, 'assets/cover.png'))
  assert.equal(cover.length <= 1024 * 1024, true)
  assert.deepEqual(pngDimensions(cover), { width: 1600, height: 1000 })

  const screenshots = manifest.screenshots ?? []
  assert.equal(screenshots.length >= 2, true)
  const darkShot = screenshots.find((s) => s.theme === 'dark')
  const lightShot = screenshots.find((s) => s.theme === 'light')
  assert.equal(darkShot?.path, 'assets/screenshot-dark.png')
  assert.equal(lightShot?.path, 'assets/screenshot-light.png')
  for (const shot of [darkShot!, lightShot!]) {
    assert.ok((shot.alt ?? '').trim().length >= 10)
    assert.ok((shot.caption ?? '').trim().length >= 5)
    const buf = readFileSync(resolve(ROOT, shot.path!))
    assert.equal(buf.length <= 1536 * 1024, true)
    const dims = pngDimensions(buf)
    assert.equal(dims.width >= 1280, true)
    assert.equal(dims.height >= 800, true)
  }

  assert.equal(totalImageBytes(resolve(ROOT, 'assets')) <= 8 * 1024 * 1024, true)
})

test('README bilíngue completo e painel com CSP sem rede (connect-src none)', () => {
  const readme = readFileSync(resolve(ROOT, 'README.md'), 'utf8')
  assert.ok(readme.includes('## English'))
  assert.ok(readme.includes('## Português (BR)'))
  assert.ok(readme.includes('https://orca.dev/plugins/athosroque.team-flow-cockpit?catalog=community'))
  assert.ok(readme.includes('orca plugin install athosroque.team-flow-cockpit'))
  assert.ok(readme.includes('assets/cover.png'))
  assert.ok(readme.includes('assets/screenshot-dark.png'))
  assert.ok(readme.includes('assets/screenshot-light.png'))
  assert.ok(readme.includes('trusted-worker'))
  assert.ok(readme.includes('localOverlayPath'))
  assert.ok(readme.includes('cliPath'))
  assert.ok(readme.includes('templates/bots/team-lead/'))
  for (const capability of [
    'workspace:read',
    'agent:read',
    'terminal:read',
    'notifications:show',
    'settings:own',
    'workspace:write'
  ]) {
    assert.ok(readme.includes(capability), `README deveria justificar ${capability}`)
  }
  assert.equal(readme.includes('orca.storage'), false)
  assert.equal(readme.includes('orca.files'), false)

  const panel = readFileSync(resolve(ROOT, 'src/panel.html'), 'utf8')
  assert.ok(panel.includes("connect-src 'none'"))
  assert.ok(panel.includes("default-src 'none'"))
})
