import { NARROW_WIDTH, createSnapshot, scenarioBase } from './shared.mjs'
import {
  buildFocusModeData,
  FOCUS_PENDING_BOT_IDS,
  FOCUS_RUNNING_BOT_ID
} from './focus-mode/fixture-data.mjs'
import {
  buildFocusModeInitialChecks,
  buildFocusModeRunningChecks,
  buildFocusModeSecondaryPhases,
  focusModeStorageSeed
} from './focus-mode/scenario-spec.mjs'

export function buildFocusModeRunning() {
  const { bots, items, edges } = buildFocusModeData({ withRunning: true })
  return {
    ...scenarioBase(
      'focus-mode-running',
      'Modo Foco — 1 bot rodando + interações',
      'Modo Foco ligado no tema escuro com 1 bot rodando em card completo (destaque sutil, checklist Tarefas vivo, worker com telemetria/progresso), 3 bots ociosos com pendência em linha compacta de 1 linha e 6 bots em repouso na gaveta colapsada; interações reais de expansão/recolhimento de linha, gaveta e desligamento do Modo Foco; geometria e contraste em 420/520/560/920px.',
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
    setup: {
      localStorage: focusModeStorageSeed(),
      clickAfterProbes: ['.thread[data-thread-key="ctx_ui203_vega_w1"] .metrics-dd-btn']
    },
    focusModeAudit: true,
    geometryViewports: [420, 520, 560, 920],
    expectedBotIds: [FOCUS_RUNNING_BOT_ID, ...FOCUS_PENDING_BOT_IDS],
    checks: [...buildFocusModeInitialChecks(true), ...buildFocusModeRunningChecks()],
    secondaryPhases: buildFocusModeSecondaryPhases(true, bots.length)
  }
}
