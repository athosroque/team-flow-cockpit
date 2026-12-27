import { assert, test } from 'orca/testing'
import type {
  BotNode,
  DegradationSourceInfo,
  TelemetrySnapshot,
  WorkerExecution
} from '../types'
import {
  POLL_CLOCK_JUMP_MS,
  STALE_ALERT_MIN_THRESHOLD_SECONDS,
  STALE_CONFIRMATION_MIN_GAP_MS,
  WORKER_ALERT_COOLDOWN_MS,
  WorkerAlertTracker,
  type WorkerAlertSettings
} from './worker-alerts'

const T0 = Date.UTC(2026, 0, 15, 12, 0, 0)
const OPT_IN: WorkerAlertSettings = {
  notifyOnWorkerFailure: true,
  notifyOnStaleWorker: true
}
const NO_FAILURE: WorkerAlertSettings = {
  notifyOnWorkerFailure: false,
  notifyOnStaleWorker: true
}
const OPT_OUT: WorkerAlertSettings = {
  notifyOnWorkerFailure: false,
  notifyOnStaleWorker: false
}

type TestWorker = WorkerExecution & { structuredHostOwned?: boolean }

function makeWorker(overrides: Partial<TestWorker> = {}): TestWorker {
  return {
    dispatchId: 'dispatch-1',
    taskId: 'task-1',
    parentBotId: 'bot-1',
    parentBotName: 'Bot Um',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'modelo-teste',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceLabel: 'feat-test',
    state: 'working',
    startedAtMs: T0 - 1_000_000,
    kind: 'worker',
    ...overrides
  }
}

function makeBot(workers: WorkerExecution[] = [], overrides: Partial<BotNode> = {}): BotNode {
  return {
    id: 'bot-1',
    folder: 'bot-um',
    name: 'Bot Um',
    roleLabel: 'Coordenação',
    agent: 'opencode',
    modelLabel: 'modelo-teste',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 0,
    activeWorkers: workers,
    openItemsCount: 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local',
    ...overrides
  }
}

function makeSnapshot(
  now: number,
  bots: BotNode[],
  extras: Partial<TelemetrySnapshot> = {}
): TelemetrySnapshot {
  return {
    generatedAtMs: now,
    revision: 1,
    bots,
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: [],
    ...extras
  }
}

function evaluate(
  tracker: WorkerAlertTracker,
  now: number,
  bots: BotNode[],
  settings: WorkerAlertSettings = OPT_IN,
  extras: Partial<TelemetrySnapshot> = {}
) {
  return tracker.evaluate({ snapshot: makeSnapshot(now, bots, extras), settings, now })
}

function degradationSource(
  key: string,
  state: DegradationSourceInfo['state'] = 'degraded'
): DegradationSourceInfo {
  return { key, state, ageMs: 30_000, maxAgeMs: 60_000, ttlMs: 30_000 }
}

function degradationOf(
  ...sources: DegradationSourceInfo[]
): Pick<TelemetrySnapshot, 'degradation'> {
  return { degradation: { degraded: sources.length > 0, sources } }
}

test('1. baseline do primeiro poll nunca emite alertas (stale, failed, permission)', () => {
  const tracker = new WorkerAlertTracker()
  const now = T0
  const stale = makeWorker({
    dispatchId: 'stale-1',
    lastOutputAtMs: now - 600_000,
    stateStartedAtMs: now - 900_000
  })
  const failed = makeWorker({
    dispatchId: 'failed-1',
    state: 'failed',
    failureSummary: 'erro real'
  })
  const permission = makeWorker({
    dispatchId: 'perm-1',
    state: 'working',
    permissionBlocked: true
  })
  const bots = [makeBot([stale, failed, permission])]
  assert.deepEqual(evaluate(tracker, now, bots, OPT_IN), [])
  // 1º poll após baseline: stale ainda só registra pendência; falhas do baseline não repetem
  assert.deepEqual(evaluate(tracker, now + 15_000, bots, OPT_IN), [])
})

test('2. opt-in desligado mantém 0 alertas mesmo com transições reais', () => {
  const tracker = new WorkerAlertTracker()
  const staleWorker = () =>
    makeWorker({
      dispatchId: 'w-stale-off',
      lastOutputAtMs: T0 - 200_000,
      stateStartedAtMs: T0 - 300_000
    })
  const failWorker = (state: WorkerExecution['state']) =>
    makeWorker({
      dispatchId: 'w-fail-off',
      state,
      failureSummary: 'falha real'
    })
  assert.deepEqual(
    evaluate(tracker, T0, [makeBot([staleWorker(), failWorker('working')])], OPT_OUT),
    []
  )
  const transitioned = [makeBot([staleWorker(), failWorker('failed')])]
  for (const offset of [15_000, 30_000, 45_000]) {
    assert.deepEqual(evaluate(tracker, T0 + offset, transitioned, OPT_OUT), [])
  }
})

test('3. sessão estruturada ou structuredHostOwned sem saída há 10 min nunca alerta stale', () => {
  const tracker = new WorkerAlertTracker()
  const workers = [
    makeWorker({
      dispatchId: 'session-1',
      kind: 'session',
      lastOutputAtMs: T0 - 600_000,
      stateStartedAtMs: T0 - 600_000
    }),
    makeWorker({
      dispatchId: 'struct-1',
      kind: 'worker',
      structuredHostOwned: true,
      lastOutputAtMs: T0 - 600_000,
      stateStartedAtMs: T0 - 600_000
    })
  ]
  const bots = [makeBot(workers)]
  assert.deepEqual(evaluate(tracker, T0, bots), [])
  for (const offset of [15_000, 30_000, 45_000]) {
    assert.deepEqual(evaluate(tracker, T0 + offset, bots), [])
  }
})

test('4. worker PTY em waiting/succeeded/failed sem saída há 10 min não alerta stale', () => {
  const tracker = new WorkerAlertTracker()
  const workersAt = (now: number) => [
    makeWorker({
      dispatchId: 'w-waiting',
      state: 'waiting',
      lastOutputAtMs: now - 600_000,
      stateStartedAtMs: now - 600_000
    }),
    makeWorker({
      dispatchId: 'w-succeeded',
      state: 'succeeded',
      lastOutputAtMs: now - 600_000,
      stateStartedAtMs: now - 600_000
    }),
    makeWorker({
      dispatchId: 'w-failed',
      state: 'failed',
      lastOutputAtMs: now - 600_000,
      stateStartedAtMs: now - 600_000
    })
  ]
  assert.deepEqual(evaluate(tracker, T0, [makeBot(workersAt(T0))], NO_FAILURE), [])
  for (const offset of [15_000, 30_000, 45_000]) {
    assert.deepEqual(
      evaluate(tracker, T0 + offset, [makeBot(workersAt(T0 + offset))], NO_FAILURE),
      []
    )
  }
})

test('5. permissionBlocked nunca gera stale; apenas permission na transição quando opt-in', () => {
  const tracker = new WorkerAlertTracker()
  const baseline = makeWorker({
    dispatchId: 'w-perm',
    permissionBlocked: false,
    lastOutputAtMs: T0 - 600_000,
    stateStartedAtMs: T0 - 600_000
  })
  assert.deepEqual(evaluate(tracker, T0, [makeBot([baseline])]), [])
  const blocked = (now: number) =>
    makeWorker({
      dispatchId: 'w-perm',
      permissionBlocked: true,
      lastOutputAtMs: now - 600_000,
      stateStartedAtMs: now - 600_000
    })
  const first = evaluate(tracker, T0 + 15_000, [makeBot([blocked(T0 + 15_000)])])
  assert.equal(first.length, 1)
  assert.equal(first[0].kind, 'permission')
  assert.equal(first.some((event) => event.kind === 'stale'), false)
  assert.deepEqual(evaluate(tracker, T0 + 30_000, [makeBot([blocked(T0 + 30_000)])]), [])

  // Mesmo com opt-in de stale ligado e falha desligada, permissionBlocked bloqueia stale.
  const staleOnlyTracker = new WorkerAlertTracker()
  assert.deepEqual(evaluate(staleOnlyTracker, T0, [makeBot([baseline])], NO_FAILURE), [])
  assert.deepEqual(
    evaluate(staleOnlyTracker, T0 + 15_000, [makeBot([blocked(T0 + 15_000)])], NO_FAILURE),
    []
  )
  assert.deepEqual(
    evaluate(staleOnlyTracker, T0 + 45_000, [makeBot([blocked(T0 + 45_000)])], NO_FAILURE),
    []
  )
})

test('6. stateStartedAtMs recente bloqueia stale mesmo herdando lastOutputAtMs antigo', () => {
  const tracker = new WorkerAlertTracker()
  const workersAt = (now: number) => [
    makeBot([
      makeWorker({
        dispatchId: 'w-state',
        state: 'working',
        lastOutputAtMs: T0 - 600_000,
        stateStartedAtMs: now - 30_000
      })
    ])
  ]
  assert.deepEqual(evaluate(tracker, T0, workersAt(T0)), [])
  for (const offset of [15_000, 30_000, 45_000]) {
    assert.deepEqual(evaluate(tracker, T0 + offset, workersAt(T0 + offset)), [])
  }
})

test('7. nova saída antes do 2º poll limpa a pendência e não alerta', () => {
  const tracker = new WorkerAlertTracker()
  const staleWorker = () =>
    makeWorker({
      dispatchId: 'w-resume',
      lastOutputAtMs: T0 - 200_000,
      stateStartedAtMs: T0 - 400_000
    })
  assert.deepEqual(evaluate(tracker, T0, [makeBot([staleWorker()])]), [])
  assert.deepEqual(
    evaluate(tracker, T0 + 15_000, [makeBot([staleWorker()])]),
    []
  ) // pendência
  const refreshed = makeWorker({
    dispatchId: 'w-resume',
    lastOutputAtMs: T0 + 20_000,
    stateStartedAtMs: T0 - 400_000
  })
  assert.deepEqual(evaluate(tracker, T0 + 30_000, [makeBot([refreshed])]), [])
  assert.deepEqual(evaluate(tracker, T0 + 45_000, [makeBot([refreshed])]), [])
})

test('8. histerese exige 2 polls consecutivos >=10s e deduplica alerta', () => {
  const tracker = new WorkerAlertTracker()
  const oldOutput = T0 - 175_000
  const bots = () => [
    makeBot([
      makeWorker({
        dispatchId: 'dispatch-hyst',
        taskId: 'task-hyst',
        workspaceLabel: 'feat-hyst',
        lastOutputAtMs: oldOutput,
        stateStartedAtMs: T0 - 400_000
      })
    ])
  ]
  assert.deepEqual(evaluate(tracker, T0, bots()), [])
  assert.deepEqual(evaluate(tracker, T0 + 15_000, bots()), []) // 1º poll confirmável
  assert.deepEqual(evaluate(tracker, T0 + 24_999, bots()), []) // < 10s desde o 1º

  const events = evaluate(tracker, T0 + 25_000, bots())
  assert.equal(events.length, 1)
  const event = events[0]
  assert.equal(event.kind, 'stale')
  assert.equal(event.workerKey, 'dispatch-hyst')
  assert.equal(event.scope, 'local')
  assert.equal(event.botId, 'bot-1')
  assert.equal(event.botName, 'Bot Um')
  assert.equal(event.workerLabel, 'feat-hyst')
  assert.equal(event.dispatchId, 'dispatch-hyst')
  assert.equal(event.workspaceLabel, 'feat-hyst')
  assert.equal(event.lastOutputAtMs, oldOutput)
  assert.equal(event.staleSeconds, Math.floor((T0 + 25_000 - oldOutput) / 1000))

  // 3º poll e seguintes com mesmo lastOutputAtMs → não repete
  assert.deepEqual(evaluate(tracker, T0 + 40_000, bots()), [])
  assert.deepEqual(evaluate(tracker, T0 + 60_000, bots()), [])
  assert.equal(STALE_CONFIRMATION_MIN_GAP_MS, 10_000)
})

test('9. piso mínimo de 180s ignora staleOutputSeconds menor e alerta acima de 185s', () => {
  const thresholds = {
    memoryWarnPct: 75,
    memoryDangerPct: 88,
    staleOutputSeconds: 60
  }
  const stopped120 = () =>
    makeWorker({
      dispatchId: 'w-120',
      lastOutputAtMs: T0 - 120_000,
      stateStartedAtMs: T0 - 400_000
    })
  const trackerShort = new WorkerAlertTracker()
  assert.deepEqual(
    evaluate(trackerShort, T0, [makeBot([stopped120()])], OPT_IN, { thresholds }),
    []
  )
  assert.deepEqual(
    evaluate(trackerShort, T0 + 15_000, [makeBot([stopped120()])], OPT_IN, { thresholds }),
    []
  )
  assert.deepEqual(
    evaluate(trackerShort, T0 + 30_000, [makeBot([stopped120()])], OPT_IN, { thresholds }),
    []
  )

  // thresholds injetado direto (fora do snapshot) também respeita o piso de 180s
  const trackerArg = new WorkerAlertTracker()
  assert.deepEqual(
    trackerArg.evaluate({
      snapshot: makeSnapshot(T0, [makeBot([stopped120()])], { thresholds }),
      settings: OPT_IN,
      thresholds,
      now: T0
    }),
    []
  )
  assert.deepEqual(
    trackerArg.evaluate({
      snapshot: makeSnapshot(T0 + 15_000, [makeBot([stopped120()])], { thresholds }),
      settings: OPT_IN,
      thresholds,
      now: T0 + 15_000
    }),
    []
  )

  // 185s parado no 1º poll confirmável (acima do piso 180s), 2 polls com >=10s → 1 alerta
  const trackerLong = new WorkerAlertTracker()
  const stopped185 = () =>
    makeWorker({
      dispatchId: 'w-185',
      lastOutputAtMs: T0 - 170_000,
      stateStartedAtMs: T0 - 400_000
    })
  const bots = () => [makeBot([stopped185()])]
  assert.deepEqual(evaluate(trackerLong, T0, bots(), OPT_IN, { thresholds }), [])
  assert.deepEqual(evaluate(trackerLong, T0 + 15_000, bots(), OPT_IN, { thresholds }), [])
  const events = evaluate(trackerLong, T0 + 25_000, bots(), OPT_IN, { thresholds })
  assert.equal(events.length, 1)
  assert.equal(events[0].kind, 'stale')
  assert.equal(STALE_ALERT_MIN_THRESHOLD_SECONDS, 180)
})

test('10. cooldown de 15 min bloqueia stale após nova saída e libera em 900s', () => {
  const tracker = new WorkerAlertTracker()
  const oldOutput = T0 - 175_000
  const newOutput = T0 + 30_000
  const snap = (lastOutputAtMs: number) => [
    makeBot([
      makeWorker({
        dispatchId: 'w-cooldown',
        lastOutputAtMs,
        stateStartedAtMs: T0 - 400_000
      })
    ])
  ]
  assert.deepEqual(evaluate(tracker, T0, snap(oldOutput)), [])
  assert.deepEqual(evaluate(tracker, T0 + 15_000, snap(oldOutput)), [])
  const alertAt = T0 + 25_000
  const firstAlert = evaluate(tracker, alertAt, snap(oldOutput))
  assert.equal(firstAlert.length, 1)
  assert.equal(firstAlert[0].kind, 'stale')

  // nova saída chega e depois o worker volta a travar (5 min após o alerta)
  assert.deepEqual(evaluate(tracker, alertAt + 60_000, snap(newOutput)), [])
  assert.deepEqual(evaluate(tracker, alertAt + 160_000, snap(newOutput)), [])
  assert.deepEqual(evaluate(tracker, alertAt + 240_000, snap(newOutput)), [])
  // confirmação porém ainda dentro do cooldown (< 900_000 ms)
  assert.deepEqual(evaluate(tracker, alertAt + 255_000, snap(newOutput)), [])
  assert.deepEqual(evaluate(tracker, alertAt + 300_000, snap(newOutput)), [])
  for (let delta = 400_000; delta <= 800_000; delta += 100_000) {
    assert.deepEqual(evaluate(tracker, alertAt + delta, snap(newOutput)), [])
  }
  const afterCooldown = evaluate(tracker, alertAt + 900_000, snap(newOutput))
  assert.equal(afterCooldown.length, 1)
  assert.equal(afterCooldown[0].kind, 'stale')
  assert.equal(afterCooldown[0].lastOutputAtMs, newOutput)
  assert.equal(WORKER_ALERT_COOLDOWN_MS, 900_000)
})

test('11a. degradação local bloqueia falha local, retém knownFailureKeys e não afeta remoto', () => {
  const tracker = new WorkerAlertTracker()
  const localBot = (state: WorkerExecution['state']) =>
    makeBot(
      [
        makeWorker({
          dispatchId: 'local-w',
          taskId: 't-local',
          host: 'Local',
          hostKind: 'local',
          state
        })
      ],
      { id: 'bot-local', name: 'Bot Local', hostKind: 'local' }
    )
  const remoteBot = (state: WorkerExecution['state']) =>
    makeBot(
      [
        makeWorker({
          dispatchId: 'remote-w',
          taskId: 't-remote',
          host: 'SSH',
          hostKind: 'ssh',
          state
        })
      ],
      { id: 'bot-remote', name: 'Bot Remoto', hostKind: 'ssh' }
    )
  assert.deepEqual(
    evaluate(tracker, T0, [localBot('working'), remoteBot('working')]),
    []
  )
  const degraded = degradationOf(degradationSource('workers:local', 'degraded'))
  const transitions = evaluate(
    tracker,
    T0 + 15_000,
    [localBot('failed'), remoteBot('failed')],
    OPT_IN,
    degraded
  )
  assert.equal(transitions.length, 1)
  assert.equal(transitions[0].kind, 'failed')
  assert.equal(transitions[0].scope, 'remote')
  assert.equal(transitions[0].workerKey, 'remote-w')
  // Recuperação: falha antiga do escopo local não re-notifica
  assert.deepEqual(
    evaluate(tracker, T0 + 30_000, [localBot('failed'), remoteBot('failed')]),
    []
  )
})

test('11b. degradação local/expired bloqueia stale local e limpa pendência sem bloquear remoto', () => {
  const tracker = new WorkerAlertTracker()
  const oldOutput = T0 - 170_000
  const localWorker = () =>
    makeWorker({
      dispatchId: 'local-stale',
      host: 'Local',
      hostKind: 'local',
      lastOutputAtMs: oldOutput,
      stateStartedAtMs: T0 - 400_000
    })
  const remoteWorker = () =>
    makeWorker({
      dispatchId: 'remote-stale',
      host: 'SSH',
      hostKind: 'ssh',
      lastOutputAtMs: oldOutput,
      stateStartedAtMs: T0 - 400_000
    })
  const bots = () => [
    makeBot([localWorker()], { id: 'bot-local', name: 'Bot Local', hostKind: 'local' }),
    makeBot([remoteWorker()], { id: 'bot-remote', name: 'Bot Remoto', hostKind: 'ssh' })
  ]
  assert.deepEqual(evaluate(tracker, T0, bots()), [])
  // 1º poll saudável cria pendência para os dois, ainda sem alertar
  assert.deepEqual(evaluate(tracker, T0 + 15_000, bots()), [])
  // local degradado (expired) limpa pendência local e não alerta; remoto confirma e alerta
  const degradedLocal = degradationOf(degradationSource('worktree-ps:local', 'expired'))
  const during = evaluate(tracker, T0 + 30_000, bots(), OPT_IN, degradedLocal)
  assert.equal(during.length, 1)
  assert.equal(during[0].scope, 'remote')
  assert.equal(during[0].workerKey, 'remote-stale')
  // local recupera: pendência foi limpa, então o primeiro poll saudável não alerta
  assert.deepEqual(evaluate(tracker, T0 + 31_000, bots()), [])
  const recoveredLocal = evaluate(tracker, T0 + 45_000, bots())
  assert.equal(recoveredLocal.length, 1)
  assert.equal(recoveredLocal[0].scope, 'local')
  assert.equal(recoveredLocal[0].workerKey, 'local-stale')

  // Fonte remota degradada não bloqueia o escopo local saudável
  const trackerRemoteDeg = new WorkerAlertTracker()
  const local2 = makeWorker({
    dispatchId: 'local-stale-2',
    hostKind: 'local',
    lastOutputAtMs: oldOutput,
    stateStartedAtMs: T0 - 400_000
  })
  const remote2 = makeWorker({
    dispatchId: 'remote-stale-2',
    hostKind: 'ssh',
    lastOutputAtMs: oldOutput,
    stateStartedAtMs: T0 - 400_000
  })
  const bots2 = [
    makeBot([local2], { id: 'bot-l2', name: 'Bot L2', hostKind: 'local' }),
    makeBot([remote2], { id: 'bot-r2', name: 'Bot R2', hostKind: 'ssh' })
  ]
  assert.deepEqual(evaluate(trackerRemoteDeg, T0, bots2), [])
  const degradedRemote = degradationOf(degradationSource('worktree-ps:remote', 'degraded'))
  assert.deepEqual(evaluate(trackerRemoteDeg, T0 + 15_000, bots2, OPT_IN, degradedRemote), [])
  const healthyNext = evaluate(trackerRemoteDeg, T0 + 30_000, bots2)
  assert.equal(healthyNext.length, 1)
  assert.equal(healthyNext[0].scope, 'local')
  assert.equal(healthyNext[0].workerKey, 'local-stale-2')
})

test('11c. degradação remota bloqueia falha remota e não re-notifica após recuperação', () => {
  const tracker = new WorkerAlertTracker()
  const localBot = (state: WorkerExecution['state']) =>
    makeBot(
      [makeWorker({ dispatchId: 'l-deg', hostKind: 'local', state })],
      { id: 'bot-ld', name: 'Bot LD', hostKind: 'local' }
    )
  const remoteBot = (state: WorkerExecution['state']) =>
    makeBot(
      [makeWorker({ dispatchId: 'r-deg', host: 'SSH', hostKind: 'ssh', state })],
      { id: 'bot-rd', name: 'Bot RD', hostKind: 'ssh' }
    )
  assert.deepEqual(evaluate(tracker, T0, [localBot('working'), remoteBot('working')]), [])
  const degraded = degradationOf(degradationSource('workers:remote', 'expired'))
  const transitions = evaluate(
    tracker,
    T0 + 15_000,
    [localBot('failed'), remoteBot('failed')],
    OPT_IN,
    degraded
  )
  assert.equal(transitions.length, 1)
  assert.equal(transitions[0].scope, 'local')
  assert.equal(transitions[0].workerKey, 'l-deg')
  assert.deepEqual(
    evaluate(tracker, T0 + 30_000, [localBot('failed'), remoteBot('failed')]),
    []
  )
})

test('11d. fontes genéricas workers:all, workers e worktree-ps bloqueiam ambos os escopos', () => {
  const botsForStates = (
    localState: WorkerExecution['state'],
    remoteState: WorkerExecution['state']
  ) => [
    makeBot([makeWorker({ dispatchId: 'l-all', host: 'Local', hostKind: 'local', state: localState })], {
      id: 'bot-la',
      name: 'Bot L',
      hostKind: 'local'
    }),
    makeBot([makeWorker({ dispatchId: 'r-all', host: 'SSH', hostKind: 'ssh', state: remoteState })], {
      id: 'bot-ra',
      name: 'Bot R',
      hostKind: 'ssh'
    })
  ]
  for (const sourceKey of ['workers:all', 'workers', 'worktree-ps']) {
    const tracker = new WorkerAlertTracker()
    assert.deepEqual(evaluate(tracker, T0, botsForStates('working', 'working')), [])
    const degraded = degradationOf(degradationSource(sourceKey, 'degraded'))
    assert.deepEqual(
      evaluate(tracker, T0 + 15_000, botsForStates('failed', 'failed'), OPT_IN, degraded),
      [],
      `${sourceKey} deveria silenciar ambos os escopos`
    )
    assert.deepEqual(
      evaluate(tracker, T0 + 30_000, botsForStates('failed', 'failed')),
      []
    )
  }
})

test('12. salto de relógio e retorno de suspensão zeram pendências e emitem 0 alertas no salto', () => {
  const tracker = new WorkerAlertTracker()
  const initialOutput = T0 - 170_000
  const staleWorker = (state: WorkerExecution['state'] = 'working') =>
    makeWorker({
      dispatchId: 'w-jump',
      state,
      lastOutputAtMs: initialOutput,
      stateStartedAtMs: T0 - 400_000
    })
  assert.deepEqual(evaluate(tracker, T0, [makeBot([staleWorker('working')])]), [])
  assert.deepEqual(evaluate(tracker, T0 + 15_000, [makeBot([staleWorker('working')])]), [])
  assert.equal(POLL_CLOCK_JUMP_MS, 120_000)

  const lastPoll = T0 + 15_000
  const afterJump = lastPoll + POLL_CLOCK_JUMP_MS + 1
  // Salto > 120s: mesmo com stale + transição para failed, retorna 0 alertas
  assert.deepEqual(
    evaluate(tracker, afterJump, [makeBot([staleWorker('failed')])]),
    []
  )
  // Falha do salto virou baseline silencioso; pendência antiga foi zerada
  assert.deepEqual(
    evaluate(tracker, afterJump + 15_000, [makeBot([staleWorker('failed')])]),
    []
  )
  assert.deepEqual(
    evaluate(tracker, afterJump + 30_000, [makeBot([staleWorker('failed')])]),
    []
  )
  // Voltando a working stale, exige janela completa de carência pós-suspensão
  const workingBots = [makeBot([staleWorker('working')])]
  assert.deepEqual(evaluate(tracker, afterJump + 45_000, workingBots), [])
  assert.deepEqual(evaluate(tracker, afterJump + 60_000, workingBots), [])
  assert.deepEqual(evaluate(tracker, afterJump + 140_000, workingBots), [])
  // Fim da carência: 1º poll apenas registra pendência
  assert.deepEqual(evaluate(tracker, afterJump + 180_000, workingBots), [])
  const events = evaluate(tracker, afterJump + 190_000, workingBots)
  assert.equal(events.length, 1)
  assert.equal(events[0].kind, 'stale')
  assert.equal(events[0].lastOutputAtMs, initialOutput)

  // Salto para trás (now < lastPollAtMs) também zera pendências e aplica carência
  const backwardTracker = new WorkerAlertTracker()
  const backwardOutput = T0 - 175_000
  const backwardWorker = () =>
    makeWorker({
      dispatchId: 'w-backward',
      state: 'working',
      lastOutputAtMs: backwardOutput,
      stateStartedAtMs: T0 - 900_000
    })
  const bots = [makeBot([backwardWorker()])]
  assert.deepEqual(evaluate(backwardTracker, T0, bots), [])
  assert.deepEqual(evaluate(backwardTracker, T0 + 15_000, bots), [])
  assert.deepEqual(evaluate(backwardTracker, T0 - 60_000, bots), [])
  assert.deepEqual(evaluate(backwardTracker, T0 - 45_000, bots), [])
  assert.deepEqual(evaluate(backwardTracker, T0 - 30_000, bots), [])
  assert.deepEqual(evaluate(backwardTracker, T0 + 60_000, bots), [])
  assert.deepEqual(evaluate(backwardTracker, T0 + 120_000, bots), [])
  const backwardEvents = evaluate(backwardTracker, T0 + 130_000, bots)
  assert.equal(backwardEvents.length, 1)
  assert.equal(backwardEvents[0].kind, 'stale')
})

test('13. snooze suprime alertas sem retroativos e snooze(0) reativa imediatamente', () => {
  const tracker = new WorkerAlertTracker()
  const failureWorker = (state: WorkerExecution['state']) =>
    makeWorker({
      dispatchId: 'w-snooze-fail',
      state,
      failureSummary: 'falha durante snooze'
    })
  const staleWorker = (lastOutputAtMs: number) =>
    makeWorker({
      dispatchId: 'w-snooze-stale',
      lastOutputAtMs,
      stateStartedAtMs: T0 - 900_000
    })
  const bots = (failedState: WorkerExecution['state'], lastOutputAtMs: number) => [
    makeBot([failureWorker(failedState)], { id: 'bot-fail', name: 'Bot Falha' }),
    makeBot([staleWorker(lastOutputAtMs)], { id: 'bot-stale', name: 'Bot Stale' })
  ]
  assert.deepEqual(evaluate(tracker, T0, bots('working', T0)), [])
  assert.deepEqual(tracker.snooze(30, T0), { snoozedUntilMs: T0 + 30 * 60_000 })
  assert.equal(tracker.isSnoozed(T0), true)
  assert.equal(tracker.isSnoozed(T0 + 29 * 60_000), true)

  // Durante o snooze: falha nova e stale surgem; nada é emitido
  for (let offset = 100_000; offset <= 1_700_000; offset += 100_000) {
    assert.deepEqual(evaluate(tracker, T0 + offset, bots('failed', T0)), [])
  }
  assert.deepEqual(evaluate(tracker, T0 + 29 * 60_000, bots('failed', T0)), [])

  // Expiração em T0+31min, com gap de exatamente 120s desde o último poll
  const afterExpiry = T0 + 29 * 60_000 + POLL_CLOCK_JUMP_MS
  assert.equal(afterExpiry, T0 + 31 * 60_000)
  assert.equal(tracker.isSnoozed(afterExpiry), false)
  assert.deepEqual(evaluate(tracker, afterExpiry, bots('failed', T0)), [])
  assert.equal(tracker.getSnoozeState().snoozedUntilMs, null)

  // Worker que ficou stale durante o snooze não dispara retroativo com a mesma assinatura
  assert.deepEqual(evaluate(tracker, afterExpiry + 5_000, bots('failed', T0)), [])
  assert.deepEqual(evaluate(tracker, afterExpiry + 15_000, bots('failed', T0)), [])
  assert.deepEqual(evaluate(tracker, afterExpiry + 25_000, bots('failed', T0)), [])

  // Nova saída após o snooze rearma o stale (falha antiga segue silenciosa)
  const newOutput = afterExpiry + 60_000
  assert.deepEqual(evaluate(tracker, afterExpiry + 60_000, bots('failed', newOutput)), [])
  assert.deepEqual(evaluate(tracker, afterExpiry + 160_000, bots('failed', newOutput)), [])
  assert.deepEqual(evaluate(tracker, afterExpiry + 245_000, bots('failed', newOutput)), [])
  const freshStale = evaluate(tracker, afterExpiry + 255_000, bots('failed', newOutput))
  assert.equal(freshStale.length, 1)
  assert.equal(freshStale[0].kind, 'stale')
  assert.equal(freshStale[0].workerKey, 'w-snooze-stale')
  assert.equal(freshStale[0].lastOutputAtMs, newOutput)

  // snooze(0) reativa imediatamente
  const immediate = new WorkerAlertTracker()
  assert.deepEqual(
    evaluate(immediate, T0, [makeBot([failureWorker('working')], { id: 'bot-fail', name: 'Bot Falha' })]),
    []
  )
  immediate.snooze(30, T0)
  assert.deepEqual(immediate.snooze(0, T0), { snoozedUntilMs: null })
  assert.equal(immediate.isSnoozed(T0), false)
  const reactivated = evaluate(
    immediate,
    T0 + 15_000,
    [makeBot([failureWorker('failed')], { id: 'bot-fail', name: 'Bot Falha' })]
  )
  assert.equal(reactivated.length, 1)
  assert.equal(reactivated[0].kind, 'failed')
  assert.equal(reactivated[0].workerKey, 'w-snooze-fail')
})

test('14. falha/permissão alertam 1x na transição e respeitam cooldown de 15m contra flapping', () => {
  const tracker = new WorkerAlertTracker()
  const snap = (overrides: Partial<TestWorker> = {}) => [
    makeBot([
      makeWorker({
        dispatchId: 'w-failure',
        taskId: 'task-failure',
        workspaceLabel: 'feat-failure',
        ...overrides
      })
    ])
  ]
  assert.deepEqual(evaluate(tracker, T0, snap()), [])
  const failedEvent = evaluate(
    tracker,
    T0 + 15_000,
    snap({ state: 'failed', failureSummary: 'processo morreu' })
  )
  assert.equal(failedEvent.length, 1)
  assert.equal(failedEvent[0].kind, 'failed')
  assert.equal(failedEvent[0].workerKey, 'w-failure')
  assert.equal(failedEvent[0].scope, 'local')
  assert.equal(failedEvent[0].reason, 'processo morreu')
  // Permanece failed → não repete
  assert.deepEqual(evaluate(tracker, T0 + 30_000, snap({ state: 'failed' })), [])
  // Recupera working → 0
  assert.deepEqual(evaluate(tracker, T0 + 45_000, snap({ state: 'working' })), [])
  // Flapping failed → working → failed em <15min: cooldown bloqueia
  assert.deepEqual(evaluate(tracker, T0 + 60_000, snap({ state: 'failed' })), [])
  assert.deepEqual(evaluate(tracker, T0 + 75_000, snap({ state: 'working' })), [])
  // Mantém polls de 100s (<120s, sem salto) até completar 15min do 1º alerta
  for (let total = 175_000; total < 15_000 + WORKER_ALERT_COOLDOWN_MS; total += 100_000) {
    assert.deepEqual(evaluate(tracker, T0 + total, snap({ state: 'working' })), [])
  }
  const afterCooldown = evaluate(tracker, T0 + 915_000, snap({ state: 'failed' }))
  assert.equal(afterCooldown.length, 1)
  assert.equal(afterCooldown[0].kind, 'failed')
  assert.equal(afterCooldown[0].workerKey, 'w-failure')

  // Permission flapping também respeita cooldown por workerKey
  const permTracker = new WorkerAlertTracker()
  const permSnap = (overrides: Partial<TestWorker> = {}) => [
    makeBot([makeWorker({ dispatchId: 'w-perm-flap', ...overrides })])
  ]
  assert.deepEqual(evaluate(permTracker, T0, permSnap()), [])
  const firstPermission = evaluate(permTracker, T0 + 15_000, permSnap({ permissionBlocked: true }))
  assert.equal(firstPermission.length, 1)
  assert.equal(firstPermission[0].kind, 'permission')
  assert.deepEqual(evaluate(permTracker, T0 + 30_000, permSnap({ permissionBlocked: true })), [])
  assert.deepEqual(
    evaluate(permTracker, T0 + 45_000, permSnap({ permissionBlocked: false })),
    []
  )
  assert.deepEqual(evaluate(permTracker, T0 + 60_000, permSnap({ permissionBlocked: true })), [])
})

test('15. API pública: snooze/getSnoozeState/getAlertsState/reset e fallbacks de escopo/chave', () => {
  const tracker = new WorkerAlertTracker()
  assert.deepEqual(tracker.getSnoozeState(), { snoozedUntilMs: null })
  assert.deepEqual(
    tracker.getAlertsState({ notifyOnWorkerFailure: false, notifyOnStaleWorker: true }),
    { failureOptIn: false, staleOptIn: true, snoozedUntilMs: null }
  )
  assert.deepEqual(tracker.snooze(30, T0), { snoozedUntilMs: T0 + 1_800_000 })
  assert.equal(tracker.getSnoozeState(T0 + 1).snoozedUntilMs, T0 + 1_800_000)
  assert.deepEqual(tracker.getAlertsState(OPT_IN, T0 + 1_800_000), {
    failureOptIn: true,
    staleOptIn: true,
    snoozedUntilMs: null
  })
  assert.equal(tracker.isSnoozed(T0 + 1_800_000), false)

  // Fallback de escopo remoto via host 'SSH' e workerKey por workspaceId
  const scopeTracker = new WorkerAlertTracker()
  const sshWorker = (state: WorkerExecution['state']) =>
    makeWorker({
      dispatchId: '',
      workspaceId: 'ws-ssh-1',
      host: 'SSH',
      hostKind: undefined,
      hostId: undefined,
      state
    })
  const sshBot = (worker: WorkerExecution) =>
    makeBot([worker], {
      id: 'bot-ssh',
      name: 'Bot SSH',
      hostKind: undefined,
      hostId: undefined
    })
  assert.deepEqual(evaluate(scopeTracker, T0, [sshBot(sshWorker('working'))]), [])
  const sshEvents = evaluate(scopeTracker, T0 + 15_000, [sshBot(sshWorker('failed'))])
  assert.equal(sshEvents.length, 1)
  assert.equal(sshEvents[0].scope, 'remote')
  assert.equal(sshEvents[0].workerKey, 'ws-ssh-1')

  // Fallback de workerKey `${bot.id}:${workspaceLabel}`
  const keyTracker = new WorkerAlertTracker()
  const noIdWorker = (state: WorkerExecution['state']) =>
    makeWorker({
      dispatchId: '',
      workspaceId: undefined,
      workspaceLabel: 'feat-y',
      state
    })
  const botKey = (worker: WorkerExecution) =>
    makeBot([worker], { id: 'bot-fallback', name: 'Bot Fallback' })
  assert.deepEqual(evaluate(keyTracker, T0, [botKey(noIdWorker('working'))]), [])
  const keyEvents = evaluate(keyTracker, T0 + 15_000, [botKey(noIdWorker('failed'))])
  assert.equal(keyEvents.length, 1)
  assert.equal(keyEvents[0].workerKey, 'bot-fallback:feat-y')

  // reset volta ao baseline inicial: próximo poll não emite
  const resetTracker = new WorkerAlertTracker()
  assert.deepEqual(
    evaluate(resetTracker, T0, [makeBot([makeWorker({ dispatchId: 'w-reset', state: 'working' })])]),
    []
  )
  assert.equal(
    evaluate(
      resetTracker,
      T0 + 15_000,
      [makeBot([makeWorker({ dispatchId: 'w-reset', state: 'failed' })])]
    ).length,
    1
  )
  resetTracker.snooze(30, T0)
  resetTracker.reset()
  assert.deepEqual(resetTracker.getSnoozeState(), { snoozedUntilMs: null })
  assert.deepEqual(resetTracker.getAlertsState(OPT_IN), {
    failureOptIn: true,
    staleOptIn: true,
    snoozedUntilMs: null
  })
  assert.deepEqual(
    evaluate(
      resetTracker,
      T0 + 30_000,
      [makeBot([makeWorker({ dispatchId: 'w-reset', state: 'failed' })])]
    ),
    []
  )
})

test('16. P1 baseline: worker já stale no 1º poll não dispara nos polls 2 e 3 e nova saída rearma', () => {
  const tracker = new WorkerAlertTracker()
  const initialOutput = T0 - 600_000
  const botsAt = (lastOutputAtMs: number) => [
    makeBot([
      makeWorker({
        dispatchId: 'w-p1-baseline',
        lastOutputAtMs,
        stateStartedAtMs: T0 - 900_000
      })
    ])
  ]
  assert.deepEqual(evaluate(tracker, T0, botsAt(initialOutput), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, T0 + 15_000, botsAt(initialOutput), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, T0 + 30_000, botsAt(initialOutput), OPT_IN), [])

  const newOutput = T0 + 40_000
  assert.deepEqual(evaluate(tracker, T0 + 45_000, botsAt(newOutput), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, T0 + 145_000, botsAt(newOutput), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, T0 + 225_000, botsAt(newOutput), OPT_IN), [])
  const events = evaluate(tracker, T0 + 235_000, botsAt(newOutput), OPT_IN)
  assert.equal(events.length, 1)
  assert.equal(events[0].kind, 'stale')
  assert.equal(events[0].workerKey, 'w-p1-baseline')
  assert.equal(events[0].lastOutputAtMs, newOutput)
})

test('17. P1 snooze: worker stale durante snooze não alerta retroativo e nova saída rearma', () => {
  const tracker = new WorkerAlertTracker()
  const initialOutput = T0
  const botsAt = (lastOutputAtMs: number) => [
    makeBot([
      makeWorker({
        dispatchId: 'w-p1-snooze',
        lastOutputAtMs,
        stateStartedAtMs: T0 - 900_000
      })
    ])
  ]
  assert.deepEqual(evaluate(tracker, T0, botsAt(initialOutput), OPT_IN), [])
  assert.deepEqual(tracker.snooze(30, T0), { snoozedUntilMs: T0 + 30 * 60_000 })

  for (let offset = 100_000; offset <= 1_700_000; offset += 100_000) {
    assert.deepEqual(evaluate(tracker, T0 + offset, botsAt(initialOutput), OPT_IN), [])
  }
  assert.deepEqual(evaluate(tracker, T0 + 1_740_000, botsAt(initialOutput), OPT_IN), [])

  const afterSnooze = T0 + 1_860_000
  assert.equal(afterSnooze, T0 + 31 * 60_000)
  assert.equal(tracker.isSnoozed(afterSnooze), false)
  assert.deepEqual(evaluate(tracker, afterSnooze, botsAt(initialOutput), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, afterSnooze + 15_000, botsAt(initialOutput), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, afterSnooze + 30_000, botsAt(initialOutput), OPT_IN), [])

  const newOutput = afterSnooze + 60_000
  assert.deepEqual(evaluate(tracker, afterSnooze + 60_000, botsAt(newOutput), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, afterSnooze + 160_000, botsAt(newOutput), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, afterSnooze + 245_000, botsAt(newOutput), OPT_IN), [])
  const events = evaluate(tracker, afterSnooze + 255_000, botsAt(newOutput), OPT_IN)
  assert.equal(events.length, 1)
  assert.equal(events[0].kind, 'stale')
  assert.equal(events[0].workerKey, 'w-p1-snooze')
  assert.equal(events[0].lastOutputAtMs, newOutput)
})

test('19. Item #190: worker OpenCode avançando rodadas/tools não alerta stale; parado de verdade alerta', () => {
  const tracker = new WorkerAlertTracker()
  const roundSeries = (atMs: number) => ({
    rounds: [
      {
        atMs: atMs - 30_000,
        input: 100,
        cacheRead: 900,
        cacheWrite: 0,
        context: 1_000,
        output: 10
      },
      { atMs, input: 100, cacheRead: 1_000, cacheWrite: 0, context: 1_100, output: 10 }
    ],
    total: 22,
    medianContext: 1_000,
    peakContext: 1_100,
    peakRound: 22,
    lastContext: 1_100,
    missCount: 0
  })
  const botsAt = (lastRoundAtMs: number | null, lastToolAtMs: number | null) => [
    makeBot([
      makeWorker({
        dispatchId: 'w-opencode-structured',
        state: 'working',
        stateStartedAtMs: T0 - 400_000,
        lastOutputAtMs: T0 - 600_000,
        ...(lastRoundAtMs !== null
          ? { lastRoundAtMs, rounds: roundSeries(lastRoundAtMs) }
          : {}),
        ...(lastToolAtMs !== null
          ? {
              lastToolAtMs,
              toolLog: {
                telemetryAvailable: true,
                entries: [
                  {
                    timestampMs: lastToolAtMs,
                    timeBrt: '12:00:00',
                    tool: 'bash',
                    target: 'npm test',
                    status: 'live'
                  }
                ]
              }
            }
          : {})
      })
    ])
  ]
  assert.deepEqual(evaluate(tracker, T0, botsAt(T0 - 10_000, null), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, T0 + 20_000, botsAt(T0 + 15_000, null), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, T0 + 40_000, botsAt(null, T0 + 35_000), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, T0 + 60_000, botsAt(T0 + 30_000, T0 + 55_000), OPT_IN), [])
  // Atividade estruturada cessa em T0+55s: só alerta após >180s + histerese de 10s.
  assert.deepEqual(evaluate(tracker, T0 + 130_000, botsAt(T0 + 30_000, T0 + 55_000), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, T0 + 200_000, botsAt(T0 + 30_000, T0 + 55_000), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, T0 + 240_000, botsAt(T0 + 30_000, T0 + 55_000), OPT_IN), [])
  const events = evaluate(tracker, T0 + 255_000, botsAt(T0 + 30_000, T0 + 55_000), OPT_IN)
  assert.equal(events.length, 1)
  assert.equal(events[0].kind, 'stale')
  assert.equal(events[0].workerKey, 'w-opencode-structured')
  assert.equal(events[0].lastOutputAtMs, T0 + 55_000)
})

test('18. P1 suspensão: retorno pós-clockJump exige janela completa de carência e 2 polls', () => {
  const tracker = new WorkerAlertTracker()
  const preSuspendOutput = T0 - 60_000
  const workersAt = () => [
    makeBot([
      makeWorker({
        dispatchId: 'w-p1-suspend',
        lastOutputAtMs: preSuspendOutput,
        stateStartedAtMs: T0 - 400_000
      })
    ])
  ]
  assert.deepEqual(evaluate(tracker, T0, workersAt(), OPT_IN), [])
  const wakeAt = T0 + 600_000
  assert.deepEqual(evaluate(tracker, wakeAt, workersAt(), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, wakeAt + 12_000, workersAt(), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, wakeAt + 24_000, workersAt(), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, wakeAt + 100_000, workersAt(), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, wakeAt + 179_999, workersAt(), OPT_IN), [])
  assert.deepEqual(evaluate(tracker, wakeAt + 180_000, workersAt(), OPT_IN), [])
  const events = evaluate(tracker, wakeAt + 190_000, workersAt(), OPT_IN)
  assert.equal(events.length, 1)
  assert.equal(events[0].kind, 'stale')
  assert.equal(events[0].workerKey, 'w-p1-suspend')
  assert.equal(events[0].lastOutputAtMs, preSuspendOutput)
})
