import { assert, test } from 'orca/testing'
import { deriveItemOrigin } from './graph-builder'
import {
  doneMarkerFor,
  escapeHtml,
  formatInline,
  formatInlinePlain,
  parseDescriptionBlocks,
  renderDescriptionHtml,
  renderDoneMeans,
  renderNextStepFlow,
  resolveDescriptionOrigin,
  splitDoneCriteria,
  splitNextStep
} from './drawer-text'

test('drawer-text: escape HTML antes de aplicar inline bloqueia XSS', () => {
  assert.equal(escapeHtml('<img src=x onerror="alert(1)"> & \'x\''), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;x&#39;')
  const evil = '<img src=x onerror="alert(1)"> **<script>alert(1)</script>** `a<b>`'
  const html = formatInline(evil)
  assert.equal(html.includes('<img'), false)
  assert.equal(html.includes('<script'), false)
  assert.ok(html.includes('&lt;img'))
  assert.ok(html.includes('<strong>&lt;script&gt;alert(1)&lt;/script&gt;</strong>'))
  assert.ok(html.includes('<code>a&lt;b&gt;</code>'))
})

test('drawer-text: formatação inline <code>/<strong> e preview puro sem crases nem **', () => {
  assert.equal(formatInline('Use `npm test` e **valide**.'), 'Use <code>npm test</code> e <strong>valide</strong>.')
  assert.equal(formatInline('`**nao vira bold**`'), '<code>**nao vira bold**</code>')
  assert.equal(formatInline('**veja `x` agora**'), '<strong>veja <code>x</code> agora</strong>')
  const plain = formatInlinePlain('Use `npm test` e **valide** o plano.')
  assert.equal(plain, 'Use npm test e valide o plano.')
  assert.equal(plain.includes('`'), false)
  assert.equal(plain.includes('**'), false)
})

test('drawer-text: PRÓXIMO PASSO vira linha de fluxo com · e mantém · dentro de code intacto', () => {
  const flow = renderNextStepFlow('Worker ctx_9e206ba8c2cd executando (edit) · aguardando revisão do Orca-Dev')
  assert.ok(flow.includes('next-flow'))
  assert.ok(flow.includes('next-current'))
  assert.ok(flow.includes('next-target'))
  assert.ok(flow.includes('●'))
  assert.ok(flow.includes('→'))
  assert.ok(flow.includes('Worker ctx_9e206ba8c2cd executando (edit)'))
  assert.ok(flow.includes('aguardando revisão do Orca-Dev'))

  const split = splitNextStep('`a · b` · próximo `passo`')
  assert.equal(split.hasSeparator, true)
  assert.equal(split.current, '`a · b`')
  assert.equal(split.next, 'próximo `passo`')
  const inlineFlow = renderNextStepFlow('`a · b` · próximo')
  assert.ok(inlineFlow.includes('<code>a · b</code>'))
  assert.ok(inlineFlow.includes('próximo'))

  const single = renderNextStepFlow('Aguardando decisão do Athos')
  assert.ok(single.includes('next-single'))
  assert.equal(single.includes('next-flow'), false)
  assert.equal(single.includes('→'), false)
})

test('drawer-text: PRONTO QUANDO usa lista completa e marcador • → ✓ (done) / × (cancelado), sem ○', () => {
  const longCriteria = Array.from({ length: 8 }, (_value, index) => `Critério ${index + 1} validado`).join('; ')
  const open = renderDoneMeans(longCriteria, 'in-progress')
  assert.ok(open.includes('Critério 8 validado'))
  assert.ok(open.includes('done-list'))
  assert.match(open, /<span class="done-mark is-open" aria-hidden="true">•<\/span>/)
  assert.equal(open.includes('○'), false)
  assert.equal((open.match(/•/g) ?? []).length, 8)

  const done = renderDoneMeans(longCriteria, 'done')
  assert.ok(done.includes('is-done'))
  assert.ok((done.match(/✓/g) ?? []).length === 8)
  assert.equal(done.includes('•'), false)

  const canceled = renderDoneMeans(longCriteria, 'canceled')
  assert.ok(canceled.includes('is-canceled'))
  assert.ok((canceled.match(/×/g) ?? []).length === 8)
  assert.equal(canceled.includes('•'), false)
  assert.equal(doneMarkerFor('cancelled').symbol, '×')

  const single = renderDoneMeans('Testes verdes.', 'planned')
  assert.ok(single.includes('done-single'))
  assert.ok(single.includes('•'))
  assert.equal(single.includes('<ul'), false)
})

test('drawer-text: PRONTO QUANDO respeita checkboxes Markdown - [x] / - [ ]', () => {
  const criteria = splitDoneCriteria('- [x] Testes verdes\n- [ ] Deploy validado')
  assert.deepEqual(criteria, [
    { text: 'Testes verdes', checked: true },
    { text: 'Deploy validado', checked: false }
  ])
  const html = renderDoneMeans('- [x] Testes verdes\n- [ ] Deploy validado', 'in-progress')
  assert.ok(html.includes('<span class="done-mark is-done" aria-hidden="true">✓</span>'))
  assert.ok(html.includes('<span class="done-mark is-open" aria-hidden="true">•</span>'))
  assert.equal(html.includes('[x]'), false)
  assert.equal(html.includes('[ ]'), false)
  assert.equal(html.includes('○'), false)
})

test('drawer-text: Descrição com seções numeradas achatadas, sub-itens e inline seguro', () => {
  const description =
    'Delegada via `Team lead-3D`.\n1. **Contexto:** Ajustar o drawer. 2. **Mudanças:** - Remover truncamento - Garantir **escape** `seguro` 3. **Validação:** Rodar `testes` <b>x</b>'
  const blocks = parseDescriptionBlocks(description)
  assert.ok(blocks.some((block) => block.kind === 'paragraph'))
  assert.equal(blocks.filter((block) => block.kind === 'section').length, 3)
  const html = renderDescriptionHtml(description)
  assert.ok(html.includes('desc-section'))
  assert.ok(html.includes('Contexto'))
  assert.ok(html.includes('Mudanças'))
  assert.ok(html.includes('Validação'))
  assert.ok(html.includes('<ul class="desc-list">'))
  assert.ok(html.includes('Remover truncamento'))
  assert.ok(html.includes('Garantir <strong>escape</strong> <code>seguro</code>'))
  assert.ok(html.includes('<code>testes</code>'))
  assert.equal(html.includes('<b>x</b>'), false)
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'))
})

test('drawer-text: Descrição destaca restrição em callout ⚠ e texto livre cai em parágrafo limpo', () => {
  const restricted = renderDescriptionHtml(
    'Ajustar o card. Proibido mexer no topo do Drawer. Não alterar o CSS fora das caixas.'
  )
  assert.ok(restricted.includes('desc-callout warn'))
  assert.ok(restricted.includes('⚠'))
  assert.ok(restricted.includes('Proibido mexer no topo do Drawer.'))
  assert.ok(restricted.includes('Não alterar o CSS fora das caixas.'))
  assert.ok(restricted.includes('<p>Ajustar o card.</p>'))

  const free = renderDescriptionHtml('Texto simples com `code` e **forte**.')
  assert.equal(free, '<p>Texto simples com <code>code</code> e <strong>forte</strong>.</p>')
  assert.equal(free.includes('desc-section'), false)
  assert.equal(free.includes('desc-callout'), false)
  assert.equal(free.includes('desc-list'), false)
})

test('origem: prioriza remetente real mesmo com crases, aspas ou parênteses', () => {
  const base = { number: 900, title: 'Item', status: 'in-progress' }
  for (const description of [
    'Tarefa delegada via `Team lead-3D` para revisão.',
    'Tarefa enviada por `Team lead-3D` para revisão.',
    'Tarefa delegada via "Team lead-3D" para revisão.',
    'Tarefa delegada via (Team lead-3D) para revisão.',
    'From: "Team lead-3D"\nTarefa para revisão.'
  ]) {
    const origin = deriveItemOrigin(
      { ...base, description },
      'Orca-Dev',
      ['Orca-Dev', 'Team lead-3D']
    )
    assert.equal(origin.via, 'Team lead-3D', `falhou para: ${description}`)
  }
  const priority = deriveItemOrigin(
    { ...base, description: 'Delegada via `Team lead-3D` para revisão do Orca-Dev.' },
    'Orca-Dev',
    ['Orca-Dev', 'Team lead-3D']
  )
  assert.equal(priority.via, 'Team lead-3D')
  const unknown = deriveItemOrigin(
    { ...base, description: 'Delegada via `Operador-XPTO`.' },
    'Orca-Dev',
    ['Orca-Dev']
  )
  assert.equal(unknown.via, 'Operador-XPTO')
})

test('origem da Descrição: badge real e sem falso Via <dono>', () => {
  assert.deepEqual(resolveDescriptionOrigin(undefined, 'Team lead-3D', 'Orca-Dev'), {
    via: 'Team lead-3D'
  })
  assert.deepEqual(resolveDescriptionOrigin('Athos', 'Team lead-3D', 'Orca-Dev'), {
    requester: 'Athos',
    via: 'Team lead-3D'
  })
  assert.deepEqual(resolveDescriptionOrigin(undefined, 'Orca-Dev', 'Orca-Dev'), {})
  assert.deepEqual(resolveDescriptionOrigin('Athos', 'Orca-Dev', 'Orca-Dev'), {
    requester: 'Athos'
  })
})
