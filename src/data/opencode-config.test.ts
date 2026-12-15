// Testes do parser JSONC e da leitura com cache do modelo global do OpenCode.
import { assert, test } from 'orca/testing'
import * as path from 'node:path'
import { buildSnapshot } from './graph-builder'
import type { BotFsRecord } from '../types'
import {
  clearOpencodeConfigCache,
  opencodeConfigPaths,
  parseJsonc,
  parseJsoncObject,
  readOpencodeGlobalModel,
  resolveHomeDir,
  stripJsoncComments,
  stripJsoncTrailingCommas
} from './opencode-config'

test('parseJsonc remove comentários de linha/bloco respeitando strings com URLs e trailing commas', () => {
  const source = `{
    // comentário de linha com URL https://exemplo.com/a//b
    "url": "https://exemplo.com//caminho/*nao-e-comentario*/",
    /* bloco
       com "aspas" e // dentro */
    "texto": "barra escapada \\" // ainda string",
    "lista": [1, 2, 3,],
    "model": "opencode-go/deepseek-v4.1-flash",
  }`
  const parsed = parseJsonc<Record<string, unknown>>(source)
  assert.equal(parsed.url, 'https://exemplo.com//caminho/*nao-e-comentario*/')
  assert.equal(parsed.texto, 'barra escapada " // ainda string')
  assert.deepEqual(parsed.lista, [1, 2, 3])
  assert.equal(parsed.model, 'opencode-go/deepseek-v4.1-flash')
  assert.equal(stripJsoncComments('{"a":"//x"} // y').includes('// y'), false)
  assert.equal(stripJsoncTrailingCommas('[1, 2, ]').trim(), '[1, 2 ]')
  assert.equal(parseJsoncObject('{ quebrado'), null)
  assert.equal(parseJsoncObject('[1,2]'), null)
})

test('resolveHomeDir e opencodeConfigPaths respeitam HOME/USERPROFILE e o fallback .jsonc -> .json', () => {
  assert.equal(resolveHomeDir({ HOME: '/home/athos' }, 'C:\\fallback'), '/home/athos')
  assert.equal(resolveHomeDir({ USERPROFILE: 'C:\\Users\\athos' }, '/fallback'), 'C:\\Users\\athos')
  assert.equal(resolveHomeDir({}, '/fallback'), '/fallback')
  const paths = opencodeConfigPaths('/home/athos')
  assert.equal(path.basename(paths[0]), 'opencode.jsonc')
  assert.equal(path.basename(paths[1]), 'opencode.json')
  assert.equal(paths[0].includes(path.join('.config', 'opencode')), true)
})

test('readOpencodeGlobalModel lê model do opencode.jsonc e cai para opencode.json', async () => {
  clearOpencodeConfigCache()
  const files = new Map<string, string>()
  const paths = opencodeConfigPaths('/home/test-jsonc')
  files.set(
    paths[0],
    `{
      // config global
      "url": "https://exemplo.com//api",
      "model": "opencode-go/deepseek-v4.1-flash",
    }`
  )
  files.set(paths[1], '{ "model": "opencode/big-pickle" }')
  const read = async (file: string) => files.get(file) ?? null
  assert.equal(
    await readOpencodeGlobalModel({ homeDir: '/home/test-jsonc', readFile: read }),
    'opencode-go/deepseek-v4.1-flash'
  )

  clearOpencodeConfigCache()
  files.delete(paths[0])
  assert.equal(
    await readOpencodeGlobalModel({ homeDir: '/home/test-jsonc', readFile: read }),
    'opencode/big-pickle'
  )

  clearOpencodeConfigCache()
  files.set(paths[0], '{ /* sem model */ "theme": "dark" }')
  assert.equal(
    await readOpencodeGlobalModel({ homeDir: '/home/test-jsonc', readFile: read }),
    'opencode/big-pickle'
  )
})

test('readOpencodeGlobalModel devolve null quando arquivo global não existe/ilegível ou não tem model', async () => {
  clearOpencodeConfigCache()
  assert.equal(
    await readOpencodeGlobalModel({ homeDir: '/home/test-missing', readFile: async () => null }),
    null
  )
  assert.equal(
    await readOpencodeGlobalModel({
      homeDir: '/home/test-invalid',
      readFile: async () => '{ modelo sem jsonc valido'
    }),
    null
  )
  assert.equal(
    await readOpencodeGlobalModel({
      homeDir: '/home/test-empty-model',
      readFile: async () => '{ "model": "   " }'
    }),
    null
  )
})

test('readOpencodeGlobalModel usa cache em memória por TTL curto', async () => {
  clearOpencodeConfigCache()
  const paths = opencodeConfigPaths('/home/test-cache')
  let reads = 0
  const files = new Map([[paths[0], '{ "model": "opencode-go/deepseek-v4.1-flash" }']])
  const read = async (file: string) => {
    reads += 1
    return files.get(file) ?? null
  }
  assert.equal(
    await readOpencodeGlobalModel({ homeDir: '/home/test-cache', readFile: read, now: 1_000 }),
    'opencode-go/deepseek-v4.1-flash'
  )
  assert.equal(
    await readOpencodeGlobalModel({ homeDir: '/home/test-cache', readFile: read, now: 2_000 }),
    'opencode-go/deepseek-v4.1-flash'
  )
  assert.equal(reads, 1)
  assert.equal(
    await readOpencodeGlobalModel({ homeDir: '/home/test-cache', readFile: read, now: 10_000 }),
    'opencode-go/deepseek-v4.1-flash'
  )
  assert.equal(reads, 2)
  clearOpencodeConfigCache()
})

test('integração: model lido do opencode.jsonc resolve sessão Home e snapshot fica sem alerta', async () => {
  clearOpencodeConfigCache()
  const paths = opencodeConfigPaths('/home/test-integration')
  const raw = `{
    // modelo padrão global
    "model": "opencode-go/deepseek-v4.1-flash",
  }`
  const globalModel = await readOpencodeGlobalModel({
    homeDir: '/home/test-integration',
    readFile: async (file) => (file === paths[0] ? raw : null)
  })
  assert.equal(globalModel, 'opencode-go/deepseek-v4.1-flash')
  const bot: BotFsRecord = {
    folder: 'repo-xeon',
    id: 'bot-repo',
    name: 'Repo-Xeon',
    agent: 'opencode',
    avatarRaw: null,
    avatarColor: null,
    generatedOverMascot: null,
    avatarRevision: null,
    avatarPngPath: null,
    avatarMtimeMs: null,
    avatarSize: null,
    avatar: { kind: 'fallback', src: null }
  }
  const snap = buildSnapshot({
    now: 1_800_000_000_000,
    showDoneHours: 24,
    bots: [bot],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-home',
        bot: 'Repo-Xeon',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {},
    opencodeGlobalModel: globalModel
  })
  const session = snap.bots
    .find((entry) => entry.name === 'Repo-Xeon')
    ?.activeWorkers.find((worker) => worker.kind === 'session')
  assert.equal(session?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(session?.modelStatus, 'standard')
  clearOpencodeConfigCache()
})
