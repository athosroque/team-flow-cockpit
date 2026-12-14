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
  assert.ok(frame.includes('? Antigravity'))
  assert.ok(frame.includes('? OpenCode Go'))
  // se??o BOTS DO TIME n?o deve renderizar filtros de estado (filtro fica no topo)
  const botsSection = frame.slice(frame.indexOf('function botsSection'))
  assert.equal(botsSection.includes('data-bot-filter="working"'), false)
  assert.equal(botsSection.includes('Aguardando revis?o ('), false)
  assert.equal(botsSection.includes('N?o ociosos ('), false)
  assert.ok(botsSection.includes('? Ordem padr?o'))
  assert.ok(css.includes('.tac-sep'))
  assert.ok(css.includes('.tac-group-label'))
})

test('hover do subt?tulo do bot usa fullRoleLabel no title e n?o herda title do bot-head', () => {
  assert.ok(frame.includes('title="${esc(bot.fullRoleLabel ?? bot.roleLabel)}"'))
  assert.ok(frame.includes('class="bot-role"'))
  // bot-head n?o deve mais carregar o title de filtro
  assert.equal(/class="bot-head"[^>]*title=/.test(frame), false)
  assert.ok(frame.includes('Clique para filtrar por este bot'))
})
