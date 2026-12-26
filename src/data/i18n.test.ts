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
  assert.equal(translateUiTextToEnglish('? 2 Você'), '? 2 You')
  assert.equal(translateUiTextToEnglish(' 1 Você'), ' 1 You')
  assert.equal(translateUiTextToEnglish('Precisa de você'), 'Needs you')
  assert.equal(translateUiTextToEnglish('? Precisa de você'), '? Needs you')
  assert.equal(
    translateUiTextToEnglish('Itens que dependem de Operator · clique para filtrar/focar Needs you'),
    'Items waiting on Operator · click to filter/focus Needs you'
  )
  assert.equal(
    translateUiTextToEnglish('Precisa de você: 1 item · clique para abrir o item em Needs you'),
    'Needs you: 1 item · click to open the item'
  )
  assert.equal(
    translateUiTextToEnglish('Precisa de você: 3 itens · clique para abrir o item em Needs you'),
    'Needs you: 3 items · click to open the item'
  )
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

test('Fase 2: i18n cobre rótulos e toasts de exportação, diagnóstico, cache e terminal', () => {
  const en = getPanelStrings('en')
  const pt = getPanelStrings('pt-BR')
  assert.equal(pt.exportMd, 'Exportar MD')
  assert.equal(en.exportMd, 'Export MD')
  assert.equal(pt.terminalLabel, 'Terminal')
  assert.equal(en.terminalLabel, 'Terminal')
  assert.ok(pt.terminalPeekTitle.length > 0)
  assert.ok(en.terminalPeekTitle.length > 0)
  assert.ok(pt.diagBarLabel.length > 0)
  assert.ok(en.diagBarLabel.length > 0)
  assert.ok(pt.diagExported.includes('exportado'))
  assert.equal(en.diagExported, 'Diagnostics exported.')
  assert.ok(pt.exportCancelled.length > 0)
  assert.equal(en.exportCancelled, 'Export canceled.')
  assert.ok(pt.exportUnavailable.length > 0)
  assert.ok(en.exportUnavailable.length > 0)
  assert.equal(pt.exportFailed, 'Não foi possível exportar o arquivo.')
  assert.ok(en.exportFailed.length > 0)
  assert.ok(pt.bridgeCacheReset.includes('Cache'))
  assert.ok(en.bridgeCacheReset.includes('cache'))
  assert.ok(pt.bridgeCacheResetFailed('timeout').includes('timeout'))
  assert.ok(en.bridgeCacheResetFailed('timeout').includes('timeout'))
  assert.ok(pt.terminalFocusFailed('negado').includes('negado'))
  assert.ok(en.terminalFocusFailed('denied').includes('denied'))
  assert.equal(translateUiTextToEnglish('Exportar MD'), 'Export MD')
  assert.equal(translateUiTextToEnglish('Diagnóstico'), 'Diagnostics')
  assert.equal(
    translateUiTextToEnglish('Exportar dossiê do item em Markdown'),
    'Export item dossier as Markdown'
  )
})

test('i18n Item 177: status Concluído do worker traduz para Done em en', () => {
  assert.equal(translateUiTextToEnglish('Concluído'), 'Done')
  assert.equal(translateUiTextToEnglish('● Concluído'), '● Done')
  assert.equal(getPanelStrings('pt-BR').statusDone, 'Concluído')
  assert.equal(getPanelStrings('en').statusDone, 'Done')
})

test('i18n: rótulos de Pedido e Retorno de worker_done em pt-BR e en', () => {
  const en = getPanelStrings('en')
  const pt = getPanelStrings('pt-BR')
  assert.equal(pt.mailRequestLabel, 'Pedido')
  assert.equal(en.mailRequestLabel, 'Request')
  assert.equal(pt.mailWorkerReturnLabel, 'Retorno')
  assert.equal(en.mailWorkerReturnLabel, 'Reply')
  assert.equal(pt.mailWorkerReturnTitle, 'Retorno de worker')
  assert.equal(en.mailWorkerReturnTitle, 'Worker report')
  assert.equal(translateUiTextToEnglish('Pedido'), 'Request')
  assert.equal(translateUiTextToEnglish('Retorno'), 'Reply')
})

test('Fase 3: chaves i18n de histórico, PR/CI e alertas opt-in têm paridade pt-BR/en', () => {
  const pt = getPanelStrings('pt-BR') as unknown as Record<string, unknown>
  const en = getPanelStrings('en') as unknown as Record<string, unknown>
  assert.deepEqual(Object.keys(pt).sort(), Object.keys(en).sort())
  for (const key of Object.keys(pt)) {
    const value = pt[key]
    const translated = en[key]
    assert.equal(typeof value, typeof translated, `tipo divergente em ${key}`)
    if (typeof value === 'string') {
      assert.ok(value.trim().length > 0, `pt-BR vazio em ${key}`)
      assert.ok((translated as string).trim().length > 0, `en vazio em ${key}`)
    } else if (typeof value === 'function') {
      assert.equal(typeof translated, 'function', `função ausente em en para ${key}`)
    }
  }

  const ptStrings = getPanelStrings('pt-BR')
  const enStrings = getPanelStrings('en')
  assert.equal(ptStrings.tabActive, 'Ativos')
  assert.equal(enStrings.tabActive, 'Active')
  assert.equal(ptStrings.tabCompleted, 'Finalizados')
  assert.equal(enStrings.tabCompleted, 'Completed')
  assert.equal(ptStrings.refreshButton, 'Atualizar')
  assert.equal(enStrings.refreshButton, 'Refresh')
  assert.equal(ptStrings.closeNoteLabel, 'Nota de fechamento')
  assert.equal(enStrings.closeNoteLabel, 'Close note')
  assert.equal(ptStrings.statusDone, 'Concluído')
  assert.equal(enStrings.statusDone, 'Done')
  assert.equal(ptStrings.statusCancelled, 'Cancelado')
  assert.equal(enStrings.statusCancelled, 'Cancelled')
  assert.equal(ptStrings.historyWindow12h, '12h')
  assert.equal(enStrings.historyWindow12h, '12h')
  assert.equal(ptStrings.historyWindow24h, '24h')
  assert.equal(enStrings.historyWindow24h, '24h')
  assert.equal(ptStrings.historyWindow7d, '7d')
  assert.equal(enStrings.historyWindow7d, '7d')
  assert.equal('historyWindow30d' in ptStrings, false)
  assert.equal('historyWindowAll' in ptStrings, false)
  assert.equal(ptStrings.drawerStageOpen, '1·Aberto')
  assert.equal(enStrings.drawerStageOpen, '1·Open')
  assert.equal(ptStrings.drawerStageExecution, '2·Execução')
  assert.equal(enStrings.drawerStageExecution, '2·Execution')
  assert.equal(ptStrings.drawerStageReview, '3·Revisão')
  assert.equal(enStrings.drawerStageReview, '3·Review')
  assert.equal(ptStrings.drawerStageDone, '4·Concluído')
  assert.equal(enStrings.drawerStageDone, '4·Done')
  assert.equal(ptStrings.prCiApproved, 'CI aprovado')
  assert.equal(enStrings.prCiApproved, 'CI passed')
  assert.equal(translateUiTextToEnglish('1·Aberto'), '1·Open')
  assert.equal(translateUiTextToEnglish('4·Concluído'), '4·Done')
  assert.equal(translateUiTextToEnglish('CI aprovado'), 'CI passed')
  assert.equal(translateUiTextToEnglish('checks: pendentes'), 'checks: pending')
  assert.equal(ptStrings.historyOutcomeDone, 'Concluídos')
  assert.equal(enStrings.historyOutcomeDone, 'Done')
  assert.equal(ptStrings.historyOutcomeCancelled, 'Cancelados')
  assert.equal(enStrings.historyOutcomeCancelled, 'Cancelled')
  assert.equal(ptStrings.prCiGroup, 'PR / CI')
  assert.equal(enStrings.prCiGroup, 'PR / CI')
  assert.equal(ptStrings.prCiFailing, 'CI falhando')
  assert.equal(enStrings.prCiFailing, 'CI failing')
  assert.equal(ptStrings.prCiReady, 'Pronto p/ merge')
  assert.equal(enStrings.prCiReady, 'Ready to merge')
  assert.equal(ptStrings.prCiPending, 'CI rodando')
  assert.equal(enStrings.prCiPending, 'CI running')
  assert.equal(ptStrings.prCiNone, 'Sem PR')
  assert.equal(enStrings.prCiNone, 'No PR')
  assert.equal(ptStrings.openChecks, 'Abrir Checks ↗')
  assert.equal(enStrings.openChecks, 'Open Checks ↗')
  assert.equal(ptStrings.alertsSnooze30m, 'Silenciar 30m')
  assert.equal(enStrings.alertsSnooze30m, 'Snooze 30m')
  assert.equal(ptStrings.alertsResume, 'Reativar alertas')
  assert.equal(enStrings.alertsResume, 'Resume alerts')
  assert.ok(ptStrings.historyLoading.trim().length > 0)
  assert.ok(enStrings.historyLoading.trim().length > 0)
  assert.ok(ptStrings.historyEmpty.trim().length > 0)
  assert.ok(enStrings.historyEmpty.trim().length > 0)
  assert.ok(ptStrings.historyTruncated.trim().length > 0)
  assert.ok(enStrings.historyTruncated.trim().length > 0)
  assert.ok(ptStrings.historyError('timeout').includes('timeout'))
  assert.ok(enStrings.historyError('timeout').includes('timeout'))
  assert.ok(ptStrings.notifyWorkerFailureTitle.trim().length > 0)
  assert.ok(enStrings.notifyWorkerFailureTitle.trim().length > 0)
  assert.ok(ptStrings.notifyWorkerFailureBody('worker-1').includes('worker-1'))
  assert.ok(enStrings.notifyWorkerFailureBody('worker-1').includes('worker-1'))
  assert.ok(ptStrings.notifyStaleWorkerTitle.trim().length > 0)
  assert.ok(enStrings.notifyStaleWorkerTitle.trim().length > 0)
  assert.ok(ptStrings.notifyStaleWorkerBody('worker-1').includes('worker-1'))
  assert.ok(enStrings.notifyStaleWorkerBody('worker-1').includes('worker-1'))
  assert.ok(ptStrings.alertsSnoozed.trim().length > 0)
  assert.ok(enStrings.alertsSnoozed.trim().length > 0)

  assert.equal(translateUiTextToEnglish('Finalizados'), 'Completed')
  assert.equal(translateUiTextToEnglish('Abrir Checks ↗'), 'Open Checks ↗')
  assert.equal(translateUiTextToEnglish('Silenciar 30m'), 'Snooze 30m')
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

test('i18n da aba Atividade cobre badges, filtros com contagem e seção em pt-BR/en', () => {
  assert.equal(translateUiTextToEnglish('Concluído'), 'Done')
  assert.equal(translateUiTextToEnglish('Cancelado'), 'Cancelled')
  assert.equal(translateUiTextToEnglish('Erro'), 'Error')
  assert.equal(translateUiTextToEnglish('Handoff'), 'Handoff')
  assert.equal(translateUiTextToEnglish('Pergunta'), 'Question')
  assert.equal(translateUiTextToEnglish('Resposta'), 'Reply')
  assert.equal(translateUiTextToEnglish('Todos (6)'), 'All (6)')
  assert.equal(translateUiTextToEnglish('Itens (2)'), 'Items (2)')
  assert.equal(translateUiTextToEnglish('Handoffs (2)'), 'Handoffs (2)')
  assert.equal(translateUiTextToEnglish('Workers (2)'), 'Workers (2)')
  assert.equal(translateUiTextToEnglish('Atividade recente (BRT)'), 'Recent activity (BRT)')
  assert.equal(
    translateUiTextToEnglish('Nenhum evento recente neste filtro.'),
    'No recent events in this filter.'
  )

  const labelNode = { nodeType: 3, nodeValue: 'Itens' }
  const attrs = new Map<string, string>([['aria-label', 'Itens (2)']])
  translatePanelDomToEnglish({
    querySelectorAll: () => [
      {
        childNodes: [labelNode],
        getAttribute: (key: string) => attrs.get(key) ?? null,
        setAttribute: (key: string, value: string) => {
          attrs.set(key, value)
        }
      }
    ]
  })
  assert.equal(labelNode.nodeValue, 'Items')
  assert.equal(attrs.get('aria-label'), 'Items (2)')
})

test('Estágio 3: i18n da esteira elástica, topo slim e gráfico cobre pt-BR/en', () => {
  const pt = getPanelStrings('pt-BR')
  const en = getPanelStrings('en')
  assert.equal(pt.emptyBeltActive(4), '4 aberto(s) em Ativos · Sem itens no filtro atual.')
  assert.equal(en.emptyBeltActive(4), '4 open in Active · No items match the current filter.')
  assert.equal(pt.emptyBeltBacklog(2), '2 no backlog · Sem itens no filtro atual.')
  assert.equal(en.emptyBeltBacklog(2), '2 in backlog · No items match the current filter.')
  assert.equal(pt.openBacklogShortcut(4), 'Abrir Backlog (4) →')
  assert.equal(en.openBacklogShortcut(4), 'Open Backlog (4) →')
  assert.equal(pt.expandColumns, 'Expandir colunas')
  assert.equal(en.expandColumns, 'Expand columns')
  assert.equal(pt.collapseEmptyBelt, 'Recolher faixa vazia')
  assert.equal(en.collapseEmptyBelt, 'Collapse empty strip')
  assert.equal(pt.hideChart, 'Ocultar gráfico')
  assert.equal(en.hideChart, 'Hide chart')

  assert.equal(translateUiTextToEnglish('4 aberto(s) em Ativos · Sem itens no filtro atual.'), '4 open in Active · No items match the current filter.')
  assert.equal(translateUiTextToEnglish('2 no backlog · Sem itens no filtro atual.'), '2 in backlog · No items match the current filter.')
  assert.equal(translateUiTextToEnglish('Abrir Backlog (4) →'), 'Open Backlog (4) →')
  assert.equal(translateUiTextToEnglish('Expandir colunas'), 'Expand columns')
  assert.equal(translateUiTextToEnglish('Recolher faixa vazia'), 'Collapse empty strip')
  assert.equal(translateUiTextToEnglish('▾ Ocultar gráfico'), '▾ Hide chart')
  assert.equal(translateUiTextToEnglish('⚡ Atividade'), '⚡ Activity')
  assert.equal(translateUiTextToEnglish('Modo Foco'), 'Focus Mode')
  assert.equal(translateUiTextToEnglish('1 oculto'), '1 hidden')
  assert.equal(translateUiTextToEnglish('2 ocultos'), '2 hidden')
})

test('Item 148 Opção C / Item 155: i18n cobre chat secundário, tempo relativo e tooltip EN sem Home limpa nem pós-/clear', () => {
  assert.equal(translateUiTextToEnglish('Home limpa'), 'Home limpa')
  assert.equal(translateUiTextToEnglish('Clean Home'), 'Clean Home')
  assert.equal(translateUiTextToEnglish('○ Agora'), '○ Just now')
  assert.equal(translateUiTextToEnglish('○ Há 5m'), '○ 5m ago')
  assert.equal(translateUiTextToEnglish('○ Há 2h'), '○ 2h ago')
  assert.equal(translateUiTextToEnglish('○ Há 1d'), '○ 1d ago')
  assert.equal(translateUiTextToEnglish('○ Sem atividade'), '○ No activity')
  assert.equal(translateUiTextToEnglish('42% · 12r'), '42% · 12r')
  assert.equal(translateUiTextToEnglish('ctx 32,0k · 2r'), 'ctx 32,0k · 2r')
  assert.equal(
    translateUiTextToEnglish('pós-/clear em 23/12/2026 18:00 BRT'),
    'pós-/clear em 23/12/2026 18:00 BRT'
  )
  const tooltip =
    'Abrir chat de Bot Paralelo: Investigar PR 67413 · 42% · 12r · última atividade 23/12/2026 18:00 BRT · modelo OpenCode Go · sessão chat-42'
  const enTooltip =
    'Open chat of Bot Paralelo: Investigar PR 67413 · 42% · 12r · last activity 23/12/2026 18:00 BRT · model OpenCode Go · session chat-42'
  assert.equal(translateUiTextToEnglish(tooltip), enTooltip)

  const makeNode = (value: string) => ({ nodeType: 3, nodeValue: value })
  const titleText = makeNode('💬 Investigar PR 67413')
  const metaText = makeNode('42% · 12r')
  const stateText = makeNode('○ Há 5m')
  const rowAttrs = new Map<string, string>([
    ['title', tooltip],
    ['aria-label', tooltip]
  ])
  const cleanAttrs = new Map<string, string>([
    ['title', '0% do teto efetivo 200k · 0 rodadas']
  ])
  const elements = [
    {
      childNodes: [],
      getAttribute: (key: string) => cleanAttrs.get(key) ?? null,
      setAttribute: (key: string, value: string) => {
        cleanAttrs.set(key, value)
      }
    },
    {
      childNodes: [titleText, metaText, stateText],
      getAttribute: (key: string) => rowAttrs.get(key) ?? null,
      setAttribute: (key: string, value: string) => {
        rowAttrs.set(key, value)
      }
    }
  ]
  let selector = ''
  translatePanelDomToEnglish({
    querySelectorAll: (value: string) => {
      selector = value
      return elements
    }
  })
  assert.equal(
    cleanAttrs.get('title'),
    '0% of effective cap 200k · 0 rounds'
  )
  assert.equal(titleText.nodeValue, '💬 Investigar PR 67413')
  assert.equal(metaText.nodeValue, '42% · 12r')
  assert.equal(stateText.nodeValue, '○ 5m ago')
  assert.equal(rowAttrs.get('title'), enTooltip)
  assert.equal(rowAttrs.get('aria-label'), enTooltip)
  assert.equal(selector.includes('.bot-clean-home'), false)
  assert.ok(selector.includes('.bot-chart-scope'))
})

test('Item 154: i18n EN traduz as 5 strings secundarias sem vazar pt-BR e preserva pt-BR', () => {
  const translations: ReadonlyArray<readonly [string, string]> = [
    ['cache (reaproveitado)', 'cache (reused)'],
    ['ativo agora', 'active now'],
    ['1 worker ativo', '1 active worker'],
    ['1 chat paralelo', '1 parallel chat'],
    ['Mover p/ Backlog', 'Move to Backlog']
  ]
  const ptTerms = ['cache (reaproveitado)', 'ativo agora', 'worker ativo', 'chat paralelo', 'Mover p/ Backlog']
  for (const [source, expected] of translations) {
    const translated = translateUiTextToEnglish(source)
    assert.equal(translated, expected)
    for (const term of ptTerms) assert.equal(translated.includes(term), false, `vazou "${term}" em "${translated}"`)
  }
  assert.equal(translateUiTextToEnglish('2 workers ativos · 2 chats paralelos'), '2 active workers · 2 parallel chats')
  assert.equal(
    translateUiTextToEnglish('Subcards paralelos do bot: 1 worker ativo · 1 chat paralelo'),
    'Parallel bot subcards: 1 active worker · 1 parallel chat'
  )
  assert.equal(translateUiTextToEnglish('Home · cache (reaproveitado)'), 'Home · cache (reused)')
  assert.equal(translateUiTextToEnglish('Move to Backlog'), 'Move to Backlog')
  const pt = getPanelStrings('pt-BR')
  assert.equal(pt.tabActive, 'Ativos')
  assert.equal(pt.tabCompleted, 'Finalizados')
  assert.equal(pt.historyOutcomeDone, 'Concluídos')

  const nodes = translations.map(([source]) => ({ nodeType: 3, nodeValue: source }))
  const extraNode = { nodeType: 3, nodeValue: '' }
  const titleAttrs = new Map<string, string>([
    ['title', 'Subcards paralelos do bot: 1 worker ativo · 1 chat paralelo']
  ])
  let selector = ''
  translatePanelDomToEnglish({
    querySelectorAll: (value: string) => {
      selector = value
      return [
        ...nodes.map((node) => ({
          childNodes: [node],
          getAttribute: () => null,
          setAttribute: () => undefined
        })),
        {
          childNodes: [extraNode],
          getAttribute: (key: string) => titleAttrs.get(key) ?? null,
          setAttribute: (key: string, value: string) => {
            titleAttrs.set(key, value)
          }
        }
      ]
    }
  })
  for (const selectorClass of ['.bot-recency', '.bot-scope-count', '.bot-legend-item', '.pipe-backlog-btn']) {
    assert.ok(selector.includes(selectorClass), `selector sem ${selectorClass}`)
  }
  for (const node of nodes) {
    for (const term of ptTerms) assert.equal(node.nodeValue.includes(term), false, `DOM vazou "${term}"`)
  }
  assert.equal(titleAttrs.get('title'), 'Parallel bot subcards: 1 active worker · 1 parallel chat')
})

test('Item 157: i18n do filtro de host/ambiente em pt-BR/en preserva nome dinâmico e traduz DOM', () => {
  const pt = getPanelStrings('pt-BR')
  const en = getPanelStrings('en')
  assert.equal(pt.hostFilterGroupLabel, 'Filtrar bots por host ou ambiente')
  assert.equal(en.hostFilterGroupLabel, 'Filter bots by host or environment')
  assert.equal(pt.hostFilterAllTitle, 'Mostrar todos os ambientes')
  assert.equal(en.hostFilterAllTitle, 'Show all environments')
  assert.equal(pt.hostFilterLocalTitle, 'Mostrar apenas bots do host local')
  assert.equal(en.hostFilterLocalTitle, 'Show local host bots only')
  assert.equal(pt.hostFilterSshTitle, 'Mostrar apenas bots remotos via SSH')
  assert.equal(en.hostFilterSshTitle, 'Show remote SSH bots only')
  assert.equal(pt.hostFilterEnvTitle('remote-studio'), 'Filtrar por ambiente remote-studio')
  assert.equal(en.hostFilterEnvTitle('remote-studio'), 'Filter by environment remote-studio')
  assert.equal(pt.allLabel, 'Todos')
  assert.equal(en.allLabel, 'All')
  assert.equal(pt.clearFilters, 'Limpar filtros')
  assert.equal(en.clearFilters, 'Clear filters')
  assert.equal(pt.emptyFilterBots, 'Nenhum bot corresponde ao filtro atual.')
  assert.equal(en.emptyFilterBots, 'No bots match the current filter.')

  assert.equal(translateUiTextToEnglish('Todos'), 'All')
  assert.equal(translateUiTextToEnglish('Todos (5)'), 'All (5)')
  assert.equal(translateUiTextToEnglish('Local (2)'), 'Local (2)')
  assert.equal(translateUiTextToEnglish('SSH (1)'), 'SSH (1)')
  assert.equal(translateUiTextToEnglish('Filtrar por ambiente remote-studio'), 'Filter by environment remote-studio')
  assert.equal(translateUiTextToEnglish('Filtrar por ambiente eu-runner'), 'Filter by environment eu-runner')
  assert.equal(translateUiTextToEnglish('Filtrar bots por host ou ambiente'), 'Filter bots by host or environment')
  assert.equal(translateUiTextToEnglish('Mostrar todos os ambientes'), 'Show all environments')
  assert.equal(translateUiTextToEnglish('Mostrar apenas bots do host local'), 'Show local host bots only')
  assert.equal(translateUiTextToEnglish('Mostrar apenas bots remotos via SSH'), 'Show remote SSH bots only')
  assert.equal(translateUiTextToEnglish('Limpar filtros'), 'Clear filters')
  assert.equal(translateUiTextToEnglish('Nenhum bot corresponde ao filtro atual.'), 'No bots match the current filter.')

  const labelNode = { nodeType: 3, nodeValue: 'Todos' }
  const envLabelNode = { nodeType: 3, nodeValue: 'remote-studio' }
  const groupAttrs = new Map<string, string>([['aria-label', 'Filtrar bots por host ou ambiente']])
  const allAttrs = new Map<string, string>([
    ['title', 'Mostrar todos os ambientes'],
    ['aria-label', 'Mostrar todos os ambientes']
  ])
  const envAttrs = new Map<string, string>([
    ['title', 'Filtrar por ambiente remote-studio'],
    ['aria-label', 'Filtrar por ambiente remote-studio']
  ])
  let selector = ''
  translatePanelDomToEnglish({
    querySelectorAll: (value: string) => {
      selector = value
      return [
        {
          childNodes: [labelNode],
          getAttribute: (key: string) => allAttrs.get(key) ?? null,
          setAttribute: (key: string, value: string) => allAttrs.set(key, value)
        },
        {
          childNodes: [envLabelNode],
          getAttribute: (key: string) => envAttrs.get(key) ?? null,
          setAttribute: (key: string, value: string) => envAttrs.set(key, value)
        },
        {
          childNodes: [],
          getAttribute: (key: string) => groupAttrs.get(key) ?? null,
          setAttribute: (key: string, value: string) => groupAttrs.set(key, value)
        }
      ]
    }
  })
  assert.equal(labelNode.nodeValue, 'All')
  assert.equal(envLabelNode.nodeValue, 'remote-studio')
  assert.equal(allAttrs.get('title'), 'Show all environments')
  assert.equal(allAttrs.get('aria-label'), 'Show all environments')
  assert.equal(envAttrs.get('title'), 'Filter by environment remote-studio')
  assert.equal(envAttrs.get('aria-label'), 'Filter by environment remote-studio')
  assert.equal(groupAttrs.get('aria-label'), 'Filter bots by host or environment')
  for (const cls of ['.bots-host-filter', '.bots-host-btn', '.bots-host-btn-label']) {
    assert.ok(selector.includes(cls), `selector sem ${cls}`)
  }
})

test('Item 151: i18n cobre Tarefas/Tasks, +N etapas/+N more steps e translatePanelDomToEnglish', () => {
  const pt = getPanelStrings('pt-BR')
  const en = getPanelStrings('en')
  assert.equal(pt.tasksTitle, 'Tarefas')
  assert.equal(en.tasksTitle, 'Tasks')
  assert.equal(pt.tasksExpand, 'Expandir tarefas')
  assert.equal(en.tasksExpand, 'Expand tasks')
  assert.equal(pt.tasksCollapse, 'Recolher tarefas')
  assert.equal(en.tasksCollapse, 'Collapse tasks')
  assert.equal(pt.tasksMoreSteps(2), '+2 etapas')
  assert.equal(en.tasksMoreSteps(2), '+2 more steps')
  assert.equal(pt.tasksSummaryOnlyHint, 'Resumo compactado pelo orçamento do snapshot')
  assert.equal(en.tasksSummaryOnlyHint, 'Compact summary due to snapshot budget')

  assert.equal(translateUiTextToEnglish('Tarefas'), 'Tasks')
  assert.equal(translateUiTextToEnglish('Expandir tarefas'), 'Expand tasks')
  assert.equal(translateUiTextToEnglish('Recolher tarefas'), 'Collapse tasks')
  assert.equal(translateUiTextToEnglish('+2 etapas'), '+2 more steps')
  assert.equal(translateUiTextToEnglish('+12 etapas'), '+12 more steps')

  const labelNode = { nodeType: 3, nodeValue: 'Tarefas' }
  const moreNode = { nodeType: 3, nodeValue: '+2 etapas' }
  const headAttrs = new Map<string, string>([
    ['title', 'Expandir tarefas'],
    ['aria-label', 'Expandir tarefas']
  ])
  const collapseAttrs = new Map<string, string>([
    ['title', 'Recolher tarefas'],
    ['aria-label', 'Recolher tarefas']
  ])
  let selector = ''
  translatePanelDomToEnglish({
    querySelectorAll: (value: string) => {
      selector = value
      return [
        {
          childNodes: [labelNode],
          getAttribute: () => null,
          setAttribute: () => undefined
        },
        {
          childNodes: [moreNode],
          getAttribute: () => null,
          setAttribute: () => undefined
        },
        {
          childNodes: [],
          getAttribute: (key: string) => headAttrs.get(key) ?? null,
          setAttribute: (key: string, value: string) => {
            headAttrs.set(key, value)
          }
        },
        {
          childNodes: [],
          getAttribute: (key: string) => collapseAttrs.get(key) ?? null,
          setAttribute: (key: string, value: string) => {
            collapseAttrs.set(key, value)
          }
        }
      ]
    }
  })
  for (const cls of [
    '.task-checklist-head',
    '.task-checklist-label',
    '.task-checklist-current',
    '.task-checklist-count',
    '.task-checklist-text',
    '.task-checklist-more',
    '.task-checklist-head-right'
  ]) {
    assert.ok(selector.includes(cls), `selector sem ${cls}`)
  }
  assert.equal(labelNode.nodeValue, 'Tasks')
  assert.equal(moreNode.nodeValue, '+2 more steps')
  assert.equal(headAttrs.get('title'), 'Expand tasks')
  assert.equal(headAttrs.get('aria-label'), 'Expand tasks')
  assert.equal(collapseAttrs.get('title'), 'Collapse tasks')
  assert.equal(collapseAttrs.get('aria-label'), 'Collapse tasks')
  for (const value of [
    labelNode.nodeValue,
    moreNode.nodeValue,
    headAttrs.get('title'),
    headAttrs.get('aria-label'),
    collapseAttrs.get('title'),
    collapseAttrs.get('aria-label')
  ]) {
    assert.equal(String(value).includes('Tarefas'), false)
    assert.equal(String(value).includes('etapas'), false)
  }
})

test('Item 181 Gantt tooltip: labels PT-BR/EN, agora/now, rodadas/rounds e Contexto pico/Peak context', () => {
  const pt = getPanelStrings('pt-BR')
  const en = getPanelStrings('en')
  assert.equal(pt.execGanttPeakContext, 'Contexto pico')
  assert.equal(en.execGanttPeakContext, 'Peak context')
  assert.equal(pt.execGanttCacheHit, 'cache hit')
  assert.equal(en.execGanttCacheHit, 'cache hit')
  assert.equal(pt.execGanttNow, 'agora')
  assert.equal(en.execGanttNow, 'now')
  assert.equal(pt.execGanttRounds(160), '160 rodadas')
  assert.equal(en.execGanttRounds(160), '160 rounds')
  assert.equal(pt.execGanttRounds(1), '1 rodada')
  assert.equal(en.execGanttRounds(1), '1 round')
  assert.equal(translateUiTextToEnglish('14:56 → agora'), '14:56 → now')
  assert.equal(translateUiTextToEnglish('Contexto pico'), 'Peak context')
  assert.equal(translateUiTextToEnglish('160 rodadas'), '160 rounds')
})
