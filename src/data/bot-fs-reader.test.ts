// Testes dos ícones reais de agente e do papel vindo do CLI (motor/prefixo normalizado).
import { assert, test } from 'orca/testing'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  agentEngine,
  agentIconFor,
  canonicalAgentKey,
  fullRoleLabelFor,
  firstSoulParagraph,
  loadBotRecords,
  mergeBotRecords,
  modelLabelFor,
  modelSourceForLaunch,
  modelStatusFor,
  resolveAvatarSource,
  roleLabelFor
} from './bot-fs-reader'
import { deterministicAccentFor, deterministicMascotFor, MASCOT_CODES } from './bot-registry'
import type { BotFsRecord, BotMeta } from '../types'

test('agentIconFor: motor/prefixo normalizado vira o ícone real do agente', () => {
  const cases: Array<[string, string]> = [
    ['opencode', 'opencode.png'],
    ['opencode-go', 'opencode.png'],
    ['opencode/opencode-go/deepseek-v4.1-flash', 'opencode.png'],
    ['antigravity', 'antigravity.png'],
    ['antigravity/gemini-pro', 'antigravity.png'],
    ['gemini-2.5-pro', 'gemini.png'],
    ['claude', 'openclaude.png'],
    ['claude/claude-opus-4-6', 'openclaude.png'],
    ['openclaude', 'openclaude.png'],
    ['anthropic/claude-sonnet', 'openclaude.png'],
    ['copilot', 'copilot.png'],
    ['github-copilot', 'copilot.png'],
    ['cursor', 'cursor.png'],
    ['grok', 'grok.png'],
    ['xai/grok-4', 'grok.png'],
    ['kimi', 'kimi.png'],
    ['kimi-k2', 'kimi.png'],
    ['moonshot/kimi', 'kimi.png'],
    ['kilo', 'kilo.png'],
    ['cline', 'cline.png'],
    ['qwen-code', 'qwen-code.png'],
    ['qwen3-coder', 'qwen-code.png'],
    ['qoder', 'qoder.png'],
    ['qoder-cn', 'qoder-cn.png'],
    ['rovo', 'rovo.png'],
    ['droid', 'droid.png'],
    ['hermes', 'hermes.png'],
    ['devin', 'devin.png'],
    ['goose', 'goose.png'],
    ['crush', 'crush.png'],
    ['muse', 'muse.png'],
    ['trae', 'trae.png'],
    ['zcode', 'zcode.png'],
    ['dsh', 'dsh.png'],
    ['dsb', 'dsh.png'],
    ['jcode', 'jcode.png'],
    ['codebuddy', 'codebuddy.png'],
    ['codebuff', 'codebuff.png'],
    ['command-code', 'command-code.png'],
    ['continue', 'continue.png'],
    ['freebuff', 'freebuff.png'],
    ['autohand', 'autohand.png'],
    ['reasonix', 'reasonix.png'],
    ['kiro', 'kiro.png'],
    ['mimo-code', 'mimo-code.png'],
    ['minimax-code', 'minimax-code.png'],
    ['mistral-vibe', 'mistral-vibe.png'],
    ['prime-agent', 'prime-agent.png'],
    ['amp', 'amp.png'],
    ['ante', 'ante.png'],
    ['aug', 'aug.png'],
    ['openclaw', 'openclaw.png']
  ]
  for (const [agent, file] of cases) {
    assert.equal(agentIconFor(agent), `assets/agent-icons/${file}`, agent)
  }
})

test('agentIconFor: todos os PNGs mapeados existem em assets/agent-icons', async () => {
  const dir = path.join(import.meta.dirname, '..', '..', 'assets', 'agent-icons')
  const files = new Set(await fs.readdir(dir))
  const agents = [
    'opencode',
    'antigravity',
    'gemini',
    'claude',
    'copilot',
    'cursor',
    'grok',
    'kimi',
    'kilo',
    'cline',
    'qwen-code',
    'qoder',
    'qoder-cn',
    'rovo',
    'hermes',
    'droid',
    'devin',
    'goose',
    'crush',
    'muse',
    'trae',
    'zcode',
    'dsh',
    'jcode',
    'codebuddy',
    'codebuff',
    'command-code',
    'continue',
    'freebuff',
    'autohand',
    'reasonix',
    'kiro',
    'mimo-code',
    'minimax-code',
    'mistral-vibe',
    'prime-agent',
    'amp',
    'ante',
    'aug',
    'openclaw'
  ]
  for (const agent of agents) {
    const src = agentIconFor(agent)
    assert.ok(src, `ícone de ${agent}`)
    assert.ok(files.has(src.split('/').pop() as string), `PNG ausente: ${src}`)
  }
})

test('agentIconFor: agente desconhecido/vazio/other nunca vira opencode.png', () => {
  assert.equal(agentIconFor('other'), null)
  assert.equal(agentIconFor(''), null)
  assert.equal(agentIconFor(null), null)
  assert.equal(agentIconFor(undefined), null)
  assert.equal(agentIconFor('agente-misterioso'), null)
})

test('roleLabelFor: specialty viva do CLI vence o fallback genérico', () => {
  assert.equal(
    roleLabelFor('integration', 'Merge --no-ff · Push · Sync GitHub'),
    'Merge --no-ff · Push · Sync GitHub'
  )
  assert.equal(roleLabelFor('integration'), 'Bot do time')
})

test('roleLabelFor: specialty longa é resumida de forma limpa', () => {
  const long = 'x'.repeat(400)
  const label = roleLabelFor('crawler-bot', long)
  assert.ok(label.length <= 120)
  assert.ok(label.endsWith('…'))
})

test('roleLabelFor: sem specialty usa fallback genérico independente da pasta', () => {
  assert.equal(roleLabelFor('crawler-bot', '   '), 'Bot do time')
  assert.equal(roleLabelFor('pasta-desconhecida'), 'Bot do time')
})


test('firstSoulParagraph extrai o 1º parágrafo descritivo do SOUL.md', () => {
  const paragraph =
    'Contribuir e dar suporte ao Orca e ao team-flow-cockpit diretamente no Windows, com workspaces locais e validações Linux delegadas ao Xeon via --on homelab-backend-tailscale.'
  const markdown = `# Orca-Dev\n\n${paragraph.replace(' e ao ', ' e ao\n')}\n\n## How I work\n\n- Watches: issues\n- Does: corrige\n`
  assert.equal(firstSoulParagraph(markdown), paragraph)
  assert.equal(firstSoulParagraph('# Só título\n\n## How I work\n\n- item\n'), undefined)
  assert.equal(firstSoulParagraph('# T\n\n## Sem parágrafo\n\n1. lista\n'), undefined)
  const long = 'palavra '.repeat(120).trim()
  const capped = firstSoulParagraph(`# T\n\n${long}`)
  assert.ok(capped)
  assert.ok(capped.length <= 500)
  assert.ok(capped.endsWith('…'))
})

test('loadBotRecords lê 1º parágrafo integral do SOUL.md para fullRoleLabel', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cockpit-bot-soul-'))
  try {
    const botDir = path.join(root, 'team-lead-3d')
    const semSoulDir = path.join(root, 'bot-sem-soul')
    await fs.mkdir(botDir, { recursive: true })
    await fs.mkdir(semSoulDir, { recursive: true })
    const soulParagraph =
      'Coordenação, operação de catálogo/staging e release management da Fábrica 3D diretamente no Windows via MCP fabrica-3d, priorizando best-sellers comprovados, cálculos determinísticos em Python/Decimal e exigindo aprovação humana obrigatória antes de qualquer publicação em produção.'
    assert.ok(soulParagraph.length >= 220)
    await fs.writeFile(
      path.join(botDir, 'bot.json'),
      JSON.stringify({ id: 'bot-lead-3d', name: 'Team lead-3D', agent: 'antigravity' }),
      'utf8'
    )
    await fs.writeFile(
      path.join(botDir, 'SOUL.md'),
      `# Team lead-3D\n\n${soulParagraph}\n\n## How I work\n\n- Onde olho: catálogo\n- Como opero: fluxo linear\n`,
      'utf8'
    )
    await fs.writeFile(
      path.join(semSoulDir, 'bot.json'),
      JSON.stringify({ id: 'bot-sem-soul', name: 'Bot sem SOUL', agent: 'opencode' }),
      'utf8'
    )
    const records = await loadBotRecords(root)
    const lead = records.find((record) => record.id === 'bot-lead-3d')
    const semSoul = records.find((record) => record.id === 'bot-sem-soul')
    assert.equal(lead?.fullRoleLabel, soulParagraph)
    assert.equal(lead?.fullRoleLabel?.includes('…'), false)
    assert.equal(semSoul?.fullRoleLabel, undefined)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('mergeBotRecords preserva fullRoleLabel do SOUL.md vencendo specialty truncado do CLI', () => {
  const soulParagraph =
    'Coordenação, operação de catálogo/staging e release management da Fábrica 3D diretamente no Windows via MCP fabrica-3d, priorizando best-sellers comprovados, cálculos determinísticos em Python/Decimal e exigindo aprovação humana obrigatória antes de qualquer publicação em produção.'
  const cliTruncated = `${soulParagraph.slice(0, 116)}…`
  assert.ok(soulParagraph.length >= 220)
  assert.equal(cliTruncated.length, 117)
  const disk = [
    botRecord({
      id: 'bot-lead-3d',
      name: 'Team lead-3D',
      folder: 'team-lead-3d',
      src: dataUrl('bot-lead-3d'),
      fullRoleLabel: soulParagraph
    })
  ]
  const merged = mergeBotRecords(
    disk,
    [{ id: 'bot-lead-3d', name: 'Team lead-3D', agent: 'antigravity', specialty: cliTruncated }],
    { botListOk: true }
  )
  assert.equal(merged[0].fullRoleLabel, soulParagraph)
  assert.notEqual(merged[0].fullRoleLabel, cliTruncated)

  const withoutSoul = mergeBotRecords(
    [botRecord({ id: 'bot-sem-soul', name: 'Bot sem SOUL', folder: 'bot-sem-soul', src: dataUrl('x') })],
    [{ id: 'bot-sem-soul', name: 'Bot sem SOUL', agent: 'opencode', specialty: cliTruncated }],
    { botListOk: true }
  )
  assert.equal(withoutSoul[0].fullRoleLabel, cliTruncated)
})

test('fullRoleLabelFor preserva specialty completa sem truncar em 120 chars', () => {
  const longa = 'A'.repeat(180)
  assert.equal(fullRoleLabelFor('frontend-bot', longa), longa)
  assert.equal(roleLabelFor('frontend-bot', longa).endsWith('…'), true)
  assert.equal(roleLabelFor('frontend-bot', longa).length, 120)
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

test('modelStatusFor: qualquer modelo explícito é standard e omissão vira unspecified', () => {
  assert.equal(modelStatusFor('opencode/opencode-go/deepseek-v4.1-flash'), 'standard')
  assert.equal(modelStatusFor('opencode-go/deepseek-v4.1-flash'), 'standard')
  assert.equal(modelStatusFor('opencode/big-pickle'), 'standard')
  assert.equal(modelStatusFor('opencode/opencode-go/subq-savant-1.4-free'), 'standard')
  assert.equal(modelStatusFor('opencode/opencode/free-model'), 'standard')
  assert.equal(modelStatusFor('opencode/opencode-go/outro-modelo'), 'standard')
  assert.equal(modelStatusFor('claude/claude-opus-4-6'), 'standard')
  assert.equal(modelStatusFor('antigravity/gemini-4-hydrogen'), 'standard')
  assert.equal(modelStatusFor('opencode'), 'unspecified')
  assert.equal(modelStatusFor('opencode/'), 'unspecified')
  assert.equal(modelStatusFor('antigravity'), 'unspecified')
  assert.equal(modelStatusFor(''), 'unspecified')
  assert.equal(modelStatusFor('   '), 'unspecified')
  assert.equal(modelStatusFor(null), 'unspecified')
  assert.equal(modelStatusFor(undefined), 'unspecified')
})

function botRecord(overrides: {
  id: string
  name: string
  folder: string
  src: string
  agent?: string
  rawAgent?: string
  launchModel?: string
  launchEffort?: string
  avatarRaw?: string | null
  avatarColor?: string | null
  avatarRevision?: number | null
  avatarMtimeMs?: number | null
  avatarSize?: number | null
  fullRoleLabel?: string
}): BotFsRecord {
  return {
    folder: overrides.folder,
    id: overrides.id,
    name: overrides.name,
    agent: overrides.agent ?? 'opencode',
    ...(overrides.rawAgent ? { rawAgent: overrides.rawAgent } : {}),
    ...(overrides.launchModel ? { launchModel: overrides.launchModel } : {}),
    ...(overrides.launchEffort ? { launchEffort: overrides.launchEffort } : {}),
    ...(overrides.fullRoleLabel ? { fullRoleLabel: overrides.fullRoleLabel } : {}),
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
      id: '00000000-0000-4000-8000-000000000006',
      name: 'Crawler Bot',
      folder: 'crawler-bot'
    },
    {
      id: '00000000-0000-4000-8000-000000000007',
      name: 'Build Bot',
      folder: 'build-bot'
    },
    {
      id: '00000000-0000-4000-8000-000000000008',
      name: 'Security Bot',
      folder: 'security-bot'
    },
    {
      id: '00000000-0000-4000-8000-000000000009',
      name: 'Repo Bot',
      folder: 'integration'
    },
    {
      id: '00000000-0000-4000-8000-000000000010',
      name: 'Infra Bot',
      folder: 'infra-bot'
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
  const infraId = '00000000-0000-4000-8000-000000000010'
  const remoteRecords = [
    botRecord({
      id: 'outro-id',
      name: 'Infra Bot',
      folder: 'infra-bot',
      src: dataUrl('errado')
    }),
    botRecord({
      id: infraId,
      name: 'Infra Bot',
      folder: 'infra-bot',
      src: dataUrl('certo')
    }),
    botRecord({
      id: 'id-antigo',
      name: '  Crawler Bot  ',
      folder: 'crawler-bot',
      src: dataUrl('por-nome')
    })
  ]
  const metas: BotMeta[] = [
    { id: infraId, name: 'Infra Bot', agent: 'opencode', hostKind: 'ssh' },
    { id: 'id-novo', name: 'Crawler Bot', agent: 'opencode', hostKind: 'ssh' }
  ]

  const merged = mergeBotRecords([], metas, { botListOk: true, remoteRecords })
  assert.equal(merged.length, 2)
  assert.equal(
    merged.find((record) => record.id === infraId)?.avatar.src,
    dataUrl('certo')
  )
  assert.equal(
    merged.find((record) => record.folder === 'crawler-bot')?.avatar.src,
    dataUrl('por-nome')
  )
})

test('mergeBotRecords: bot ssh nunca consome diskRecords local e preserva o homônimo local', () => {
  const localDisk = [
    botRecord({
      id: 'local-profile',
      name: 'Profile Bot',
      folder: 'profileBot',
      src: dataUrl('local-profile'),
      avatarRaw: 'upload:local-profile',
      agent: 'opencode',
      rawAgent: 'opencode',
      launchModel: 'opencode-go/deepseek-v4.1-flash',
      launchEffort: 'high'
    })
  ]
  // SSH vem primeiro: o antigo match por nome consumia o disco local e o bot local perdia avatar/pasta/launch.
  const metas: BotMeta[] = [
    { id: 'ssh-profile', name: 'Profile Bot', agent: 'opencode', hostKind: 'ssh' },
    { id: 'local-profile', name: 'Profile Bot', agent: 'opencode', hostKind: 'local' }
  ]
  const merged = mergeBotRecords(localDisk, metas, { botListOk: true, remoteRecords: [] })
  assert.equal(merged.length, 2)

  const local = merged.find((record) => record.id === 'local-profile')
  assert.equal(local?.folder, 'profileBot')
  assert.equal(local?.avatar.kind, 'data')
  assert.equal(local?.avatar.src, dataUrl('local-profile'))
  assert.equal(local?.avatarRaw, 'upload:local-profile')
  assert.equal(local?.launchModel, 'opencode-go/deepseek-v4.1-flash')
  assert.equal(local?.launchEffort, 'high')

  const ssh = merged.find((record) => record.id === 'ssh-profile')
  assert.ok(ssh, 'bot ssh sem match remoto deve cair em recordFromMeta')
  assert.equal(ssh?.folder, 'profile-bot')
  assert.equal(ssh?.avatar.kind, 'asset')
  assert.notEqual(ssh?.avatar.src, dataUrl('local-profile'))
  assert.equal(ssh?.launchModel, undefined)
  assert.equal(ssh?.launchEffort, undefined)

  const remoteRecords = [
    botRecord({
      id: 'ssh-profile',
      name: 'Profile Bot',
      folder: 'profile-bot',
      src: dataUrl('remote-profile')
    })
  ]
  const withRemote = mergeBotRecords(localDisk, metas, { botListOk: true, remoteRecords })
  assert.equal(
    withRemote.find((record) => record.id === 'local-profile')?.avatar.src,
    dataUrl('local-profile')
  )
  assert.equal(
    withRemote.find((record) => record.id === 'ssh-profile')?.avatar.src,
    dataUrl('remote-profile')
  )

  const sshByIdConflict = mergeBotRecords(
    localDisk,
    [{ id: 'local-profile', name: 'Profile Bot', agent: 'opencode', hostKind: 'ssh' }],
    { botListOk: true, remoteRecords: [] }
  )
  assert.equal(sshByIdConflict.length, 1)
  assert.equal(sshByIdConflict[0].folder, 'profile-bot')
  assert.notEqual(sshByIdConflict[0].avatar.src, dataUrl('local-profile'))
})

test('mergeBotRecords: bots locais ignoram homônimo antigo em remoteRecords e usam só diskRecords', () => {
  const leadBotId = '00000000-0000-4000-8000-000000000001'
  const frontendId = '00000000-0000-4000-8000-000000000011'
  const profileBotId = '00000000-0000-4000-8000-000000000012'
  const localDisk = [
    botRecord({
      id: leadBotId,
      name: 'Lead Bot',
      folder: 'studio-bot',
      src: dataUrl('local-team-lead'),
      avatarRaw: 'upload:local',
      avatarColor: '#6d28d9'
    })
  ]
  const remoteRecords = [
    botRecord({
      id: leadBotId,
      name: 'Lead Bot',
      folder: 'studio-bot',
      src: dataUrl('remote-antigo-team-lead')
    }),
    botRecord({
      id: frontendId,
      name: 'Frontend Bot',
      folder: 'frontend-bot',
      src: dataUrl('remote-antigo-frontend')
    }),
    botRecord({
      id: profileBotId,
      name: 'Profile Bot',
      folder: 'profileBot',
      src: dataUrl('remote-antigo-profile-bot')
    })
  ]
  const metas: BotMeta[] = [
    { id: leadBotId, name: 'Lead Bot', agent: 'antigravity', hostKind: 'local' },
    { id: frontendId, name: 'Frontend Bot', agent: 'opencode', hostKind: 'local' },
    { id: profileBotId, name: 'Profile Bot', agent: 'opencode' }
  ]

  const merged = mergeBotRecords(localDisk, metas, { botListOk: true, remoteRecords })
  assert.equal(merged.length, 3)

  const leadBot = merged.find((record) => record.id === leadBotId)
  assert.equal(leadBot?.folder, 'studio-bot')
  assert.equal(leadBot?.avatar.kind, 'data')
  assert.equal(leadBot?.avatar.src, dataUrl('local-team-lead'))
  assert.equal(leadBot?.avatarRaw, 'upload:local')

  const frontend = merged.find((record) => record.id === frontendId)
  assert.equal(frontend?.folder, 'frontend-bot')
  assert.notEqual(frontend?.avatar.src, dataUrl('remote-antigo-frontend'))
  assert.equal(frontend?.avatar.kind, 'asset')
  assert.match(frontend?.avatar.src ?? '', /^assets\/bot-mascots\/[A-Z0-9]+\.svg$/)

  const profileBot = merged.find((record) => record.id === profileBotId)
  assert.equal(profileBot?.folder, 'profile-bot')
  assert.notEqual(profileBot?.avatar.src, dataUrl('remote-antigo-profileBot'))
  assert.equal(profileBot?.avatar.kind, 'asset')
  assert.match(profileBot?.avatar.src ?? '', /^assets\/bot-mascots\/[A-Z0-9]+\.svg$/)
})


test('mergeBotRecords: fallback local preserva bots do disco e suprime homônimo remoto pausado', () => {
  const localDisk = [
    botRecord({
      id: 'local-bot-1',
      name: 'Local Bot One',
      folder: 'local-bot-one',
      src: dataUrl('local-bot-one')
    }),
    botRecord({
      id: 'local-bot-2',
      name: 'Local Bot Two',
      folder: 'local-bot-two',
      src: dataUrl('local-bot-two')
    }),
    botRecord({
      id: 'unreviewed-bot',
      name: 'Unreviewed agent work',
      folder: 'unreviewed-agent-work',
      src: dataUrl('ignorado')
    })
  ]
  const metas: BotMeta[] = [
    { id: 'remote-bot-1', name: 'Remote Bot One', agent: 'opencode', hostKind: 'ssh' },
    {
      id: 'remote-paused-1',
      name: '  local bot ONE ',
      agent: 'opencode',
      paused: true,
      hostKind: 'ssh'
    }
  ]

  const merged = mergeBotRecords(localDisk, metas, {
    botListOk: true,
    localBotListFallback: true
  })

  assert.deepEqual(
    merged.map((record) => record.name),
    ['Local Bot One', 'Local Bot Two', 'Remote Bot One']
  )
  const localOne = merged.find((record) => record.id === 'local-bot-1')
  assert.equal(localOne?.hostKind, 'local')
  assert.equal(localOne?.paused, undefined)
  assert.equal(localOne?.avatar.src, dataUrl('local-bot-one'))
  const localTwo = merged.find((record) => record.id === 'local-bot-2')
  assert.equal(localTwo?.hostKind, 'local')
  assert.equal(merged.some((record) => record.id === 'remote-paused-1'), false)
  assert.equal(
    merged.filter((record) => record.name.trim().toLowerCase() === 'local bot one').length,
    1,
    'apenas o bot local ativo permanece; homônimo remoto pausado é suprimido'
  )
  assert.equal(merged.some((record) => record.id === 'unreviewed-bot'), false)

  const withoutFallback = mergeBotRecords(localDisk, metas, { botListOk: true })
  assert.equal(
    withoutFallback.some((record) => record.id === 'local-bot-2'),
    false,
    'sem o fallback local, bot só do disco continua fora'
  )
})

test('loadBotRecords lê launch.model e launch.options.effort reais do bot.json local', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cockpit-bot-launch-'))
  try {
    const botDir = path.join(root, 'bot-modelo-real')
    await fs.mkdir(botDir, { recursive: true })
    await fs.writeFile(
      path.join(botDir, 'bot.json'),
      JSON.stringify({
        id: 'bot-modelo-real',
        name: 'Bot Modelo Real',
        agent: 'claude',
        launch: {
          model: 'claude-opus-4-6',
          options: { effort: 'high' }
        }
      }),
      'utf8'
    )
    const records = await loadBotRecords(root)
    assert.equal(records.length, 1)
    assert.equal(records[0].agent, 'claude')
    assert.equal(records[0].rawAgent, 'claude')
    assert.equal(records[0].launchModel, 'claude-opus-4-6')
    assert.equal(records[0].launchEffort, 'high')
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('loadBotRecords lê paused booleano do bot.json', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cockpit-bot-paused-'))
  try {
    const pausedDir = path.join(root, 'bot-pausado')
    const activeDir = path.join(root, 'bot-ativo')
    await fs.mkdir(pausedDir, { recursive: true })
    await fs.mkdir(activeDir, { recursive: true })
    await fs.writeFile(
      path.join(pausedDir, 'bot.json'),
      JSON.stringify({ id: 'bot-pausado', name: 'Bot Pausado', agent: 'opencode', paused: true }),
      'utf8'
    )
    await fs.writeFile(
      path.join(activeDir, 'bot.json'),
      JSON.stringify({ id: 'bot-ativo', name: 'Bot Ativo', agent: 'opencode' }),
      'utf8'
    )
    const records = await loadBotRecords(root)
    assert.equal(records.find((record) => record.id === 'bot-pausado')?.paused, true)
    assert.equal(records.find((record) => record.id === 'bot-ativo')?.paused, undefined)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('mergeBotRecords preserva launch.model/effort quando o motor coincide e descarta ao trocar de motor', () => {
  const disk = [
    botRecord({
      id: 'bot-x',
      name: 'Bot X',
      folder: 'bot-x',
      src: dataUrl('bot-x'),
      agent: 'opencode',
      rawAgent: 'opencode',
      launchModel: 'opencode-go/deepseek-v4.1-flash',
      launchEffort: 'high'
    })
  ]
  const sameEngine = mergeBotRecords(
    disk,
    [{ id: 'bot-x', name: 'Bot X', agent: 'opencode/opencode-go/deepseek-v4.1-flash' }],
    { botListOk: true }
  )
  assert.equal(sameEngine[0].agent, 'opencode/opencode-go/deepseek-v4.1-flash')
  assert.equal(sameEngine[0].rawAgent, 'opencode/opencode-go/deepseek-v4.1-flash')
  assert.equal(sameEngine[0].launchModel, 'opencode-go/deepseek-v4.1-flash')
  assert.equal(sameEngine[0].launchEffort, 'high')

  const switched = mergeBotRecords(
    disk,
    [{ id: 'bot-x', name: 'Bot X', agent: 'claude' }],
    { botListOk: true }
  )
  assert.equal(switched[0].agent, 'claude')
  assert.equal(switched[0].rawAgent, 'claude')
  assert.equal(switched[0].launchModel, undefined)
  assert.equal(switched[0].launchEffort, undefined)

  const claudeDisk = [
    botRecord({
      id: 'bot-y',
      name: 'Bot Y',
      folder: 'bot-y',
      src: dataUrl('bot-y'),
      agent: 'claude',
      rawAgent: 'claude',
      launchModel: 'claude-opus-4-6',
      launchEffort: 'high'
    })
  ]
  const claudeSame = mergeBotRecords(
    claudeDisk,
    [{ id: 'bot-y', name: 'Bot Y', agent: 'claude' }],
    { botListOk: true }
  )
  assert.equal(claudeSame[0].launchModel, 'claude-opus-4-6')
  assert.equal(claudeSame[0].launchEffort, 'high')
})

test('motores other preservam o nome real em rawAgent e modelSourceForLaunch combina motor + launch.model', () => {
  for (const agent of ['claude', 'codex', 'copilot', 'cursor']) {
    const merged = mergeBotRecords(
      [],
      [{ id: `bot-${agent}`, name: `Bot ${agent}`, agent }],
      { botListOk: true }
    )
    assert.equal(merged[0].agent, agent)
    assert.equal(merged[0].rawAgent, agent)
    assert.equal(agentEngine(merged[0].agent), 'other')
  }
  assert.equal(canonicalAgentKey('claude'), 'claude')
  assert.equal(canonicalAgentKey('codex'), 'codex')
  assert.equal(canonicalAgentKey('opencode/opencode-go/deepseek-v4.1-flash'), 'opencode')
  assert.equal(canonicalAgentKey('antigravity/gemini-4-hydrogen'), 'antigravity')
  assert.equal(
    modelSourceForLaunch('opencode', 'opencode-go/deepseek-v4.1-flash'),
    'opencode/opencode-go/deepseek-v4.1-flash'
  )
  assert.equal(
    modelSourceForLaunch('opencode', 'opencode/opencode-go/deepseek-v4.1-flash'),
    'opencode/opencode-go/deepseek-v4.1-flash'
  )
  assert.equal(modelSourceForLaunch('claude', 'claude-opus-4-6'), 'claude/claude-opus-4-6')
  assert.equal(modelSourceForLaunch('codex', 'gpt-5.4'), 'codex/gpt-5.4')
})

test('fallback determinístico: mascote SVG e cor de destaque por hash estável de id/nome', () => {
  const key = 'bot-123'
  const mascot = deterministicMascotFor(key)
  assert.equal(mascot, deterministicMascotFor(key))
  assert.equal(MASCOT_CODES.includes(mascot), true)
  const accent = deterministicAccentFor(key)
  assert.equal(accent, deterministicAccentFor(key))
  assert.match(accent, /^#[0-9a-f]{6}$/i)
  assert.notEqual(accent, '#475569')
  assert.deepEqual(resolveAvatarSource({}, null, 'qualquer-pasta'), { kind: 'fallback', src: null })

  const meta: BotMeta[] = [{ id: key, name: 'Bot Novo', agent: 'opencode' }]
  const first = mergeBotRecords([], meta)
  const second = mergeBotRecords([], meta)
  assert.equal(first[0]?.avatar.kind, 'asset')
  assert.equal(first[0]?.avatar.src, `assets/bot-mascots/${mascot}.svg`)
  assert.equal(first[0]?.avatarColor, accent)
  assert.deepEqual(first[0]?.avatar, second[0]?.avatar)
  assert.equal(first[0]?.avatarColor, second[0]?.avatarColor)
  assert.equal(Boolean(accent), true)
})
