import { assert, test } from 'orca/testing'
import type { SessionTaskChecklist, TaskChecklistStep } from '../types'
import {
  hasTaskChecklist,
  renderTaskChecklistHtml,
  resolveTaskChecklistExpanded,
  taskChecklistKey,
  toggleTaskChecklistKey,
  type TaskChecklistRenderOptions
} from './task-checklist-view'

function options(overrides: Partial<TaskChecklistRenderOptions> = {}): TaskChecklistRenderOptions {
  return {
    key: 'worker:ctx_1',
    context: 'worker',
    expanded: false,
    label: 'Tarefas',
    expandLabel: 'Expandir tarefas',
    collapseLabel: 'Recolher tarefas',
    summaryOnlyLabel: 'Resumo compactado pelo orçamento do snapshot',
    moreStepsLabel: (count) => `+${count} etapas`,
    ...overrides
  }
}

function checklist(overrides: Partial<SessionTaskChecklist> = {}): SessionTaskChecklist {
  return {
    done: 2,
    total: 8,
    currentTitle: 'Validar testes finais',
    truncated: true,
    steps: [
      { title: 'Ler contexto', status: 'done' },
      { title: 'Ajustar render', status: 'in_progress' },
      { title: 'Revisar diff', status: 'pending' },
      { title: 'Pular demo', status: 'skipped' },
      { title: 'Corrigir falha', status: 'failed' }
    ],
    ...overrides
  }
}

test('task-checklist-view: hasTaskChecklist ignora ausente/vazio e aceita total positivo', () => {
  assert.equal(hasTaskChecklist(undefined), false)
  assert.equal(hasTaskChecklist(null), false)
  assert.equal(hasTaskChecklist({ done: 0, total: 0 }), false)
  assert.equal(hasTaskChecklist({ done: 0, total: -1 }), false)
  assert.equal(hasTaskChecklist({ done: 0, total: Number.NaN }), false)
  assert.equal(hasTaskChecklist({ done: 0, total: Number.POSITIVE_INFINITY }), false)
  assert.equal(hasTaskChecklist({ done: 0, total: 1 }), true)
  assert.equal(hasTaskChecklist({ done: 3, total: 4 }), true)
})

test('task-checklist-view: renderTaskChecklistHtml devolve vazio quando ausente ou sem etapas', () => {
  assert.equal(renderTaskChecklistHtml(undefined, options()), '')
  assert.equal(renderTaskChecklistHtml(null, options()), '')
  assert.equal(renderTaskChecklistHtml({ done: 0, total: 0 }, options()), '')
})

test('task-checklist-view: renderiza cabeçalho, contador, chevron, currentTitle, 5 status e +N etapas', () => {
  const html = renderTaskChecklistHtml(checklist(), options({ expanded: true }))
  assert.ok(html.includes('class="task-checklist-card"'))
  assert.equal(html.includes('is-collapsed'), false)
  assert.ok(html.includes('data-task-checklist-key="worker:ctx_1"'))
  assert.ok(html.includes('data-task-checklist-context="worker"'))
  assert.ok(html.includes('data-task-checklist-progress="2/8"'))
  assert.ok(html.includes('task-checklist-icon'))
  assert.ok(html.includes('<svg width="14" height="14"'))
  assert.ok(html.includes('M2.5 4.2'))
  assert.ok(html.includes('>Tarefas<'))
  assert.ok(html.includes('>2/8<'))
  assert.ok(html.includes('task-checklist-chev'))
  assert.ok(html.includes('<svg width="12" height="12"'))
  assert.ok(html.includes('M4 6l4 4 4-4'))
  assert.ok(html.includes('class="task-checklist-current"'))
  assert.ok(html.includes('Validar testes finais'))
  assert.ok(html.includes('aria-expanded="true"'))
  assert.ok(html.includes('aria-label="Recolher tarefas"'))
  assert.ok(html.includes('title="Recolher tarefas"'))
  for (const status of ['done', 'in_progress', 'pending', 'skipped', 'failed']) {
    assert.ok(html.includes(`class="task-checklist-item is-${status}"`), `status ${status}`)
    assert.ok(html.includes(`data-task-status="${status}"`), `data-status ${status}`)
  }
  assert.ok(html.includes('Ler contexto'))
  assert.ok(html.includes('Ajustar render'))
  assert.ok(html.includes('Revisar diff'))
  assert.ok(html.includes('Pular demo'))
  assert.ok(html.includes('Corrigir falha'))
  assert.ok(html.includes('<li class="task-checklist-more">+3 etapas</li>'))
  assert.ok(html.includes('<ul class="task-checklist-list">'))

  const collapsed = renderTaskChecklistHtml(checklist(), options({ key: 'bot-home:b1', context: 'bot-home', label: 'Tasks', compact: true }))
  assert.ok(collapsed.includes('is-collapsed'))
  assert.ok(collapsed.includes('is-compact'))
  assert.ok(collapsed.includes('aria-expanded="false"'))
  assert.ok(collapsed.includes('aria-label="Expandir tarefas"'))
  assert.ok(collapsed.includes('>Tasks<'))
  assert.ok(collapsed.includes('+3 etapas'))
})

test('task-checklist-view: summaryOnly vira cabeçalho estático sem lista nem chevron', () => {
  const summary = renderTaskChecklistHtml(
    checklist({ summaryOnly: true }),
    options({ expanded: true, key: 'drawer:item-1', context: 'drawer' })
  )
  assert.ok(summary.includes('is-summary-only'))
  assert.ok(summary.includes('is-collapsed'))
  assert.ok(summary.includes('class="task-checklist-head is-static"'))
  assert.equal(summary.includes('data-task-checklist-toggle'), false)
  assert.equal(summary.includes('task-checklist-chev'), false)
  assert.equal(summary.includes('<ul'), false)
  assert.equal(summary.includes('task-checklist-list'), false)
  assert.ok(summary.includes('>2/8<'))
  assert.ok(summary.includes('Validar testes finais'))
  assert.ok(summary.includes('Resumo compactado pelo orçamento do snapshot'))

  const noSteps = renderTaskChecklistHtml(
    { done: 1, total: 2, summaryOnly: true },
    options({ expanded: true })
  )
  assert.ok(noSteps.includes('is-summary-only'))
  assert.equal(noSteps.includes('<ul'), false)
  assert.equal(noSteps.includes('task-checklist-chev'), false)
  assert.equal(noSteps.includes('data-task-checklist-toggle'), false)
  assert.ok(noSteps.includes('>1/2<'))

  const truncatedWithoutSteps = renderTaskChecklistHtml(
    { done: 0, total: 5, truncated: true },
    options({ expanded: true })
  )
  assert.ok(truncatedWithoutSteps.includes('is-summary-only'))
  assert.equal(truncatedWithoutSteps.includes('task-checklist-list'), false)
  assert.equal(truncatedWithoutSteps.includes('+5 etapas'), false)
})

test('task-checklist-view: resolve/toggle preservam escolha explícita nos dois defaults', () => {
  const expanded = new Set<string>()
  const collapsed = new Set<string>()
  assert.equal(taskChecklistKey('worker', ' ctx_1 '), 'worker:ctx_1')
  assert.equal(resolveTaskChecklistExpanded('k', false, expanded, collapsed), false)
  assert.equal(toggleTaskChecklistKey('k', false, expanded, collapsed), true)
  assert.equal(expanded.has('k'), true)
  assert.equal(collapsed.has('k'), false)
  assert.equal(resolveTaskChecklistExpanded('k', false, expanded, collapsed), true)
  assert.equal(toggleTaskChecklistKey('k', false, expanded, collapsed), false)
  assert.equal(expanded.has('k'), false)
  assert.equal(collapsed.has('k'), true)
  assert.equal(resolveTaskChecklistExpanded('k', false, expanded, collapsed), false)
  assert.equal(toggleTaskChecklistKey('k', false, expanded, collapsed), true)
  assert.equal(expanded.has('k'), true)
  assert.equal(collapsed.has('k'), false)

  const expandedTrue = new Set<string>()
  const collapsedTrue = new Set<string>()
  assert.equal(resolveTaskChecklistExpanded('d', true, expandedTrue, collapsedTrue), true)
  assert.equal(toggleTaskChecklistKey('d', true, expandedTrue, collapsedTrue), false)
  assert.equal(collapsedTrue.has('d'), true)
  assert.equal(expandedTrue.has('d'), false)
  assert.equal(resolveTaskChecklistExpanded('d', true, expandedTrue, collapsedTrue), false)
  assert.equal(toggleTaskChecklistKey('d', true, expandedTrue, collapsedTrue), true)
  assert.equal(expandedTrue.has('d'), true)
  assert.equal(collapsedTrue.has('d'), false)
  assert.equal(resolveTaskChecklistExpanded('d', true, expandedTrue, collapsedTrue), true)

  expandedTrue.add('forced-open')
  collapsedTrue.add('forced-closed')
  assert.equal(resolveTaskChecklistExpanded('forced-open', false, expandedTrue, collapsedTrue), true)
  assert.equal(resolveTaskChecklistExpanded('forced-closed', true, expandedTrue, collapsedTrue), false)
  assert.equal(resolveTaskChecklistExpanded('other-default-true', true, expandedTrue, collapsedTrue), true)
})

test('task-checklist-view: escapa XSS em título/chave e status desconhecido vira pending', () => {
  const hostileTitle = '<script>alert("x")</script> & <b>oi</b>'
  const hostileKey = 'worker:" onmouseover="alert(1) & <img src=x>'
  const steps: TaskChecklistStep[] = [
    { title: hostileTitle, status: 'desconhecido' as TaskChecklistStep['status'] },
    { title: 'Normal com "aspas" & <tag>', status: 'done' }
  ]
  const html = renderTaskChecklistHtml(
    { done: 1, total: 2, currentTitle: hostileTitle, steps },
    options({ key: hostileKey, expanded: true })
  )
  assert.equal(html.includes('<script>'), false)
  assert.equal(html.includes('<img'), false)
  assert.equal(html.includes('" onmouseover="'), false)
  assert.ok(html.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &lt;b&gt;oi&lt;/b&gt;'))
  assert.ok(html.includes('&quot; onmouseover=&quot;alert(1) &amp; &lt;img src=x&gt;'))
  assert.ok(html.includes('is-pending'))
  assert.ok(html.includes('data-task-status="pending"'))
  assert.ok(html.includes('Normal com &quot;aspas&quot; &amp; &lt;tag&gt;'))
})

test('task-checklist-view: título longo preservado na largura total e exposto integral no title', () => {
  const longTitle =
    'Conferir no painel o handoff ativo em roxo, remover duplicações do bloco expandido e validar checklist de tarefas com 145 caracteres sem truncar'
  assert.equal(longTitle.length > 120, true)
  const html = renderTaskChecklistHtml(
    {
      done: 0,
      total: 1,
      steps: [{ title: longTitle, status: 'in_progress' }]
    },
    options({ key: 'worker:ctx_long', expanded: true, compact: true })
  )
  assert.ok(html.includes(`class="task-checklist-text" title="${longTitle}">${longTitle}</span>`))
  assert.ok(html.includes(`data-task-status="in_progress" title="${longTitle}"`))
  assert.equal(html.includes('…'), false)
})
