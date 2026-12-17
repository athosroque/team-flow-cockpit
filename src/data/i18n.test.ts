import { assert, test } from 'orca/testing'
import {
  getPanelStrings,
  resolvePanelLocale,
  translatePanelDomToEnglish,
  translateUiTextToEnglish
} from './i18n'

test('resolvePanelLocale respeita en, pt-BR, auto e fallback legacy', () => {
  assert.equal(resolvePanelLocale('en', 'pt-BR'), 'en')
  assert.equal(resolvePanelLocale('pt-BR', 'en-US'), 'pt-BR')
  assert.equal(resolvePanelLocale('auto', 'pt-BR'), 'pt-BR')
  assert.equal(resolvePanelLocale('auto', 'en-US'), 'en')
  assert.equal(resolvePanelLocale('auto', 'de-DE'), 'en')
  assert.equal(resolvePanelLocale(undefined, 'en-US'), 'pt-BR')
})

test('getPanelStrings e translateUiTextToEnglish traduzem superfícies principais e onboarding', () => {
  const en = getPanelStrings('en')
  const pt = getPanelStrings('pt-BR')
  assert.equal(en.emptyStep1Copy, 'Copy orca bot create command')
  assert.equal(en.emptyStep2Reload, 'Reload now')
  assert.equal(pt.emptyStep1Copy, 'Copiar comando orca bot create')
  assert.equal(pt.emptyStep2Reload, 'Recarregar agora')

  assert.equal(translateUiTextToEnglish('2 Você'), '2 You')
  assert.equal(translateUiTextToEnglish('3 Ativo'), '3 Active')
  assert.equal(translateUiTextToEnglish('1 Espera'), '1 Waiting')
  assert.equal(translateUiTextToEnglish('⚙ Filtros (2) ▾'), '⚙ Filters (2) ▾')
  assert.equal(translateUiTextToEnglish('Todos (4)'), 'All (4)')
  assert.equal(translateUiTextToEnglish('Bloq. (1)'), 'Blocked (1)')
  assert.equal(translateUiTextToEnglish('Itens ativos na esteira'), 'Active pipeline items')
  assert.equal(translateUiTextToEnglish('4 aberto(s)'), '4 open')
  assert.equal(
    translateUiTextToEnglish('4 de 4 visíveis · 5 itens abertos'),
    '4 of 4 visible · 5 open items'
  )
  assert.equal(translateUiTextToEnglish('● Pendências que dependem de você'), '● Waiting on you')
  assert.equal(
    translateUiTextToEnglish('● Pendências que dependem de Operator'),
    '● Waiting on Operator'
  )
  assert.equal(translateUiTextToEnglish('⚡ Por atividade'), '⚡ By activity')
  assert.equal(translateUiTextToEnglish('↺ Resetar'), '↺ Reset')
  assert.equal(translateUiTextToEnglish('Abrir ↗'), 'Open ↗')
  assert.equal(translateUiTextToEnglish('Abrir Worktree ↗'), 'Open Worktree ↗')
})

test('translatePanelDomToEnglish atualiza nós de texto e atributo title de refresh', () => {
  const textNode = { nodeType: 3, nodeValue: 'Itens ativos na esteira' }
  const attrs = new Map<string, string>([['title', 'Atualizar agora']])
  const fakeContainer = {
    querySelectorAll: () => [
      {
        childNodes: [textNode],
        getAttribute: (key: string) => attrs.get(key) ?? null,
        setAttribute: (key: string, value: string) => {
          attrs.set(key, value)
        }
      }
    ]
  }
  translatePanelDomToEnglish(fakeContainer)
  assert.equal(textNode.nodeValue, 'Active pipeline items')
  assert.equal(attrs.get('title'), 'Refresh now')
  assert.equal(attrs.get('aria-label'), 'Refresh now')
})
