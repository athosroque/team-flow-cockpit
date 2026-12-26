import { assert, test } from 'orca/testing'
import type { TaskFlowItem } from '../types'
import {
  extractBotFolderFromPath,
  matchBotByExactToken,
  resolveHandoffTargetBot,
  resolveItemFlowBots,
  resolveItemParticipants
} from './item-flow'

const BOTS = [
  { id: 'bot-team-lead', name: 'Team Lead', folder: 'team-lead', hostId: 'local' },
  { id: 'bot-validador', name: 'Validador Entregas', folder: 'validador-entregas' },
  { id: 'bot-dev', name: 'Orca-Dev', folder: 'orca-dev' }
]

function makeItem(overrides: Partial<TaskFlowItem> = {}): TaskFlowItem {
  return {
    number: 161,
    title: 'Item de teste',
    ownerBotId: 'bot-team-lead',
    ownerBotName: 'Team Lead',
    currentStage: 'autor',
    nextStepLabel: 'Validar',
    status: 'in-progress',
    progressPct: 50,
    linkedDispatches: [],
    updatedAtMs: 1_000,
    ...overrides
  }
}

test('item-flow: match de bot é exato/normalizado e não cai em substring ou sessão', () => {
  assert.equal(matchBotByExactToken(BOTS, 'bot-validador')?.id, 'bot-validador')
  assert.equal(matchBotByExactToken(BOTS, 'BOT:validador entregas')?.id, 'bot-validador')
  assert.equal(matchBotByExactToken(BOTS, 'validador-entregas')?.id, 'bot-validador')
  assert.equal(matchBotByExactToken(BOTS, 'validador')?.id, undefined)
  assert.equal(matchBotByExactToken(BOTS, 'orca_session_id:11111111-1111-4111-8111-111111111111'), undefined)
  assert.equal(matchBotByExactToken(BOTS, 'team'), undefined)
  assert.equal(matchBotByExactToken([], 'bot-team-lead'), undefined)
})

test('item-flow: pasta de bot só vem de ~/.orca/bots e destino do handoff degrada sem bot', () => {
  assert.equal(
    extractBotFolderFromPath('C:\\Users\\athos\\.orca\\bots\\validador-entregas\\'),
    'validador-entregas'
  )
  assert.equal(extractBotFolderFromPath('/home/u/.orca/bots/orca-dev'), 'orca-dev')
  assert.equal(extractBotFolderFromPath('C:\\repo\\bots\\validador-entregas'), undefined)
  assert.equal(extractBotFolderFromPath('C:\\repo\\validador-entregas'), undefined)

  assert.equal(
    resolveHandoffTargetBot(BOTS, {
      sessionBot: { botId: 'bot-validador', botName: 'Validador Entregas' }
    })?.id,
    'bot-validador'
  )
  assert.equal(
    resolveHandoffTargetBot(BOTS, { messageToHandle: 'bot:orca-dev' })?.id,
    'bot-dev'
  )
  assert.equal(
    resolveHandoffTargetBot(BOTS, {
      launchDirectory: 'C:\\Users\\u\\.orca\\bots\\validador-entregas'
    })?.id,
    'bot-validador'
  )
  assert.equal(
    resolveHandoffTargetBot(BOTS, {
      sessionBot: { botId: 'bot-inexistente', botName: 'Bot Fantasma' },
      messageToHandle: 'orca_session_id:22222222-2222-4222-8222-222222222222',
      launchDirectory: 'C:\\repo\\validador-entregas'
    }),
    undefined
  )
})

test('item-flow: fluxo Dono → Executor usa targetBotId/nome exato e nunca inventa executor', () => {
  const withTargetName = resolveItemFlowBots(
    makeItem({ handoffTargetName: 'Validador Entregas' }),
    BOTS
  )
  assert.equal(withTargetName.owner?.botId, 'bot-team-lead')
  assert.equal(withTargetName.owner?.botName, 'Team Lead')
  assert.equal(withTargetName.owner?.matched, true)
  assert.equal(withTargetName.executor?.botId, 'bot-validador')
  assert.equal(withTargetName.executor?.botName, 'Validador Entregas')
  assert.equal(withTargetName.hasHandoff, true)

  const withTargetId = resolveItemFlowBots(
    makeItem({ handoffTargetName: 'nome antigo', handoffTargetBotId: 'bot-dev' }),
    BOTS
  )
  assert.equal(withTargetId.executor?.botId, 'bot-dev')

  const sameOwner = resolveItemFlowBots(
    makeItem({ handoffTargetName: 'Team Lead' }),
    BOTS
  )
  assert.equal(sameOwner.executor, undefined)
  assert.equal(sameOwner.hasHandoff, false)

  const unknownTarget = resolveItemFlowBots(
    makeItem({ handoffTargetName: 'Bot Que Não Existe', assigneeBotName: 'Outro Fantasma' }),
    BOTS
  )
  assert.equal(unknownTarget.owner?.botId, 'bot-team-lead')
  assert.equal(unknownTarget.executor, undefined)
  assert.equal(unknownTarget.hasHandoff, false)

  const noBots = resolveItemFlowBots(
    makeItem({ handoffTargetName: 'Validador Entregas' }),
    []
  )
  assert.equal(noBots.owner?.matched, false)
  assert.equal(noBots.executor, undefined)
  assert.equal(noBots.hasHandoff, false)
})

test('item-flow participants: item Concluído sem handoffs exibe apenas o dono sem duplicar', () => {
  const participants = resolveItemParticipants(
    makeItem({ status: 'done', assigneeBotName: 'Team Lead', handoffTargetName: 'Team Lead' }),
    BOTS
  )
  assert.deepEqual(
    participants.map((participant) => [
      participant.botId,
      participant.botName,
      participant.role,
      participant.tone
    ]),
    [['bot-team-lead', 'Team Lead', 'owner', 'blue']]
  )
  assert.equal(participants[0]?.isOwner, true)
  assert.equal(participants[0]?.matched, true)
  assert.deepEqual(resolveItemParticipants({}, BOTS), [])
})

test('item-flow participants: cadeia real dono → executor → validador via sessões/sessionBots sem duplicar', () => {
  const participants = resolveItemParticipants(
    makeItem({
      usage: {
        delegatedSessions: [
          {
            sessionId: 'sess-dev',
            messageId: 'msg-dev',
            depth: 1,
            createdAtMs: 100,
            workerDispatchIds: ['ctx_dev']
          },
          {
            sessionId: 'sess-val',
            messageId: 'msg-val',
            depth: 2,
            createdAtMs: 200,
            workerDispatchIds: ['ctx_val']
          }
        ],
        dispatches: {}
      },
      assigneeBotName: 'Validador Entregas',
      handoffTargetName: 'Orca-Dev',
      handoffTargetBotId: 'bot-dev'
    }),
    BOTS,
    {
      'sess-dev': { botId: 'bot-dev', botName: 'Orca-Dev' },
      'sess-val': { botId: 'bot-validador', botName: 'Validador Entregas' }
    }
  )
  assert.deepEqual(
    participants.map((participant) => [
      participant.botId,
      participant.botName,
      participant.role,
      participant.tone
    ]),
    [
      ['bot-team-lead', 'Team Lead', 'owner', 'blue'],
      ['bot-dev', 'Orca-Dev', 'executor', 'green'],
      ['bot-validador', 'Validador Entregas', 'validator', 'purple']
    ]
  )
  assert.equal(participants[1]?.sessionId, 'sess-dev')
  assert.equal(participants[1]?.dispatchId, 'ctx_dev')
  assert.equal(participants[2]?.depth, 2)

  const failed = resolveItemParticipants(
    makeItem({
      usage: {
        delegatedSessions: [
          {
            sessionId: 'sess-val',
            messageId: 'msg-val',
            depth: 1,
            workerDispatchIds: ['ctx_val']
          }
        ]
      },
      timelineNodes: [
        {
          id: 'failure:ctx_val',
          kind: 'failure-branch',
          order: 0,
          title: 'Falha',
          subtitle: '',
          badge: 'Falhou',
          tone: 'failure',
          dispatchId: 'ctx_val'
        }
      ]
    }),
    BOTS,
    { 'sess-val': { botId: 'bot-validador', botName: 'Validador Entregas' } }
  )
  assert.equal(failed[1]?.role, 'validator')
  assert.equal(failed[1]?.tone, 'amber')
})

test('item-flow participants: sessão sem bot resolvível não inventa participante', () => {
  const participants = resolveItemParticipants(
    makeItem({
      usage: {
        delegatedSessions: [
          { sessionId: 'sess-orfa', messageId: 'msg-orfa', depth: 1 }
        ]
      }
    }),
    BOTS,
    {}
  )
  assert.deepEqual(
    participants.map((participant) => participant.botName),
    ['Team Lead']
  )
})
