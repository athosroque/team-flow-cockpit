import { assert, test } from 'orca/testing'
import { deriveItemOrigin } from './graph-builder'
import {
  doneMarkerFor,
  escapeHtml,
  formatDrawerFooterStamps,
  formatInline,
  formatInlinePlain,
  hideLongHexIds,
  parseDescriptionBlocks,
  parseDoneMeans,
  renderDescriptionHtml,
  renderDoneCriteriaNumbered,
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

test('drawer-text: espaço ao redor de <code> inline é sempre preservado', () => {
  assert.equal(formatInline('`stablyai/orca` antes'), '<code>stablyai/orca</code> antes')
  assert.equal(formatInline('veja `stablyai/orca` antes'), 'veja <code>stablyai/orca</code> antes')
  assert.equal(formatInline('veja`stablyai/orca`antes'), 'veja <code>stablyai/orca</code> antes')
  const html = renderDescriptionHtml('Editar `stablyai/orca` antes de subir o PR.')
  assert.ok(html.includes('<code>stablyai/orca</code> antes'))
  assert.equal(html.includes('stablyai/orcaantes'), false)
})

test('drawer-text: PRÓXIMO PASSO vira linha de fluxo com · e mantém · dentro de code intacto', () => {
  const flow = renderNextStepFlow('Worker ctx_9e206ba8c2cd executando (edit) · aguardando revisão do Dev Bot')
  assert.ok(flow.includes('next-flow'))
  assert.ok(flow.includes('next-current'))
  assert.ok(flow.includes('next-target'))
  assert.ok(flow.includes('●'))
  assert.ok(flow.includes('→'))
  assert.ok(flow.includes('Worker ctx_9e206ba8c2cd executando (edit)'))
  assert.ok(flow.includes('aguardando revisão do Dev Bot'))

  const split = splitNextStep('`a · b` · próximo `passo`')
  assert.equal(split.hasSeparator, true)
  assert.equal(split.current, '`a · b`')
  assert.equal(split.next, 'próximo `passo`')
  const inlineFlow = renderNextStepFlow('`a · b` · próximo')
  assert.ok(inlineFlow.includes('<code>a · b</code>'))
  assert.ok(inlineFlow.includes('próximo'))

  const single = renderNextStepFlow('Aguardando sua decisão')
  assert.ok(single.includes('next-single'))
  assert.equal(single.includes('next-flow'), false)
  assert.equal(single.includes('→'), false)
})

test('drawer-text: PRÓXIMO PASSO aceita ; como separador, oculta UUID no display e preserva no title', () => {
  const uuid = '00000000-0000-4000-8000-000000000013'
  const raw = `PR #69926 · aguardando mantenedor; check-in ${uuid} em 15/12 18:00 BRT`
  const split = splitNextStep(raw)
  assert.equal(split.hasSeparator, true)
  assert.equal(split.separator, ';')
  assert.equal(split.current, 'PR #69926 · aguardando mantenedor')
  assert.equal(split.next, `check-in ${uuid} em 15/12 18:00 BRT`)

  const flow = renderNextStepFlow(raw)
  assert.ok(flow.includes('next-flow'))
  assert.ok(flow.includes('PR #69926 · aguardando mantenedor'))
  assert.ok(flow.includes('→'))
  const target = /<span class="pill next-target" title="([^"]*)">([\s\S]*?)<\/span>/.exec(flow)
  assert.ok(target)
  assert.ok(target[1].includes(uuid))
  assert.equal(target[2].includes(uuid), false)
  assert.ok(target[2].includes('Check-in em 15/12 18:00 BRT'))
  const single = renderNextStepFlow(`check-in ${uuid} em 15/12 18:00 BRT`)
  assert.ok(single.includes('next-single'))
  assert.ok(single.includes(`title="check-in ${uuid} em 15/12 18:00 BRT"`))
  const singleDisplay = />([^<]*(?:<code>[\s\S]*?<\/code>[^<]*)*)<\/p>/.exec(single)?.[1] ?? ''
  assert.equal(singleDisplay.includes(uuid), false)
  assert.ok(singleDisplay.includes('check-in em 15/12 18:00 BRT'))
  assert.ok(flow.includes(uuid))
})

test('drawer-text: PRÓXIMO PASSO não repete "aguardando" óbvio entre atual e próximo', () => {
  const flow = renderNextStepFlow('Aguardando mantenedor · aguardando CI verde')
  const target = /<span class="pill next-target" title="([^"]*)">([\s\S]*?)<\/span>/.exec(flow)
  assert.ok(target)
  assert.equal(/aguardando/i.test(target[2]), false)
  assert.ok(target[2].includes('CI verde'))

  const semicolon = renderNextStepFlow(
    'Aguardando mantenedor; aguardando check-in 00000000-0000-4000-8000-000000000013 em 15/12 18:00 BRT'
  )
  const semicolonTarget = /<span class="pill next-target" title="([^"]*)">([\s\S]*?)<\/span>/.exec(semicolon)
  assert.ok(semicolonTarget)
  assert.equal(/aguardando/i.test(semicolonTarget[2]), false)
  assert.ok(semicolonTarget[2].includes('Check-in em 15/12 18:00 BRT'))
  assert.equal(hideLongHexIds('ab 00000000-0000-4000-8000-000000000013 cd'), 'ab cd')
  assert.equal(hideLongHexIds('commit deadbeefdeadbeef ok'), 'commit ok')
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
  assert.ok(single.includes('is-open'))
  assert.equal(single.includes('•'), false)
  assert.equal(single.includes('<ul'), false)
  assert.equal(single.includes('done-mark'), false)

  const singleDone = renderDoneMeans('Testes verdes.', 'done')
  assert.ok(singleDone.includes('done-mark is-done'))
  assert.ok(singleDone.includes('✓'))
  assert.equal(singleDone.includes('•'), false)
  const singleCanceled = renderDoneMeans('Testes verdes.', 'cancelled')
  assert.ok(singleCanceled.includes('done-mark is-canceled'))
  assert.ok(singleCanceled.includes('×'))
  assert.equal(singleCanceled.includes('•'), false)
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
    'Delegada via `Lead Bot`.\n1. **Contexto:** Ajustar o drawer. 2. **Mudanças:** - Remover truncamento - Garantir **escape** `seguro` 3. **Validação:** Rodar `testes` <b>x</b>'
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

test('drawer-text: orações subordinadas "para não..." e "que não..." não viram callout de restrição', () => {
  const prose = renderDescriptionHtml(
    'Ajustar o card para não quebrar o layout e usar um wrapper que não altere o estado.'
  )
  assert.equal(prose.includes('desc-callout'), false)
  assert.equal(prose.includes('⚠'), false)
  assert.ok(
    prose.includes(
      '<p>Ajustar o card para não quebrar o layout e usar um wrapper que não altere o estado.</p>'
    )
  )

  const bullets = renderDescriptionHtml(
    'Ajustar o card:\n- Mudar o CSS para não quebrar o layout\n- Usar um wrapper que não altere o estado'
  )
  assert.equal(bullets.includes('desc-list-warn'), false)
  assert.equal(bullets.includes('⚠'), false)

  const stillRestriction = renderDescriptionHtml(
    'Ajustar o card. Não alterar o layout. Restrição: não mexer no topo.'
  )
  assert.ok(stillRestriction.includes('desc-callout warn'))
  assert.ok(stillRestriction.includes('Não alterar o layout.'))
  assert.ok(stillRestriction.includes('Restrição: não mexer no topo.'))
})

test('drawer-text: Descrição engloba bullets de Restrição dentro do callout âmbar', () => {
  const html = renderDescriptionHtml(
    'Ajustar o card.\nRestrição:\n- Não mexer no topo do Drawer\n- Manter o CSS validado\nValidar depois.'
  )
  assert.equal((html.match(/desc-callout warn/g) ?? []).length, 1)
  assert.match(
    html,
    /<div class="desc-callout warn"[\s\S]*Restrição:[\s\S]*<ul class="desc-callout-list">[\s\S]*Não mexer no topo do Drawer[\s\S]*Manter o CSS validado[\s\S]*<\/ul><\/div><\/div>/
  )
  assert.equal(html.includes('Restrição:</span></div><ul'), false)
  assert.equal(html.includes('<ul class="desc-list">'), false)
  assert.ok(html.includes('<p>Ajustar o card.</p>'))
  assert.ok(html.includes('<p>Validar depois.</p>'))

  const sectioned = renderDescriptionHtml(
    '1. **Mudanças:** Ajustar o card.\n2. **Restrições:**\n- Não alterar o topo\n- Não tocar no CSS'
  )
  assert.equal((sectioned.match(/desc-callout warn/g) ?? []).length, 1)
  assert.match(
    sectioned,
    /<div class="desc-callout warn"[\s\S]*<ul class="desc-callout-list">[\s\S]*Não alterar o topo[\s\S]*Não tocar no CSS[\s\S]*<\/ul>/
  )

  const trailingIntro = renderDescriptionHtml(
    '1. **Mudanças:**\nRestrição:\n- Não mexer no topo\n- Manter o CSS'
  )
  assert.equal((trailingIntro.match(/desc-callout warn/g) ?? []).length, 1)
  assert.match(
    trailingIntro,
    /<div class="desc-callout warn"[\s\S]*Restrição:[\s\S]*Não mexer no topo[\s\S]*Manter o CSS[\s\S]*<\/ul>/
  )
})

test('drawer-text: item numerado sem título mantém o número inline com o texto', () => {
  const html = renderDescriptionHtml('1. Ajustar o card sem título em negrito.\n2. Validar o resultado.')
  assert.ok(html.includes('<span class="desc-section-num desc-inline-num">1.</span> Ajustar o card sem título em negrito.'))
  assert.ok(html.includes('<span class="desc-section-num desc-inline-num">2.</span> Validar o resultado.'))
  assert.equal(html.includes('desc-section-head'), false)
  assert.equal(html.includes('<p><span class="desc-section-num">1.</span></p>'), false)
  assert.equal(/<span class="desc-section-num">1\.<\/span><\/div>/.test(html), false)

  const promoted = renderDescriptionHtml('1. Contexto: Ajustar o card.')
  assert.ok(promoted.includes('desc-section-head'))
  assert.ok(promoted.includes('Contexto'))
  assert.ok(promoted.includes('<p>Ajustar o card.</p>'))
})

test('origem: prioriza remetente real mesmo com crases, aspas ou parênteses', () => {
  const base = { number: 900, title: 'Item', status: 'in-progress' }
  for (const description of [
    'Tarefa delegada via `Lead Bot` para revisão.',
    'Tarefa enviada por `Lead Bot` para revisão.',
    'Tarefa delegada via "Lead Bot" para revisão.',
    'Tarefa delegada via (Lead Bot) para revisão.',
    'From: "Lead Bot"\nTarefa para revisão.'
  ]) {
    const origin = deriveItemOrigin(
      { ...base, description },
      'Dev Bot',
      ['Dev Bot', 'Lead Bot']
    )
    assert.equal(origin.via, 'Lead Bot', `falhou para: ${description}`)
  }
  const priority = deriveItemOrigin(
    { ...base, description: 'Delegada via `Lead Bot` para revisão do Dev Bot.' },
    'Dev Bot',
    ['Dev Bot', 'Lead Bot']
  )
  assert.equal(priority.via, 'Lead Bot')
  const unknown = deriveItemOrigin(
    { ...base, description: 'Delegada via `Operador-XPTO`.' },
    'Dev Bot',
    ['Dev Bot']
  )
  assert.equal(unknown.via, 'Operador-XPTO')
})

test('origem da Descrição: badge real e sem falso Via <dono>', () => {
  assert.deepEqual(resolveDescriptionOrigin(undefined, 'Lead Bot', 'Dev Bot'), {
    via: 'Lead Bot'
  })
  assert.deepEqual(resolveDescriptionOrigin('Alice', 'Lead Bot', 'Dev Bot'), {
    requester: 'Alice',
    via: 'Lead Bot'
  })
  assert.deepEqual(resolveDescriptionOrigin(undefined, 'Dev Bot', 'Dev Bot'), {})
  assert.deepEqual(resolveDescriptionOrigin('Alice', 'Dev Bot', 'Dev Bot'), {
    requester: 'Alice'
  })
})

test('drawer-text: critérios (1)/(2)/(3) separados e lista numerada simétrica', () => {
  const criteria = splitDoneCriteria('(1) Primeiro critério (2) Segundo critério (3) Terceiro critério')
  assert.deepEqual(
    criteria.map((item) => item.text),
    ['Primeiro critério', 'Segundo critério', 'Terceiro critério']
  )
  const html = renderDoneCriteriaNumbered(
    '(1) Primeiro critério (2) Segundo critério (3) Terceiro critério',
    'in-progress'
  )
  assert.ok(html.includes('done-numbered-list'))
  assert.equal((html.match(/class="done-num"/g) ?? []).length, 3)
  assert.ok(html.includes('class="done-num" aria-hidden="true">1</span>'))
  assert.ok(html.includes('class="done-num" aria-hidden="true">2</span>'))
  assert.ok(html.includes('class="done-num" aria-hidden="true">3</span>'))
  assert.ok(html.includes('Primeiro critério'))
  assert.ok(html.includes('Terceiro critério'))
  assert.equal(html.includes('(1)'), false)
  assert.equal(html.includes('(2)'), false)

  const single = renderDoneCriteriaNumbered('Testes verdes.', 'in-progress')
  assert.ok(single.includes('done-single'))
  assert.equal(single.includes('done-num'), false)
})

test('drawer-text Item 182: PRONTO QUANDO separa introdução de critérios (1)/(2)/(3) sem numerar a introdução', () => {
  const withIntro =
    'Entrega focada (onda 2, bloco B): (1) critério A; (2) critério B; (3) critério C'
  const parsed = parseDoneMeans(withIntro)
  assert.equal(parsed.intro, 'Entrega focada (onda 2, bloco B):')
  assert.deepEqual(
    parsed.criteria.map((item) => item.text),
    ['critério A', 'critério B', 'critério C']
  )
  assert.equal(splitDoneCriteria(withIntro).length, 3)
  const html = renderDoneCriteriaNumbered(withIntro, 'in-progress')
  assert.ok(html.includes('class="done-intro" data-done-intro="1"'))
  assert.match(html, /class="done-intro"[^>]*>Entrega focada \(onda 2, bloco B\):<\/p><ul/)
  assert.equal((html.match(/class="done-num"/g) ?? []).length, 3)
  assert.ok(html.includes('class="done-num" aria-hidden="true">1</span>'))
  assert.ok(html.includes('class="done-num" aria-hidden="true">2</span>'))
  assert.ok(html.includes('class="done-num" aria-hidden="true">3</span>'))
  assert.equal(html.includes('done-num" aria-hidden="true">4</span>'), false)
  assert.equal(html.includes('(1)'), false)
  assert.equal(html.includes('(2)'), false)

  const direct = renderDoneCriteriaNumbered('(1) A; (2) B', 'in-progress')
  assert.equal(direct.includes('done-intro'), false)
  assert.equal((direct.match(/class="done-num"/g) ?? []).length, 2)
  assert.ok(direct.includes('class="done-num" aria-hidden="true">1</span>'))
  assert.ok(direct.includes('class="done-num" aria-hidden="true">2</span>'))

  const plain = renderDoneCriteriaNumbered('Texto corrido sem numeração nenhuma.', 'in-progress')
  assert.ok(plain.includes('done-single'))
  assert.equal(plain.includes('done-intro'), false)
  assert.equal(plain.includes('done-num'), false)

  const singleIntro = renderDoneCriteriaNumbered('Micro-item cirúrgico (bloco B): (1) corrigir seta', 'in-progress')
  assert.ok(singleIntro.includes('done-intro'))
  assert.equal((singleIntro.match(/class="done-num"/g) ?? []).length, 1)
  assert.ok(singleIntro.includes('class="done-num" aria-hidden="true">1</span>'))

  const noColonIntro = renderDoneCriteriaNumbered(
    'Entrega focada (onda 2) (1) critério A (2) critério B',
    'in-progress'
  )
  assert.ok(noColonIntro.includes('done-intro'))
  assert.equal((noColonIntro.match(/class="done-num"/g) ?? []).length, 2)
  assert.equal(noColonIntro.includes('done-num" aria-hidden="true">3</span>'), false)
})

test('drawer-text: rodapé vivo usa última atividade real em BRT com idade relativa', () => {
  const created = Date.UTC(2026, 11, 26, 14, 7, 0)
  const active = Date.UTC(2026, 11, 26, 14, 42, 0)
  const now = active + 12_000
  const label = formatDrawerFooterStamps(created, active, now)
  assert.equal(label, 'Criado 26/12 11:07 BRT · Ativo 26/12 11:42 BRT (há 12s)')
  assert.equal(formatDrawerFooterStamps(created, undefined, now), 'Criado 26/12 11:07 BRT · Ativo —')
})
