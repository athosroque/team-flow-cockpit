// Testes dos ícones reais de agente e do papel vindo do CLI (motor/prefixo normalizado).
import { assert, test } from 'orca/testing'
import {
  agentEngine,
  agentIconFor,
  fullRoleLabelFor,
  mergeBotRecords,
  modelLabelFor,
  modelStatusFor,
  roleLabelFor
} from './bot-fs-reader'
import type { BotFsRecord, BotMeta } from '../types'

test('agentIconFor: motor/prefixo normalizado vira o ícone real do agente', () => {
  assert.equal(agentIconFor('opencode'), 'assets/agent-icons/opencode.png')
  assert.equal(agentIconFor('opencode-go'), 'assets/agent-icons/opencode.png')
  assert.equal(agentIconFor('antigravity'), 'assets/agent-icons/antigravity.png')
  assert.equal(agentIconFor('antigravity/gemini-pro'), 'assets/agent-icons/antigravity.png')
  assert.equal(agentIconFor('gemini-2.5-pro'), 'assets/agent-icons/gemini.png')
  assert.equal(agentIconFor('claude'), 'assets/agent-icons/openclaude.png')
  assert.equal(agentIconFor('openclaude'), 'assets/agent-icons/openclaude.png')
  assert.equal(agentIconFor('anthropic/claude-sonnet'), 'assets/agent-icons/openclaude.png')
  assert.equal(agentIconFor('copilot'), 'assets/agent-icons/copilot.png')
  assert.equal(agentIconFor('cursor'), 'assets/agent-icons/cursor.png')
})

test('agentIconFor: agente desconhecido/vazio/other nunca vira opencode.png', () => {
  assert.equal(agentIconFor('other'), null)
  assert.equal(agentIconFor(''), null)
  assert.equal(agentIconFor(null), null)
  assert.equal(agentIconFor(undefined), null)
  assert.equal(agentIconFor('agente-misterioso'), null)
})

test('roleLabelFor: specialty viva do CLI vence o mapa fixo por pasta', () => {
  assert.equal(
    roleLabelFor('repo-xeon', 'Merge --no-ff · Push · Sync GitHub'),
    'Merge --no-ff · Push · Sync GitHub'
  )
  assert.ok(roleLabelFor('repo-xeon').includes('Merge --no-ff'))
  assert.ok(roleLabelFor('repo-xeon').includes('Push'))
})

test('roleLabelFor: specialty longa é resumida de forma limpa', () => {
  const long = 'x'.repeat(400)
  const label = roleLabelFor('cebraspe', long)
  assert.ok(label.length <= 120)
  assert.ok(label.endsWith('…'))
})

test('roleLabelFor: sem specialty usa a pasta registrada e, sem pasta, o padrão', () => {
  assert.ok(roleLabelFor('cebraspe', '   ').includes('Crawler'))
  assert.equal(roleLabelFor('pasta-desconhecida'), 'Bot do time')
})


test('fullRoleLabelFor preserva specialty completa sem truncar em 120 chars', () => {
  const longa = 'A'.repeat(180)
  assert.equal(fullRoleLabelFor('frontend-3d', longa), longa)
  assert.equal(roleLabelFor('frontend-3d', longa).endsWith('…'), true)
  assert.equal(roleLabelFor('frontend-3d', longa).length, 120)
})

test('agentEngine reconhece variantes antigravity/modelo e opencode', () => {
  assert.equal(agentEngine('antigravity'), 'antigravity')
  assert.equal(agentEngine('antigravity/gemini-4-hydrogen'), 'antigravity')
  assert.equal(agentEngine('gemini'), 'antigravity')
  assert.equal(agentEngine('opencode/opencode-go/deepseek-v4.1-flash'), 'opencode')
  assert.equal(agentEngine('claude'), 'other')
})

test('modelLabelFor exibe provider/model real e nunca inventa DeepSeek quando ausente', () => {
  assert.equal(
    modelLabelFor('opencode/opencode-go/deepseek-v4.1-flash'),
    'OpenCode Go · deepseek-v4.1-flash'
  )
  assert.equal(modelLabelFor('opencode/big-pickle'), 'OpenCode · big-pickle')
  const unspecified = modelLabelFor('opencode')
  assert.equal(unspecified, 'OpenCode · modelo não especificado (padrão)')
  assert.equal(unspecified.includes('DeepSeek'), false)
  assert.equal(modelLabelFor('antigravity'), 'Antigravity · modelo não especificado (padrão)')
  assert.equal(modelLabelFor(''), 'Agente')
})

test('modelStatusFor destaca padrão esperado, omissão e modelo gratuito/fora do padrão', () => {
  assert.equal(modelStatusFor('opencode/opencode-go/deepseek-v4.1-flash'), 'standard')
  assert.equal(modelStatusFor('opencode-go/deepseek-v4.1-flash'), 'standard')
  assert.equal(modelStatusFor('opencode'), 'unspecified')
  assert.equal(modelStatusFor('opencode/'), 'unspecified')
  assert.equal(modelStatusFor('opencode/big-pickle'), 'nonstandard')
  assert.equal(modelStatusFor('opencode/opencode-go/subq-savant-1.4-free'), 'nonstandard')
  assert.equal(modelStatusFor('opencode/opencode/free-model'), 'nonstandard')
  assert.equal(modelStatusFor('opencode/opencode-go/outro-modelo'), 'nonstandard')
  assert.equal(modelStatusFor('antigravity'), 'unspecified')
  assert.equal(modelStatusFor('antigravity/gemini-4-hydrogen'), 'standard')
})

function botRecord(overrides: {
  id: string
  name: string
  folder: string
  src: string
  agent?: string
  avatarRaw?: string | null
  avatarColor?: string | null
  avatarRevision?: number | null
  avatarMtimeMs?: number | null
  avatarSize?: number | null
}): BotFsRecord {
  return {
    folder: overrides.folder,
    id: overrides.id,
    name: overrides.name,
    agent: overrides.agent ?? 'opencode',
    avatarRaw: overrides.avatarRaw === undefined ? 'upload:remoto' : overrides.avatarRaw,
    avatarColor: overrides.avatarColor === undefined ? '#0284c7' : overrides.avatarColor,
    generatedOverMascot: null,
    avatarRevision: overrides.avatarRevision === undefined ? 1 : overrides.avatarRevision,
    avatarPngPath: null,
    avatarMtimeMs: overrides.avatarMtimeMs === undefined ? 100 : overrides.avatarMtimeMs,
    avatarSize: overrides.avatarSize === undefined ? 200 : overrides.avatarSize,
    avatar: { kind: 'data', src: overrides.src }
  }
}

function dataUrl(token: string): string {
  return `data:image/png;base64,${Buffer.from(token, 'utf8').toString('base64')}`
}

test('mergeBotRecords: bots ssh recebem avatar data-url do remoteRecords vencendo asset/mascote', () => {
  const specs = [
    {
      id: '0de5d36c-d887-4731-8908-3b4704a4df2d',
      name: 'Cebraspe',
      folder: 'cebraspe'
    },
    {
      id: '8f1382e1-1bfc-4f2f-97c0-8a1adff61476',
      name: 'Producao-3D',
      folder: 'custos-3d'
    },
    {
      id: '6e62ee14-0374-40d2-aa2b-d448eadd225a',
      name: 'Pentest-Xeon',
      folder: 'pentest-xeon'
    },
    {
      id: '450e5fea-e28d-4048-beb4-197ec58c1737',
      name: 'Repo-Xeon',
      folder: 'repo-xeon'
    },
    {
      id: 'f2ceac4d-532a-496b-9240-960b3e27621f',
      name: 'Infra-Xeon',
      folder: 'homelab-infra'
    }
  ]
  const remoteRecords = specs.map((spec) =>
    botRecord({
      id: spec.id,
      name: spec.name,
      folder: spec.folder,
      src: dataUrl(`remoto-${spec.name}`),
      agent: 'antigravity',
      avatarColor: '#123456',
      avatarRevision: 7,
      avatarMtimeMs: 555,
      avatarSize: 666
    })
  )
  const metas: BotMeta[] = specs.map((spec) => ({
    id: spec.id,
    name: spec.name,
    agent: 'opencode/opencode-go/deepseek-v4.1-flash',
    hostKind: 'ssh'
  }))

  const merged = mergeBotRecords([], metas, { botListOk: true, remoteRecords })
  assert.equal(merged.length, 5)
  for (const spec of specs) {
    const bot = merged.find((record) => record.id === spec.id)
    assert.ok(bot, `${spec.name} deveria existir`)
    assert.equal(bot?.folder, spec.folder)
    assert.equal(bot?.avatar.kind, 'data')
    assert.equal(bot?.avatar.src, dataUrl(`remoto-${spec.name}`))
    assert.equal(bot?.agent, 'opencode/opencode-go/deepseek-v4.1-flash')
    assert.equal(bot?.avatarColor, '#123456')
    assert.equal(bot?.avatarRevision, 7)
    assert.equal(bot?.avatarMtimeMs, 555)
    assert.equal(bot?.avatarSize, 666)
  }
})

test('mergeBotRecords: bot ssh casa remoteRecords por id e, sem id, por nome normalizado', () => {
  const infraId = 'f2ceac4d-532a-496b-9240-960b3e27621f'
  const remoteRecords = [
    botRecord({
      id: 'outro-id',
      name: 'Infra-Xeon',
      folder: 'homelab-infra',
      src: dataUrl('errado')
    }),
    botRecord({
      id: infraId,
      name: 'Infra-Xeon',
      folder: 'homelab-infra',
      src: dataUrl('certo')
    }),
    botRecord({
      id: 'id-antigo',
      name: '  cebraspe  ',
      folder: 'cebraspe',
      src: dataUrl('por-nome')
    })
  ]
  const metas: BotMeta[] = [
    { id: infraId, name: 'Infra-Xeon', agent: 'opencode', hostKind: 'ssh' },
    { id: 'id-novo', name: 'Cebraspe', agent: 'opencode', hostKind: 'ssh' }
  ]

  const merged = mergeBotRecords([], metas, { botListOk: true, remoteRecords })
  assert.equal(merged.length, 2)
  assert.equal(
    merged.find((record) => record.id === infraId)?.avatar.src,
    dataUrl('certo')
  )
  assert.equal(
    merged.find((record) => record.folder === 'cebraspe')?.avatar.src,
    dataUrl('por-nome')
  )
})

test('mergeBotRecords: bots locais ignoram homônimo antigo em remoteRecords e usam só diskRecords', () => {
  const teamLeadId = '3e1b14e4-2112-420d-b412-08aaca447e19'
  const frontendId = 'c32a718e-bde6-47a0-bb3b-e61203567521'
  const curriculoId = '5657ae7c-93d6-49a1-ae29-978f6106acc2'
  const localDisk = [
    botRecord({
      id: teamLeadId,
      name: 'Team lead-3D',
      folder: 'fabrica3d',
      src: dataUrl('local-team-lead'),
      avatarRaw: 'upload:local',
      avatarColor: '#6d28d9'
    })
  ]
  const remoteRecords = [
    botRecord({
      id: teamLeadId,
      name: 'Team lead-3D',
      folder: 'fabrica3d',
      src: dataUrl('xeon-antigo-team-lead')
    }),
    botRecord({
      id: frontendId,
      name: 'Frontend-3D',
      folder: 'frontend-3d',
      src: dataUrl('xeon-antigo-frontend')
    }),
    botRecord({
      id: curriculoId,
      name: 'Currículo',
      folder: 'curriculo',
      src: dataUrl('xeon-antigo-curriculo')
    })
  ]
  const metas: BotMeta[] = [
    { id: teamLeadId, name: 'Team lead-3D', agent: 'antigravity', hostKind: 'local' },
    { id: frontendId, name: 'Frontend-3D', agent: 'opencode', hostKind: 'local' },
    { id: curriculoId, name: 'Currículo', agent: 'opencode' }
  ]

  const merged = mergeBotRecords(localDisk, metas, { botListOk: true, remoteRecords })
  assert.equal(merged.length, 3)

  const teamLead = merged.find((record) => record.id === teamLeadId)
  assert.equal(teamLead?.folder, 'fabrica3d')
  assert.equal(teamLead?.avatar.kind, 'data')
  assert.equal(teamLead?.avatar.src, dataUrl('local-team-lead'))
  assert.equal(teamLead?.avatarRaw, 'upload:local')

  const frontend = merged.find((record) => record.id === frontendId)
  assert.equal(frontend?.folder, 'frontend-3d')
  assert.notEqual(frontend?.avatar.src, dataUrl('xeon-antigo-frontend'))
  assert.equal(frontend?.avatar.kind, 'asset')
  assert.equal(frontend?.avatar.src, 'assets/bot-avatars/frontend-3d.png')

  const curriculo = merged.find((record) => record.id === curriculoId)
  assert.equal(curriculo?.folder, 'curriculo')
  assert.notEqual(curriculo?.avatar.src, dataUrl('xeon-antigo-curriculo'))
  assert.equal(curriculo?.avatar.kind, 'asset')
})
