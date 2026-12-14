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

test('botsInScope em Espera inclui bot dono de item waiting mesmo com outro estado', () => {
  const scopeStart = frame.indexOf('function botsInScope')
  const scopeEnd = frame.indexOf('function botFilterLabel')
  const scopeBlock = frame.slice(scopeStart, scopeEnd)
  assert.ok(scopeBlock.includes("quickFilter === 'waiting'"))
  assert.ok(scopeBlock.includes("bot.liveState !== 'waiting'"))
  assert.ok(scopeBlock.includes("openItemsOf(bot).some((item) => item.status === 'waiting')"))
})

test('topBar calcula contadores e Bloqueados a partir de botsInScope(applyBotOrder(...))', () => {
  const topBarStart = frame.indexOf('function topBar')
  const topBarEnd = frame.indexOf('function botFilterBanner')
  const topBarBlock = frame.slice(topBarStart, topBarEnd)
  assert.ok(topBarBlock.includes('const scopedBots = botsInScope(applyBotOrder(snap.bots, customBotOrder))'))
  assert.ok(topBarBlock.includes('const total = scopedBots.length'))
  assert.ok(topBarBlock.includes('countBotStateFilters(scopedBots, snap.items)'))
  assert.ok(topBarBlock.includes('const blockedCount = scopedBots.filter('))
})

test('sub-card do worker mostra Item clicável com data-open-item e linha Tarefa', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botSummaryText')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('data-open-item="${worker.itemNumber}"'))
  assert.ok(threadBlock.includes('#${worker.itemNumber}'))
  assert.ok(threadBlock.includes('worker.itemTitle'))
  assert.ok(threadBlock.includes("worker.title && !isSession"))
  assert.ok(threadBlock.includes('<span class="k">Tarefa</span>'))
  assert.ok(threadBlock.indexOf('<span class="k">Tarefa</span>') < threadBlock.indexOf('<span class="k">Modelo</span>'))
  const clickStart = frame.indexOf("root.addEventListener('click'")
  const clickBlock = frame.slice(clickStart)
  assert.ok(clickBlock.includes('[data-open-item]'))
  assert.ok(clickBlock.includes('target.dataset.openItem'))
})

test('botão Item no sub-card do worker expõe title completo com número e título para hover quando truncado', () => {
  const threadStart = frame.indexOf('function workerThread')
  const threadEnd = frame.indexOf('function botSummaryText')
  const threadBlock = frame.slice(threadStart, threadEnd)
  assert.ok(threadBlock.includes('data-open-item="${worker.itemNumber}"'))
  assert.ok(threadBlock.includes('title="${esc(`#${worker.itemNumber}${worker.itemTitle ? ` · ${worker.itemTitle}` : \'\'}`)}"'))
})

test('CSS do sub-card de worker contém contenção e truncamento para evitar estouro horizontal', () => {
  assert.match(css, /\.thread\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s)
  assert.match(css, /\.thread-body\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;/s)
  assert.match(css, /\.thread-line\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s)
  assert.match(css, /\.worker-actions[^{]*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s)
  assert.match(
    css,
    /\.thread-body\s+\.mini-btn\s*\{[^}]*max-width:\s*100%;[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;[^}]*flex:\s*0 1 auto;/
  )
  assert.match(css, /\.thread-line\s*>\s*:not\(\.k\)\s*\{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;[^}]*word-break:\s*break-word;/s)
})
