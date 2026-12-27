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
      'Item #143 (Team lead → Orca-Dev → Validador-Entregas) com Grafo DAG vertical SVG W1..W4, nomes completos, nó delegado com ctx% real, Validador real clicável, painel inspetor completo, toggle Grafo | Lista, checklist Tarefas (1/2), cache hit no topo, TOKENS & CUSTO com OpenCode real sem ~ (0,62), cobertura 62% tarifado · 38% sem tarifa, badge Home excluída e raciocínio 42,0k, fatiamento 2 ondas · 4 workers, leituras longas (Corte OpenCode: 50 KB) deduplicadas (×2), tempo com parede (esforço) e Pendentes. Fase secundária audita Finalizados em 12h (sem 30d/Todos), item concluído #172 com resolvedPr mergeado sem “PR pendente”, participantes completos, taskGroups multi-ator no bloco Tarefas, Gantt W1..Wn até o fechamento real (closedAtMs) e rodapé Concluído com Copiar resumo. Geometria auditada em 420, 520, 560 e 920px com zero overflow na borda direita do Drawer.',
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
    drawerViewports: [NARROW_WIDTH, 520, DRAWER_MID_WIDTH, WIDE_WIDTH],
    setup: {
      clickAfterProbes: ['[data-toggle-drawer-done="1"]']
    },
    secondaryPhases: buildDrawerItemInsightsPhases(),
    expectedBotIds: ['bot-orca-insights', 'bot-orca-dev', 'bot-orca-validador'],
    checks: buildDrawerItemInsightsChecks()
  }
}
