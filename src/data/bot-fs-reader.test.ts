// Testes dos ícones reais de agente e do papel vindo do CLI (motor/prefixo normalizado).
import { assert, test } from 'orca/testing'
import {
  agentEngine,
  agentIconFor,
  fullRoleLabelFor,
  modelLabelFor,
  modelStatusFor,
  roleLabelFor
} from './bot-fs-reader'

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
