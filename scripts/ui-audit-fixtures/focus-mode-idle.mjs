import { NARROW_WIDTH, createSnapshot, scenarioBase } from './shared.mjs'
import { buildFocusModeData, FOCUS_PENDING_BOT_IDS } from './focus-mode/fixture-data.mjs'
import {
  buildFocusModeInitialChecks,
  buildFocusModeSecondaryPhases,
  focusModeStorageSeed
} from './focus-mode/scenario-spec.mjs'

export function buildFocusModeIdle() {
  const { bots, items, edges } = buildFocusModeData({ withRunning: false })
  return {
    ...scenarioBase(
      'focus-mode-idle',
      'Modo Foco — tudo ocioso (3 pendências + gaveta de repouso)',
      'Modo Foco ligado no tema claro com 0 bots rodando: 3 bots ociosos com itens abertos em linha compacta de 1 linha (sem Home (ociosa)/modelo repetidos), 6 bots em repouso na gaveta colapsada (pilha de mini-avatares + resumo) e interações reais de expansão/recolhimento de linha, gaveta e desligamento do Modo Foco; geometria e contraste em 420/520/560/920px.',
      NARROW_WIDTH,
      'light',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots,
      items,
      edges
    }),
    setup: {
      localStorage: focusModeStorageSeed()
    },
    focusModeAudit: true,
    geometryViewports: [420, 520, 560, 920],
    expectedBotIds: [...FOCUS_PENDING_BOT_IDS],
    checks: buildFocusModeInitialChecks(false),
    secondaryPhases: buildFocusModeSecondaryPhases(false, bots.length)
  }
}
