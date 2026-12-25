import { assert, test } from 'orca/testing'
import type { TaskFlowItem } from '../types'
import {
  extractBotFolderFromPath,
  matchBotByExactToken,
  resolveHandoffTargetBot,
  resolveItemFlowBots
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
