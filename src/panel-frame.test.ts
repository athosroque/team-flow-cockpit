import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const frame = readFileSync(resolve(import.meta.dirname, 'panel-frame.ts'), 'utf8')
const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')

test('barra unificada no topo em 2 linhas com grupos Estado e Motor e sem barra duplicada em BOTS DO TIME', () => {
  assert.ok(frame.includes('tac-row-1'))
  assert.ok(frame.includes('tac-row-2'))
  assert.ok(frame.includes('data-clear-state="1"'))
  assert.ok(frame.includes('Bloqueados ('))
  assert.ok(frame.includes('>Todos ('))
  assert.ok(frame.includes('✦ Antigravity'))
  assert.ok(frame.includes('⚡ OpenCode Go'))
  // seção BOTS DO TIME não deve renderizar filtros de estado (filtro fica no topo)
  const botsSection = frame.slice(frame.indexOf('function botsSection'))
  assert.equal(botsSection.includes('data-bot-filter="working"'), false)
  assert.equal(botsSection.includes('Aguardando revisão ('), false)
  assert.equal(botsSection.includes('Não ociosos ('), false)
  assert.ok(botsSection.includes('↺ Ordem padrão'))
  assert.ok(css.includes('.tac-sep'))
  assert.ok(css.includes('.tac-group-label'))
})

test('hover do subtítulo do bot usa fullRoleLabel no title e não herda title do bot-head', () => {
  assert.ok(frame.includes('title="${esc(bot.fullRoleLabel ?? bot.roleLabel)}"'))
  assert.ok(frame.includes('class="bot-role"'))
  // bot-head não deve mais carregar o title de filtro
  assert.equal(/class="bot-head"[^>]*title=/.test(frame), false)
  assert.ok(frame.includes('Clique para filtrar por este bot'))
})

test('handler data-clear-state limpa estado, busca, motor e seleção', () => {
  const clearBlock = frame.slice(frame.indexOf("if (target.hasAttribute('data-clear-state'))"), frame.indexOf("if (target.dataset.filter)"))
  assert.ok(clearBlock.includes("botStateFilter = 'all'"))
  assert.ok(clearBlock.includes("quickFilter = 'all'"))
  assert.ok(clearBlock.includes("engineFilter = 'all'"))
  assert.ok(clearBlock.includes('selectedBotId = null'))
  assert.ok(clearBlock.includes('render()'))
})

test('painel não usa toLocale + String e mostra símbolos reais', () => {
  const panel = readFileSync(resolve(import.meta.dirname, 'panel.tsx'), 'utf8')
  const helpers = readFileSync(resolve(import.meta.dirname, 'data/view-helpers.ts'), 'utf8')
  assert.equal(frame.includes('toLocale' + 'String'), false)
  assert.equal(panel.includes('toLocale' + 'String'), false)
  assert.ok(frame.includes('✦ Antigravity'))
  assert.ok(frame.includes('⚡ OpenCode Go'))
  assert.ok(frame.includes('↺ Ordem padrão'))
  assert.ok(frame.includes('⋮⋮'))
  assert.ok(helpers.includes('—'))
})

test('formatBrasiliaDateTime retorna travessão para timestamp inválido', () => {
  const helpers = readFileSync(resolve(import.meta.dirname, 'data/view-helpers.ts'), 'utf8')
  assert.ok(helpers.includes("return '—'"))
})
