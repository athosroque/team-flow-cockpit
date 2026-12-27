export function buildLightTokensUsage() {
  return {
    tokens: {
      input: 320_000,
      output: 8_000,
      cacheRead: 4_200_000,
      cacheWrite: 0,
      reasoning: 24_000
    },
    costBreakdown: {
      opencode: {
        tokens: {
          input: 120_000,
          output: 8_000,
          cacheRead: 2_000_000,
          cacheWrite: 0,
          reasoning: 24_000
        },
        reportedCostUsd: 0.28,
        pricedTokens: 2_152_000,
        unpricedTokens: 0,
        pricingStatus: 'reported'
      },
      antigravity: {
        tokens: {
          input: 200_000,
          output: 0,
          cacheRead: 2_200_000,
          cacheWrite: 0,
          reasoning: 0
        },
        unpricedTokens: 2_400_000,
        pricingStatus: 'unpriced',
        unpricedModels: ['gemini-4-neon'],
        missingFields: ['thinking', 'cacheWrite']
      },
      sharedHomeExcluded: true,
      excludedHomeCount: 1
    },
    tokensPartial: false
  }
}

export function buildLightTokensCostChecks() {
  return [
    {
      id: 'light-drawer-tokens-cost-mixed-en',
      selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .drawer-cost[data-cost-status="mixed"]',
      count: 1,
      attrs: {
        'data-cost-coverage-pct': '47',
        'data-shared-home-excluded': '1'
      },
      textIncludes: ['OpenCode $0.28 actual', 'Antigravity unpriced'],
      textNotIncludes: ['~$0.00', '$0.00', '~$0.28', 'sem tarifa', 'estimado', 'estimated']
    },
    {
      id: 'light-drawer-tokens-cost-coverage-en',
      selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .item-cost-coverage[data-cost-coverage-label="47"]',
      count: 1,
      textIncludes: ['47% priced', '53% unpriced']
    },
    {
      id: 'light-drawer-tokens-cost-tooltip-en',
      selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .drawer-cost',
      count: 1,
      attrIncludes: { title: 'Cost covers 47% of tokens' }
    },
    {
      id: 'light-drawer-tokens-cost-tooltip-real-en',
      selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .drawer-cost',
      count: 1,
      attrIncludes: { title: 'Actual cost reported (OpenCode): $0.28' }
    },
    {
      id: 'light-drawer-tokens-cost-tooltip-unpriced-en',
      selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .drawer-cost',
      count: 1,
      attrIncludes: { title: 'No public pricing (Antigravity): gemini-4-neon' }
    },
    {
      id: 'light-drawer-tokens-cost-tooltip-home-excluded-en',
      selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .drawer-cost',
      count: 1,
      attrIncludes: { title: 'The shared Home session was excluded from this item total' }
    },
    {
      id: 'light-drawer-tokens-cost-tooltip-antigravity-fields-en',
      selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .drawer-cost',
      count: 1,
      attrIncludes: { title: 'Antigravity does not report thinking/cache_write in the transcript' }
    },
    {
      id: 'light-drawer-tokens-reasoning-en',
      selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .item-reasoning-note',
      count: 1,
      textIncludes: ['reasoning 24.0k'],
      textNotIncludes: ['raciocínio']
    },
    {
      id: 'light-drawer-tokens-home-excluded-en',
      selector:
        '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .item-home-excluded[data-shared-home-excluded="1"]',
      count: 1,
      textIncludes: ['Shared Home excluded'],
      textNotIncludes: ['Home excluída']
    },
    {
      id: 'light-drawer-tokens-no-pt-leak-en',
      selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"]',
      count: 1,
      textIncludes: ['↑ 320.0k', '↓ 8.0k', 'cache hit ~92.9% · 4.20M read'],
      textNotIncludes: ['sem tarifa', 'Home excluída', 'raciocínio', 'cache hit ~92,9%', '4,2M']
    }
  ]
}
