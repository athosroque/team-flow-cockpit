import { assert, test } from 'orca/testing'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')

interface ManifestSetting {
  key: string
  default?: unknown
  type?: string
}

interface Manifest {
  $schema?: string
  license?: string
  author?: { name?: string; url?: string }
  repository?: string
  homepage?: string
  icon?: string
  execution?: string
  capabilities?: Array<{ kind: string }>
  contributes?: { settings?: ManifestSetting[] }
}

function readManifest(): Manifest {
  return JSON.parse(readFileSync(resolve(ROOT, 'orca-plugin.json'), 'utf8')) as Manifest
}

function settingDefault(manifest: Manifest, key: string): unknown {
  return manifest.contributes?.settings?.find((setting) => setting.key === key)?.default
}

test('manifesto: campos de publicação, licença e autor estão preenchidos', () => {
  const manifest = readManifest()
  assert.match(manifest.$schema ?? '', /^https:\/\/raw\.githubusercontent\.com\/stablyai\/orca\//)
  assert.equal(manifest.license, 'MIT')
  assert.ok(manifest.author?.name)
  assert.match(manifest.author?.url ?? '', /^https:\/\/github\.com\//)
  assert.match(manifest.repository ?? '', /^https:\/\/github\.com\//)
  assert.equal(manifest.homepage, manifest.repository)
  assert.equal(manifest.icon, 'assets/icon.png')
  assert.equal(manifest.execution, 'trusted-worker')
})

test('manifesto: capabilities genéricas sem storage:own', () => {
  const manifest = readManifest()
  const kinds = (manifest.capabilities ?? []).map((entry) => entry.kind)
  assert.deepEqual(kinds, [
    'workspace:read',
    'agent:read',
    'notifications:show',
    'settings:own',
    'workspace:write'
  ])
  assert.equal(kinds.includes('storage:own'), false)
})

test('manifesto: defaults genéricos de ambiente e overlay', () => {
  const manifest = readManifest()
  assert.equal(settingDefault(manifest, 'targetEnvironment'), '')
  assert.equal(settingDefault(manifest, 'remoteLabel'), '')
  assert.equal(settingDefault(manifest, 'ownerName'), '')
  assert.equal(settingDefault(manifest, 'localConfigPath'), '')
  assert.equal(settingDefault(manifest, 'refreshIntervalSeconds'), 15)
  assert.equal(settingDefault(manifest, 'includeLocalBots'), true)
})

test('licença MIT e ícone 256x256 PNG estático <= 256 KB sem metadados extras', () => {
  const licensePath = resolve(ROOT, 'LICENSE')
  assert.equal(existsSync(licensePath), true)
  const license = readFileSync(licensePath, 'utf8')
  assert.ok(license.includes('MIT License'))
  assert.ok(license.includes('2026'))

  const iconPath = resolve(ROOT, 'assets/icon.png')
  assert.equal(existsSync(iconPath), true)
  const icon = readFileSync(iconPath)
  assert.equal(icon.length <= 256 * 1024, true)
  assert.equal(icon.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(icon.readUInt32BE(16), 256)
  assert.equal(icon.readUInt32BE(20), 256)
  const chunks: string[] = []
  let offset = 8
  while (offset + 8 <= icon.length) {
    const length = icon.readUInt32BE(offset)
    chunks.push(icon.toString('ascii', offset + 4, offset + 8))
    offset += 12 + length
  }
  assert.deepEqual(chunks, ['IHDR', 'IDAT', 'IEND'])
})

test('README bilíngue e painel com CSP sem rede (connect-src none)', () => {
  const readme = readFileSync(resolve(ROOT, 'README.md'), 'utf8')
  assert.ok(readme.includes('## English'))
  assert.ok(readme.includes('## Português (BR)'))
  assert.ok(readme.includes('catalog=community'))
  assert.ok(readme.includes('orca plugin install '))
  assert.ok(readme.includes('trusted-worker'))
  for (const capability of [
    'workspace:read',
    'agent:read',
    'notifications:show',
    'settings:own',
    'workspace:write'
  ]) {
    assert.ok(readme.includes(capability), `README deveria justificar ${capability}`)
  }
  assert.ok(readme.includes('team-flow-cockpit.local.json'))

  const panel = readFileSync(resolve(ROOT, 'src/panel.html'), 'utf8')
  assert.ok(panel.includes("connect-src 'none'"))
  assert.ok(panel.includes("default-src 'none'"))
})
