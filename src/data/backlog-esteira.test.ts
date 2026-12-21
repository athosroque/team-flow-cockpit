import { assert, test } from 'orca/testing'
import {
  BACKLOG_ACTIVE_OVERRIDES_STORAGE_KEY,
  BACKLOG_STORAGE_KEY,
  backlogKeyFor,
  bringItemToActive,
  decideBacklogPlacement,
  loadBacklogState,
  moveItemToBacklog,
  reconcileBacklogState,
  saveBacklogState
} from './backlog-esteira'

function makeStorage(initial: Record<string, string> = {}) {
  const data = { ...initial }
  return {
    getItem: (key: string) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null),
    setItem: (key: string, value: string) => {
      data[key] = value
    },
    removeItem: (key: string) => {
      delete data[key]
    },
    dump: () => ({ ...data })
  }
}

test('Backlog: persiste chaves em localStorage e tolera ausência/corrupção/storage bloqueado', () => {
  const storage = makeStorage()
  const state = loadBacklogState(storage)
  assert.deepEqual([...state.stalled], [])
  assert.deepEqual([...state.activeOverrides], [])
  state.stalled.add('local:bot-orca:6')
  state.activeOverrides.add('local:bot-fe:32')
  assert.equal(saveBacklogState(state, storage), true)
  const dump = storage.dump()
  assert.deepEqual(JSON.parse(dump[BACKLOG_STORAGE_KEY]), ['local:bot-orca:6'])
  assert.deepEqual(JSON.parse(dump[BACKLOG_ACTIVE_OVERRIDES_STORAGE_KEY]), ['local:bot-fe:32'])
  const loaded = loadBacklogState(storage)
  assert.deepEqual([...loaded.stalled], ['local:bot-orca:6'])
  assert.deepEqual([...loaded.activeOverrides], ['local:bot-fe:32'])

  const junk = makeStorage({
    [BACKLOG_STORAGE_KEY]: '{quebrado',
    [BACKLOG_ACTIVE_OVERRIDES_STORAGE_KEY]: JSON.stringify({ not: 'array' })
  })
  assert.deepEqual([...loadBacklogState(junk).stalled], [])
  assert.deepEqual([...loadBacklogState(junk).activeOverrides], [])

  const throwing = {
    getItem: () => {
      throw new Error('storage bloqueado')
    },
    setItem: () => {
      throw new Error('storage bloqueado')
    }
  }
  assert.deepEqual([...loadBacklogState(throwing).stalled], [])
  assert.equal(saveBacklogState({ stalled: new Set(['x']), activeOverrides: new Set() }, throwing), false)
  assert.deepEqual([...loadBacklogState(null).stalled], [])
})

test('Backlog: planned sem worker ativo entra automático; worker ativo ou needs-you sai automaticamente', () => {
  const state = { stalled: new Set<string>(), activeOverrides: new Set<string>() }
  const planned = decideBacklogPlacement(
    { status: 'planned', key: 'local:bot-fe:32', activeWorkerNow: false },
    state
  )
  assert.deepEqual(planned, { inBacklog: true, kind: 'planned', auto: true, overridden: false })

  const plannedActive = decideBacklogPlacement(
    { status: 'planned', key: 'local:bot-fe:32', activeWorkerNow: true },
    state
  )
  assert.equal(plannedActive.inBacklog, false)

  const needsYou = decideBacklogPlacement(
    { status: 'needs-you', key: 'local:bot-fe:33', activeWorkerNow: false },
    state
  )
  assert.equal(needsYou.inBacklog, false)

  const done = decideBacklogPlacement(
    { status: 'done', key: 'local:bot-fe:34', activeWorkerNow: false },
    state
  )
  assert.equal(done.inBacklog, false)
})

test('Backlog: Mover p/ Backlog, Trazer p/ Ativos e override local de planned funcionam sempre', () => {
  const state = { stalled: new Set<string>(), activeOverrides: new Set<string>() }
  assert.equal(moveItemToBacklog(state, 'local:bot-orca:6'), true)
  assert.equal(state.stalled.has('local:bot-orca:6'), true)
  const stalled = decideBacklogPlacement(
    { status: 'waiting', key: 'local:bot-orca:6', activeWorkerNow: false },
    state
  )
  assert.deepEqual(stalled, { inBacklog: true, kind: 'stalled', auto: false, overridden: false })
  // Se o item estacionado ganhar worker ativo ou needs-you, some do Backlog na hora.
  assert.equal(
    decideBacklogPlacement(
      { status: 'waiting', key: 'local:bot-orca:6', activeWorkerNow: true },
      state
    ).inBacklog,
    false
  )
  assert.equal(
    decideBacklogPlacement(
      { status: 'needs-you', key: 'local:bot-orca:6', activeWorkerNow: false },
      state
    ).inBacklog,
    false
  )

  assert.equal(bringItemToActive(state, 'local:bot-orca:6', 'waiting'), true)
  assert.equal(state.stalled.has('local:bot-orca:6'), false)

  // planned trazido para Ativos recebe override local e continua visível fora do Backlog.
  assert.equal(bringItemToActive(state, 'local:bot-fe:32', 'planned'), true)
  assert.equal(state.activeOverrides.has('local:bot-fe:32'), true)
  const overridden = decideBacklogPlacement(
    { status: 'planned', key: 'local:bot-fe:32', activeWorkerNow: false },
    state
  )
  assert.equal(overridden.inBacklog, false)
  assert.equal(overridden.overridden, true)

  // Mover o mesmo planned de volta para o Backlog remove o override.
  assert.equal(moveItemToBacklog(state, 'local:bot-fe:32'), true)
  assert.equal(state.activeOverrides.has('local:bot-fe:32'), false)
  assert.equal(state.stalled.has('local:bot-fe:32'), true)
})

test('Backlog: reconciliação limpa fechados/ausentes, protege itens urgentes e remove overrides obsoletos', () => {
  const state = {
    stalled: new Set([
      'local:bot-orca:6',
      'local:bot-orca:10',
      'local:bot-orca:118',
      'local:bot-orca:127',
      'local:bot-orca:999'
    ]),
    activeOverrides: new Set(['local:bot-fe:32', 'local:bot-orca:7'])
  }
  const changed = reconcileBacklogState(state, [
    { key: 'local:bot-orca:6', status: 'waiting', activeWorkerNow: false },
    { key: 'local:bot-orca:10', status: 'waiting', activeWorkerNow: true },
    { key: 'local:bot-orca:118', status: 'needs-you', activeWorkerNow: false },
    { key: 'local:bot-orca:127', status: 'done', activeWorkerNow: false },
    { key: 'local:bot-fe:32', status: 'planned', activeWorkerNow: false },
    { key: 'local:bot-orca:7', status: 'waiting', activeWorkerNow: false }
  ])
  assert.equal(changed, true)
  assert.deepEqual([...state.stalled], ['local:bot-orca:6'])
  assert.deepEqual([...state.activeOverrides], ['local:bot-fe:32'])
  assert.equal(
    reconcileBacklogState(state, [
      { key: 'local:bot-orca:6', status: 'waiting', activeWorkerNow: false },
      { key: 'local:bot-fe:32', status: 'planned', activeWorkerNow: false }
    ]),
    false
  )
})

test('Backlog: chave estável usa host + bot dono + número', () => {
  const bots = [
    { id: 'bot-orca', hostKind: 'local' as const, hostId: 'local' },
    { id: 'bot-remoto', hostKind: 'ssh' as const, hostId: 'runtime:remote-1' }
  ]
  assert.equal(
    backlogKeyFor({ number: 6, ownerBotId: 'bot-orca', linkedWorkspaceHostId: undefined }, bots),
    'local:bot-orca:6'
  )
  assert.equal(
    backlogKeyFor({ number: 6, ownerBotId: 'bot-remoto', linkedWorkspaceHostId: undefined }, bots),
    'runtime:remote-1:bot-remoto:6'
  )
})
