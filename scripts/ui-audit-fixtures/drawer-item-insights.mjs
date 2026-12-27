import { DRAWER_MID_WIDTH, NARROW_WIDTH, WIDE_WIDTH, createSnapshot, scenarioBase } from './shared.mjs'
import { buildDrawerItemInsightsData } from './drawer-item-insights/fixture-data.mjs'
import { buildDrawerItemInsightsPhases } from './drawer-item-insights/scenario-phases.mjs'
import { buildDrawerItemInsightsChecks } from './drawer-item-insights/scenario-checks.mjs'

export function buildDrawerItemInsights() {
  const { bots, item, itemInsights, doneInsights, doneHistoryItems } = buildDrawerItemInsightsData()
  return {
    ...scenarioBase(
      'drawer-item-insights',
      'Drawer redesenhado: Grafo DAG interativo, Fluxo, Handoff, Tarefas, Pronto quando e Auditoria (420/560/920px)',
      'Item #143 com Grafo DAG vertical SVG (Bot principal → Coordenador Orca-Dev → R1 Worker #1 → Validador (R1) → R2 Worker #4 → Validador (R2) → R3/R4), nomes completos, nó delegado com ctx% real, Validador real clicável, painel inspetor completo, toggle Grafo | Lista, checklist Tarefas (1/2), cache hit no topo, card Tokens & Custo (OpenCode real ~$0,62 + Antigravity sem tarifa, cobertura 62%, Home excluída e raciocínio 42,0k), cadeia de participantes Dono → Executor → Validador, fatiamento compacto sem manifesto, leituras longas deduplicadas (×2), tempo separado com Em curso/Pendentes e blocos PRONTO QUANDO e Auditoria, Skills & Tempo colapsáveis. Fase secundária audita Finalizados em 12h (sem 30d/Todos), pilha de avatares/duração e Drawer de item concluído 4·Concluído (4/4), PR MERGED sem “checks: pendentes”, grid 2 colunas e Grafo R1→Validador→R2 sem colisão. Geometria auditada em 420, 560 e 920px.',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: {
      ...createSnapshot({
        language: 'pt-BR',
        bots,
        items: [item]
      }),
      assetsVersion: 's5-ui143'
    },
    assets: {
      assetsVersion: 's5-ui143',
      bots: {
        'bot-orca-insights': { avatar: 'assets/bot-mascots/D1.svg' },
        'bot-orca-dev': { avatar: 'assets/bot-mascots/B1.svg' },
        'bot-orca-validador': { avatar: 'assets/bot-mascots/E1.svg' }
      }
    },
    itemInsights,
    itemInsightsByNumber: { '172': doneInsights },
    doneHistoryItems,
    drawerViewports: [NARROW_WIDTH, 440, 520, DRAWER_MID_WIDTH, WIDE_WIDTH],
    setup: {
      clickAfterProbes: ['[data-toggle-drawer-done="1"]', '[data-toggle-drawer-audit="1"]']
    },
    secondaryPhases: buildDrawerItemInsightsPhases(),
    expectedBotIds: ['bot-orca-insights', 'bot-orca-dev', 'bot-orca-validador'],
    checks: buildDrawerItemInsightsChecks()
  }
}
