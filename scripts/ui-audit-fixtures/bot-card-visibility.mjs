import { NARROW_WIDTH, createSnapshot, scenarioBase } from './shared.mjs'
import { buildBotCardVisibilityData } from './bot-card-visibility/fixture-data.mjs'
import { buildBotCardVisibilitySpec } from './bot-card-visibility/scenario-spec.mjs'

export function buildBotCardVisibility() {
  const { bots, items, edges } = buildBotCardVisibilityData()
  return {
    ...scenarioBase(
      'bot-card-visibility',
      'Visibilidade do card de bot (Opção A + Adendo + Opção B)',
      'Estados do item 160 + polimento #162 + Opção B #165: ocioso com Pedido longo truncado em …, chat novo ativo em azul com Home ociosa recolhida, worker com Home ociosa 0% e gráfico interno recolhido, Home ativa com Pedido curto sem …, remetente com delegação externa sem pintar avatar, pill inline de delegação na linha do título (1 bot worker, 2+ bots compactos com avatares, chat de handoff) e dropdown abaixo do header, delegação deduplicada (chat + Item #160 = 1 entrada), Items #101/#102 preservados e worker local + delegação ainda ativo; anti-regressão de Home limpa/Clean Home e geometria em 420/560/920px.',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots,
      items,
      edges
    }),
    ...buildBotCardVisibilitySpec()
  }
}
