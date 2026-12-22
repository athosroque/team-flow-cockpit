import { assert, test } from 'orca/testing'
import type { ActivityFeedEvent, BotNode, TelemetrySnapshot, WorkerExecution } from '../types'
import {
  activityDateDividerLabel,
  formatActivityFullDateTimeBrt,
  resolveActivityEventOpenTarget
} from './activity-view'

function botNode(overrides: Partial<BotNode> = {}): BotNode {
  return {
    id: 'bot-1',
    folder: '/bots/um',
    name: 'Bot Um',
    roleLabel: 'Bot',
    agent: 'opencode',
    modelLabel: 'OpenCode Go',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#3366ff',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    ...overrides
  }
}

function workerExecution(overrides: Partial<WorkerExecution> & { dispatchId: string }): WorkerExecution {
  return {
    taskId: 'task-1',
    parentBotId: 'bot-1',
    parentBotName: 'Bot Um',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go',
    host: 'Local',
    workspaceLabel: 'Worktree',
    state: 'working',
    startedAtMs: 1_000,
    ...overrides
  }
}

test('activity-view: separadores de data em BRT respeitam Hoje, Ontem, mesmo ano e outro ano', () => {
  const brt23 = Date.UTC(2026, 11, 23, 3, 0, 0)
  assert.equal(activityDateDividerLabel('23/12/2026', brt23), 'Hoje · 23/12')
  assert.equal(activityDateDividerLabel('22/12/2026', brt23), 'Ontem · 22/12')
  assert.equal(activityDateDividerLabel('20/12/2026', brt23), '20/12')
  assert.equal(activityDateDividerLabel('31/12/2025', brt23), '31/12/2025')

  const brtBeforeMidnight = Date.UTC(2026, 11, 23, 2, 59, 0)
  assert.equal(activityDateDividerLabel('22/12/2026', brtBeforeMidnight), 'Hoje · 22/12')
  assert.equal(activityDateDividerLabel('21/12/2026', brtBeforeMidnight), 'Ontem · 21/12')
  assert.equal(activityDateDividerLabel('23/12/2026', brtBeforeMidnight), '23/12')

  const newYearBrt = Date.UTC(2026, 0, 1, 3, 0, 0)
  assert.equal(activityDateDividerLabel('01/01/2026', newYearBrt), 'Hoje · 01/01')
  assert.equal(activityDateDividerLabel('31/12/2025', newYearBrt), 'Ontem · 31/12')
  assert.equal(activityDateDividerLabel('invalida', brt23), 'invalida')
})

test('activity-view: data/hora completa em BRT sem duplicar BRT', () => {
  assert.equal(
    formatActivityFullDateTimeBrt({ dateBrt: '22/12/2026', timeBrt: '09:30:00' }),
    '22/12/2026 09:30:00 BRT'
  )
  assert.equal(
    formatActivityFullDateTimeBrt({ dateBrt: '22/12/2026', timeBrt: '09:30:00 BRT' }),
    '22/12/2026 09:30:00 BRT'
  )
  assert.equal(
    formatActivityFullDateTimeBrt({ dateBrt: '22/12/2026', timeBrt: '' }),
    '22/12/2026 BRT'
  )
})

test('activity-view: alvo de abertura prioriza workspace, depois bot/chat e retorna null sem vínculo', () => {
  const snapshot = {
    bots: [
      botNode({
        activeWorkers: [
          workerExecution({
            dispatchId: 'ctx_wt',
            workspaceId: 'wt-2::C:/repo/alpha',
            worktreeBranch: 'feat/alpha',
            worktreeIdentityKey: 'key-2',
            hostId: 'ssh:env',
            title: 'Tarefa do worker'
          }),
          workerExecution({
            dispatchId: 'ctx_bot',
            parentBotId: 'bot-1',
            chatId: 'chat-worker'
          })
        ]
      })
    ],
    sessionBots: {
      'sess-x': { botId: 'bot-1', botName: 'Bot Um', accentHex: '#3366ff' }
    },
    items: []
  } as unknown as TelemetrySnapshot

  const explicitWorkspace = resolveActivityEventOpenTarget(
    {
      workspaceId: 'wt-1',
      worktreeBranch: 'main',
      worktreeIdentityKey: 'key-1',
      hostId: 'local',
      workerLabel: 'Worker #1 (#7)'
    },
    snapshot
  )
  assert.deepEqual(explicitWorkspace, {
    kind: 'workspace',
    workspaceId: 'wt-1',
    identityKey: 'key-1',
    branch: 'main',
    hostId: 'local',
    label: 'Worker #1 (#7)'
  })

  const viaSnapshotWorker = resolveActivityEventOpenTarget({ dispatchId: 'ctx_wt' }, snapshot)
  assert.equal(viaSnapshotWorker?.kind, 'workspace')
  if (viaSnapshotWorker?.kind === 'workspace') {
    assert.equal(viaSnapshotWorker.workspaceId, 'wt-2::C:/repo/alpha')
    assert.equal(viaSnapshotWorker.identityKey, 'key-2')
    assert.equal(viaSnapshotWorker.branch, 'feat/alpha')
    assert.equal(viaSnapshotWorker.hostId, 'ssh:env')
    assert.equal(viaSnapshotWorker.label, 'Tarefa do worker')
  }

  const viaBotId = resolveActivityEventOpenTarget({ botId: 'bot-1' }, snapshot)
  assert.deepEqual(viaBotId, {
    kind: 'bot',
    botId: 'bot-1',
    botName: 'Bot Um',
    folder: '/bots/um',
    label: 'Bot Um'
  })

  const viaSession = resolveActivityEventOpenTarget({ sessionId: 'sess-x' }, snapshot)
  assert.equal(viaSession?.kind, 'bot')
  if (viaSession?.kind === 'bot') {
    assert.equal(viaSession.botId, 'bot-1')
    assert.equal(viaSession.botName, 'Bot Um')
  }

  const viaWorkerParent = resolveActivityEventOpenTarget({ dispatchId: 'ctx_bot' }, snapshot)
  assert.equal(viaWorkerParent?.kind, 'bot')
  if (viaWorkerParent?.kind === 'bot') {
    assert.equal(viaWorkerParent.botId, 'bot-1')
    assert.equal(viaWorkerParent.chatId, 'chat-worker')
    assert.equal(viaWorkerParent.folder, '/bots/um')
  }

  const viaItemOwner = resolveActivityEventOpenTarget({ itemOwnerBotId: 'bot-1' }, snapshot)
  assert.equal(viaItemOwner?.kind, 'bot')

  assert.equal(resolveActivityEventOpenTarget({}, snapshot), null)
  assert.equal(resolveActivityEventOpenTarget({}, null), null)

  const event: Partial<ActivityFeedEvent> = { workerLabel: 'Worker #1' }
  assert.equal(resolveActivityEventOpenTarget(event, snapshot), null)
})
