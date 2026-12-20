import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import {
  clearModelContextCatalogCache,
  contextLimitForModelSource,
  parseModelContextCatalog,
  readModelContextLimits,
  resolveOpencodeModelsCachePath
} from './model-context'

const CATALOG_FIXTURE = JSON.stringify({
  providers: {
    'opencode-go': {
      models: {
        'deepseek-v4.1-flash': { limit: { context: 1_000_000, output: 384_000 } },
        'deepseek-v4.1-flash-fast': { limit: { context: 1_000_000, output: 384_000 } }
      }
    },
    opencode: {
      models: {
        'claude-haiku-4-5': { limit: { context: 200_000, output: 64_000 } },
        'deepseek-v4.1-flash-free': { limit: { context: 200_000, output: 32_000 } },
        'claude-sonnet-4-5': { limit: { context: 1_000_000, output: 64_000 } }
      }
    },
    google: {
      models: {
        'gemini-4-neon': { limit: { context: 1_048_576, output: 65_536 } }
      }
    },
    anthropic: {
      models: {
        'claude-sonnet-4-5-20250929': { limit: { context: 200_000, output: 64_000 } }
      }
    }
  }
})

test('model-context: resolve teto real por fonte motor/provedor/modelo com aliases e data', () => {
  const catalog = parseModelContextCatalog(CATALOG_FIXTURE)
  assert.ok(catalog)
  assert.equal(
    contextLimitForModelSource(catalog, 'opencode/opencode-go/deepseek-v4.1-flash'),
    1_000_000
  )
  assert.equal(contextLimitForModelSource(catalog, 'opencode-go/deepseek-v4.1-flash'), 1_000_000)
  assert.equal(contextLimitForModelSource(catalog, 'antigravity/gemini-4-neon'), 1_048_576)
  assert.equal(contextLimitForModelSource(catalog, 'antigravity/gemini-4-neon-high'), 1_048_576)
  assert.equal(contextLimitForModelSource(catalog, 'gemini/gemini-4-neon-high'), 1_048_576)
  assert.equal(contextLimitForModelSource(catalog, 'opencode/claude-haiku-4-5'), 200_000)
  assert.equal(contextLimitForModelSource(catalog, 'opencode/deepseek-v4.1-flash-free'), 200_000)
  assert.equal(
    contextLimitForModelSource(catalog, 'claude/claude-sonnet-4-5-20250929'),
    200_000
  )
  assert.equal(contextLimitForModelSource(catalog, 'claude/claude-sonnet-4-5'), 1_000_000)
  assert.equal(contextLimitForModelSource(catalog, 'opencode/modelo-desconhecido'), undefined)
  assert.equal(contextLimitForModelSource(catalog, ''), undefined)
  assert.equal(contextLimitForModelSource(null, 'opencode/claude-haiku-4-5'), undefined)
  assert.equal(parseModelContextCatalog('not json'), null)
  assert.equal(parseModelContextCatalog('{"providers":{}}'), null)
})

test('model-context: lê catálogo local por cachePath, ignora ausente/inválido e devolve só fontes conhecidas', () => {
  clearModelContextCatalogCache()
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-model-ctx-'))
  try {
    const file = path.join(dir, 'models.json')
    writeFileSync(file, CATALOG_FIXTURE, 'utf8')
    const limits = readModelContextLimits(
      [
        'opencode/opencode-go/deepseek-v4.1-flash',
        'opencode/claude-haiku-4-5',
        'opencode/desconhecido',
        'opencode/claude-haiku-4-5',
        ''
      ],
      { cachePath: file }
    )
    assert.deepEqual(limits, {
      'opencode/opencode-go/deepseek-v4.1-flash': 1_000_000,
      'opencode/claude-haiku-4-5': 200_000
    })
    assert.equal(resolveOpencodeModelsCachePath({ cachePath: file }), file)
    assert.deepEqual(readModelContextLimits([], { cachePath: file }), {})
    assert.deepEqual(
      readModelContextLimits(['opencode/claude-haiku-4-5'], {
        cachePath: path.join(dir, 'missing.json')
      }),
      {}
    )
    const invalid = path.join(dir, 'invalid.json')
    writeFileSync(invalid, '{broken', 'utf8')
    assert.deepEqual(
      readModelContextLimits(['opencode/claude-haiku-4-5'], { cachePath: invalid }),
      {}
    )
  } finally {
    clearModelContextCatalogCache()
    rmSync(dir, { recursive: true, force: true })
  }
})
