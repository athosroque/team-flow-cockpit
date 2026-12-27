import { assert, test } from 'orca/testing'
import { getPanelStrings } from '../../data/i18n'
import type { ProviderTokenCostSlice, TaskFlowItem, TokenUsageSummary } from '../../types'
import { formatCostUsdApprox as formatUsdDisplay, formatCostUsdExact as formatUsdExact } from '../../data/usage-format'
import { drawerPrincipalRowHtml } from './execution-rows'
import { renderItemTokensCostHtml } from './tokens-cost-view'

const pt = getPanelStrings('pt-BR')
const en = getPanelStrings('en')

function tok(partial: Partial<TokenUsageSummary> = {}): TokenUsageSummary {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, ...partial }
}

function slice(
  tokens: TokenUsageSummary,
  partial: Partial<ProviderTokenCostSlice> = {}
): ProviderTokenCostSlice {
  return {
    tokens,
    pricedTokens: 0,
    unpricedTokens: 0,
    pricingStatus: 'unpriced',
    ...partial
  }
}

function makeItem(usage: TaskFlowItem['usage']): TaskFlowItem {
  return {
    number: 189,
    title: 'Item 189',
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead',
    currentStage: 'autor',
    nextStepLabel: '',
    status: 'in-progress',
    progressPct: 50,
    linkedDispatches: [],
    updatedAtMs: 1_700_000_000_000,
    usage
  }
}

function visibleText(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

test('formatUsdDisplay e formatUsdExact: micro-custo vira < $0,01 e tooltip usa 4 casas', () => {
  assert.equal(formatUsdDisplay(undefined, 'pt-BR'), undefined)
  assert.equal(formatUsdDisplay(null, 'en'), undefined)
  assert.equal(formatUsdDisplay(0, 'pt-BR'), undefined)
  assert.equal(formatUsdDisplay(-1, 'pt-BR'), undefined)
  assert.equal(formatUsdDisplay(Number.NaN, 'pt-BR'), undefined)
  assert.equal(formatUsdDisplay(0.002, 'pt-BR'), '< $0,01')
  assert.equal(formatUsdDisplay(0.002, 'en'), '< $0.01')
  assert.equal(formatUsdDisplay(0.005, 'pt-BR'), '~$0,01')
  assert.equal(formatUsdDisplay(0.35, 'pt-BR'), '~$0,35')
  assert.equal(formatUsdDisplay(0.35, 'en'), '~$0.35')

  assert.equal(formatUsdExact(0, 'pt-BR'), undefined)
  assert.equal(formatUsdExact(0.0023, 'pt-BR'), 'US$ 0,0023')
  assert.equal(formatUsdExact(0.0023, 'en'), '$0.0023')
  assert.equal(formatUsdExact(0.01, 'pt-BR'), 'US$ 0,01')
  assert.equal(formatUsdExact(0.35, 'pt-BR'), 'US$ 0,35')
  assert.equal(formatUsdExact(0.35, 'en'), '$0.35')
})

test('Caso 1: OpenCode real + Antigravity sem tarifa oficial (gemini-4-neon)', () => {
  const opencodeTokens = tok({ input: 500_000, output: 50_000, cacheRead: 700_000 })
  const antigravityTokens = tok({ input: 1_500_000, output: 200_000 })
  const item = makeItem({
    tokens: tok({ input: 2_000_000, output: 250_000, cacheRead: 700_000 }),
    costBreakdown: {
      opencode: slice(opencodeTokens, {
        reportedCostUsd: 0.35,
        pricedTokens: 1_250_000,
        pricingStatus: 'reported'
      }),
      antigravity: slice(antigravityTokens, {
        unpricedTokens: 1_700_000,
        pricingStatus: 'unpriced',
        unpricedModels: ['gemini-4-neon'],
        missingFields: ['thinking', 'cacheWrite']
      })
    }
  })

  const html = renderItemTokensCostHtml(item, pt)
  assert.ok(html.includes('OpenCode $0,35 real'))
  assert.equal(html.includes('OpenCode ~$0,35'), false)
  assert.ok(html.includes('Antigravity sem tarifa'))
  assert.ok(html.includes('data-cost-status="mixed"'))
  assert.ok(html.includes('data-cost-coverage-pct="42"'))
  assert.ok(visibleText(html).includes('42% tarifado · 58% sem tarifa'))
  assert.ok(html.includes('Custo cobre 42% dos tokens'))
  assert.ok(html.includes('Custo real reportado (OpenCode): US$ 0,35'))
  assert.ok(html.includes('Sem tarifa oficial (Antigravity): gemini-4-neon'))
  assert.ok(html.includes('Antigravity não reporta thinking/cache_write no transcript'))
  assert.ok(html.includes('OpenCode: Entrada nova: 500.000'))
  assert.ok(html.includes('Antigravity: Entrada nova: 1.500.000'))
  assert.ok(html.includes('↑ 2,00M'))
  assert.ok(html.includes('↓ 250,0k'))
  assert.equal(html.includes('$0,00'), false)
  assert.equal(html.includes('~$0,00'), false)

  const enHtml = renderItemTokensCostHtml(item, en)
  assert.ok(enHtml.includes('OpenCode $0.35 actual'))
  assert.equal(enHtml.includes('OpenCode ~$0.35'), false)
  assert.ok(enHtml.includes('Antigravity unpriced'))
  assert.ok(enHtml.includes('data-cost-status="mixed"'))
  assert.ok(visibleText(enHtml).includes('42% priced · 58% unpriced'))
  assert.ok(enHtml.includes('Cost covers 42% of tokens'))
  assert.ok(enHtml.includes('Actual cost reported (OpenCode): $0.35'))
  assert.ok(enHtml.includes('No public pricing (Antigravity): gemini-4-neon'))
  assert.ok(enHtml.includes('Antigravity does not report thinking/cache_write in the transcript'))
  assert.equal(enHtml.includes('$0.00'), false)
})

test('Caso 3: apenas Antigravity sem tarifa oficial nunca exibe $0,00', () => {
  const tokens = tok({ input: 1_000_000, output: 100_000 })
  const item = makeItem({
    tokens,
    costBreakdown: {
      antigravity: slice(tokens, {
        unpricedTokens: 1_100_000,
        pricingStatus: 'unpriced',
        unpricedModels: ['gemini-4-neon']
      })
    }
  })

  const html = renderItemTokensCostHtml(item, pt)
  assert.ok(html.includes('sem tarifa oficial'))
  assert.ok(html.includes('data-cost-status="unpriced"'))
  assert.ok(html.includes('data-cost-coverage-pct="0"'))
  assert.ok(visibleText(html).includes('0% tarifado · 100% sem tarifa'))
  assert.equal(html.includes('NaN'), false)
  assert.ok(html.includes('Sem tarifa oficial (Antigravity): gemini-4-neon'))
  assert.ok(html.includes('Custo cobre 0% dos tokens'))
  assert.equal(html.includes('$0,00'), false)
  assert.equal(html.includes('~$'), false)

  const enHtml = renderItemTokensCostHtml(item, en)
  assert.ok(enHtml.includes('no public pricing'))
  assert.ok(enHtml.includes('data-cost-status="unpriced"'))
  assert.ok(enHtml.includes('No public pricing (Antigravity): gemini-4-neon'))
  assert.ok(enHtml.includes('Cost covers 0% of tokens'))
  assert.equal(enHtml.includes('$0.00'), false)
  assert.equal(enHtml.includes('~$'), false)
})

test('Caso 2: apenas OpenCode com custo real usa 100% no tooltip e status reported', () => {
  const tokens = tok({ input: 1_000_000, output: 100_000 })
  const item = makeItem({
    tokens,
    costBreakdown: {
      opencode: slice(tokens, {
        reportedCostUsd: 0.35,
        pricedTokens: 1_100_000,
        pricingStatus: 'reported'
      })
    }
  })

  const html = renderItemTokensCostHtml(item, pt)
  assert.ok(html.includes('data-cost-status="reported"'))
  assert.ok(html.includes('data-cost-coverage-pct="100"'))
  assert.ok(html.includes('Custo real reportado pelo OpenCode (100% dos tokens)'))
  assert.ok(visibleText(html).includes('$0,35 real'))
  assert.ok(visibleText(html).includes('100% tarifado · 0% sem tarifa'))
  assert.equal(visibleText(html).includes('~$0,35'), false)
  assert.equal(html.includes('OpenCode ~$0,35'), false)

  const enHtml = renderItemTokensCostHtml(item, en)
  assert.ok(enHtml.includes('Actual cost reported by OpenCode (100% of tokens)'))
  assert.ok(visibleText(enHtml).includes('$0.35 actual'))
  assert.ok(visibleText(enHtml).includes('100% priced · 0% unpriced'))
  assert.equal(visibleText(enHtml).includes('~$0.35'), false)
})

test('Caso 4 e Caso 5: custo real + estimado separados e apenas estimado com tarifa oficial', () => {
  const tokens = tok({ input: 2_000, output: 200 })
  const mixedItem = makeItem({
    tokens,
    costBreakdown: {
      opencode: slice(tokens, {
        reportedCostUsd: 0.35,
        estimatedCostUsd: 0.12,
        pricedTokens: 2_200,
        pricingStatus: 'mixed'
      })
    }
  })
  const mixedPt = renderItemTokensCostHtml(mixedItem, pt)
  assert.ok(mixedPt.includes('data-cost-status="mixed"'))
  assert.ok(visibleText(mixedPt).includes('$0,35 real · ~$0,12 est.'))
  assert.equal(visibleText(mixedPt).includes('~$0,35'), false)
  const mixedEn = renderItemTokensCostHtml(mixedItem, en)
  assert.ok(mixedEn.includes('data-cost-status="mixed"'))
  assert.ok(visibleText(mixedEn).includes('$0.35 actual · ~$0.12 est.'))
  assert.equal(visibleText(mixedEn).includes('~$0.35'), false)

  const estimatedItem = makeItem({
    tokens,
    costBreakdown: {
      opencode: slice(tokens, {
        estimatedCostUsd: 0.12,
        pricedTokens: 2_200,
        pricingStatus: 'estimated'
      })
    }
  })
  const estimatedPt = renderItemTokensCostHtml(estimatedItem, pt)
  assert.ok(estimatedPt.includes('data-cost-status="estimated"'))
  assert.ok(visibleText(estimatedPt).includes('~$0,12 est.'))
  assert.ok(estimatedPt.includes('Custo estimado (OpenCode): US$ 0,12'))
  assert.ok(estimatedPt.includes('Custo estimado pela tarifa pública oficial (OpenCode, 100% dos tokens)'))
  assert.equal(estimatedPt.includes('$0,00'), false)
})

test('Micro-custo 0.002 exibe < $0,01 no card e 4 casas no tooltip (nunca ~$0,00)', () => {
  const tokens = tok({ input: 1_000, output: 100 })
  const item = makeItem({
    tokens,
    costBreakdown: {
      opencode: slice(tokens, {
        reportedCostUsd: 0.002,
        pricedTokens: 1_100,
        pricingStatus: 'reported'
      })
    }
  })

  const html = renderItemTokensCostHtml(item, pt)
  assert.ok(html.includes('&lt; $0,01'))
  assert.ok(visibleText(html).includes('< $0,01'))
  assert.ok(html.includes('US$ 0,0020'))
  assert.equal(html.includes('~$0,00'), false)
  assert.equal(html.includes('~$0,01'), false)

  const enHtml = renderItemTokensCostHtml(item, en)
  assert.ok(enHtml.includes('&lt; $0.01'))
  assert.ok(visibleText(enHtml).includes('< $0.01'))
  assert.ok(enHtml.includes('$0.0020'))
  assert.equal(enHtml.includes('~$0.00'), false)
  assert.equal(enHtml.includes('~$0.01'), false)
})

test('Reasoning > 0 aparece separado e nunca é somado em ↓', () => {
  const tokens = tok({ input: 1_000, output: 200, cacheWrite: 1_200, reasoning: 3_500 })
  const item = makeItem({ tokens })

  const html = renderItemTokensCostHtml(item, pt)
  assert.ok(visibleText(html).includes('↓ 200'))
  assert.ok(html.includes('item-reasoning-note'))
  assert.ok(visibleText(html).includes('raciocínio 3,5k'))
  assert.ok(visibleText(html).includes('cache escrito 1,2k'))
  assert.ok(html.includes('Raciocínio é contado separadamente e não entra em ↓ saída'))
  assert.equal(visibleText(html).includes('↓ 3,7k'), false)

  const enHtml = renderItemTokensCostHtml(item, en)
  assert.ok(visibleText(enHtml).includes('↓ 200'))
  assert.ok(visibleText(enHtml).includes('reasoning 3.5k'))
  assert.ok(visibleText(enHtml).includes('cache written 1.2k'))
  assert.ok(enHtml.includes('Reasoning is counted separately and is not included in ↓ output'))
  assert.equal(visibleText(enHtml).includes('↓ 3,700'), false)
})

test('sharedHomeExcluded: nota, atributo semântico e tooltip transparente (com e sem tokens)', () => {
  const tokens = tok({ input: 1_000, output: 100 })
  const withTokens = makeItem({
    tokens,
    costBreakdown: {
      opencode: slice(tokens, {
        reportedCostUsd: 0.25,
        pricedTokens: 1_100,
        pricingStatus: 'reported'
      }),
      sharedHomeExcluded: true,
      excludedHomeCount: 1
    }
  })

  const html = renderItemTokensCostHtml(withTokens, pt)
  assert.match(html, /<span class="drawer-cost"[^>]*data-shared-home-excluded="1"/)
  assert.match(html, /class="prop-note item-home-excluded" data-shared-home-excluded="1"/)
  assert.ok(visibleText(html).includes('Home excluída'))
  assert.ok(html.includes('A sessão Home compartilhada foi excluída da soma deste item'))

  const enHtml = renderItemTokensCostHtml(withTokens, en)
  assert.ok(visibleText(enHtml).includes('Shared Home excluded'))
  assert.ok(enHtml.includes('The shared Home session was excluded from this item total'))

  const noTokensBreakdown = makeItem({
    tokens: tok(),
    costBreakdown: { sharedHomeExcluded: true, excludedHomeCount: 2 },
    principal: { chatId: 'chat-home' }
  })
  const emptyHtml = renderItemTokensCostHtml(noTokensBreakdown, pt)
  assert.ok(emptyHtml.includes('data-shared-home-excluded="1"'))
  assert.ok(emptyHtml.includes('Home compartilhada excluída'))
  assert.ok(emptyHtml.includes('A sessão Home compartilhada foi excluída da soma deste item'))
  assert.equal(emptyHtml.includes('Sem tokens locais'), false)

  const emptyEnHtml = renderItemTokensCostHtml(noTokensBreakdown, en)
  assert.ok(emptyEnHtml.includes('Shared Home excluded'))
  assert.equal(emptyEnHtml.includes('No local tokens for this item'), false)

  const noTokensPrincipal = makeItem({
    principal: { chatId: 'chat-home', excludedSharedHome: true }
  })
  const principalHtml = renderItemTokensCostHtml(noTokensPrincipal, pt)
  assert.ok(principalHtml.includes('Home compartilhada excluída'))
  assert.ok(principalHtml.includes('data-shared-home-excluded="1"'))
})

test('drawerPrincipalRowHtml: excludedSharedHome sem tokens mostra mensagem transparente', () => {
  const item = makeItem({
    timeStatus: 'running',
    createdAtMs: 1_700_000_000_000,
    principal: { chatId: 'chat-home', excludedSharedHome: true }
  })
  const row = drawerPrincipalRowHtml(item, undefined)
  assert.ok(row.includes('Home compartilhada excluída da soma do item'))
  assert.ok(row.includes('data-shared-home-excluded="1"'))
  assert.ok(row.includes('item-home-excluded'))
  assert.equal(row.includes('Sem sessão nativa/tokens do bot principal nesta janela'), false)

  const plainItem = makeItem({
    timeStatus: 'running',
    createdAtMs: 1_700_000_000_000,
    principal: { chatId: 'chat-home' }
  })
  const plainRow = drawerPrincipalRowHtml(plainItem, undefined)
  assert.ok(plainRow.includes('Sem sessão nativa/tokens do bot principal nesta janela'))
})

test('Item 192: custo real reportado nunca usa ~; estimado mantém ~ e cobertura é visível sem NaN', () => {
  const tokens = tok({ input: 1_000_000, output: 100_000 })
  const realItem = makeItem({
    tokens,
    costBreakdown: {
      opencode: slice(tokens, {
        reportedCostUsd: 0.43,
        pricedTokens: 1_100_000,
        pricingStatus: 'reported'
      })
    }
  })
  const realPt = renderItemTokensCostHtml(realItem, pt)
  assert.ok(visibleText(realPt).includes('$0,43 real'))
  assert.equal(visibleText(realPt).includes('~$0,43'), false)
  assert.ok(visibleText(realPt).includes('100% tarifado · 0% sem tarifa'))
  const realEn = renderItemTokensCostHtml(realItem, en)
  assert.ok(visibleText(realEn).includes('$0.43 actual'))
  assert.equal(visibleText(realEn).includes('~$0.43'), false)
  assert.ok(visibleText(realEn).includes('100% priced · 0% unpriced'))

  const estimatedItem = makeItem({
    tokens,
    costBreakdown: {
      opencode: slice(tokens, {
        estimatedCostUsd: 0.43,
        pricedTokens: 1_100_000,
        pricingStatus: 'estimated'
      })
    }
  })
  const estimatedPt = renderItemTokensCostHtml(estimatedItem, pt)
  assert.ok(visibleText(estimatedPt).includes('~$0,43 est.'))
  assert.equal(visibleText(estimatedPt).includes('$0,43 real'), false)
  const estimatedEn = renderItemTokensCostHtml(estimatedItem, en)
  assert.ok(visibleText(estimatedEn).includes('~$0.43 est.'))
  assert.ok(visibleText(estimatedEn).includes('100% priced · 0% unpriced'))

  const zeroSliceItem = makeItem({
    tokens,
    costBreakdown: {
      opencode: slice(tok(), {
        reportedCostUsd: 0.43,
        pricedTokens: 0,
        unpricedTokens: 0,
        pricingStatus: 'mixed'
      })
    }
  })
  const zeroHtml = renderItemTokensCostHtml(zeroSliceItem, pt)
  assert.equal(zeroHtml.includes('NaN'), false)
  assert.ok(zeroHtml.includes('data-cost-coverage-pct="0"'))
  assert.ok(visibleText(zeroHtml).includes('0% tarifado · 100% sem tarifa'))

  const zeroItem = makeItem({
    tokens: tok(),
    costBreakdown: {
      opencode: slice(tok(), { reportedCostUsd: 0.43, pricingStatus: 'reported' })
    }
  })
  const emptyHtml = renderItemTokensCostHtml(zeroItem, pt)
  assert.equal(emptyHtml.includes('NaN'), false)
  assert.equal(emptyHtml.includes('data-cost-coverage-pct'), false)

  const sharedItem = makeItem({
    tokens,
    principal: { chatId: 'chat-home', excludedSharedHome: true }
  })
  const sharedPt = renderItemTokensCostHtml(sharedItem, pt)
  assert.ok(visibleText(sharedPt).includes('Home excluída'))
  assert.ok(sharedPt.includes('class="prop-note item-home-excluded" data-shared-home-excluded="1"'))
  const sharedEn = renderItemTokensCostHtml(sharedItem, en)
  assert.ok(visibleText(sharedEn).includes('Shared Home excluded'))
  assert.ok(sharedEn.includes('class="prop-note item-home-excluded" data-shared-home-excluded="1"'))
})

test('Fallback retrocompatível sem costBreakdown: custo real, micro-custo e ausência de custo', () => {
  const legacy = makeItem({
    tokens: tok({ input: 1_000, output: 100, cost: 0.34 })
  })
  const html = renderItemTokensCostHtml(legacy, pt)
  assert.ok(html.includes('data-cost-status="reported"'))
  assert.ok(visibleText(html).includes('$0,34 real'))
  assert.equal(visibleText(html).includes('~$0,34'), false)
  assert.ok(html.includes('Custo real reportado: US$ 0,34'))
  assert.equal(html.includes('data-cost-coverage-pct'), false)

  const micro = makeItem({
    tokens: tok({ input: 1_000, output: 100, cost: 0.002 })
  })
  const microHtml = renderItemTokensCostHtml(micro, pt)
  assert.ok(microHtml.includes('&lt; $0,01'))
  assert.ok(microHtml.includes('US$ 0,0020'))
  assert.equal(microHtml.includes('~$0,00'), false)
  assert.equal(microHtml.includes('~$'), false)

  const microEn = renderItemTokensCostHtml(micro, en)
  assert.ok(microEn.includes('&lt; $0.01'))
  assert.ok(microEn.includes('$0.0020'))
  assert.equal(microEn.includes('~$0.00'), false)

  const noCost = makeItem({ tokens: tok({ input: 1_000, output: 100 }) })
  const noCostHtml = renderItemTokensCostHtml(noCost, pt)
  assert.ok(noCostHtml.includes('class="exec-tokens"'))
  assert.ok(noCostHtml.includes('↑ 1,0k'))
  assert.ok(noCostHtml.includes('↓ 100'))
  assert.equal(noCostHtml.includes('drawer-cost'), false)
  assert.equal(noCostHtml.includes('~$'), false)
  assert.equal(noCostHtml.includes('sem tarifa oficial'), false)

  const empty = makeItem(undefined)
  const emptyHtml = renderItemTokensCostHtml(empty, pt)
  assert.ok(emptyHtml.includes('Sem tokens locais para este item'))
})
