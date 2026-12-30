export {
  DRAWER_MID_WIDTH,
  NARROW_WIDTH,
  NOW_ISO,
  NOW_MS,
  SNAPSHOT_BYTE_LIMIT,
  WIDE_WIDTH
} from './ui-audit-fixtures/shared.mjs'
import { buildCleanHomeIdle } from './ui-audit-fixtures/clean-home-idle.mjs'
import { buildWorkerPlusChatRunning } from './ui-audit-fixtures/worker-plus-chat-running.mjs'
import { buildParallelChatRunning } from './ui-audit-fixtures/parallel-chat-running.mjs'
import { buildHomeActiveWithChart } from './ui-audit-fixtures/home-active-with-chart.mjs'
import { buildNarrowVsWide } from './ui-audit-fixtures/narrow-vs-wide.mjs'
import { buildLightThemeAndEn } from './ui-audit-fixtures/light-theme-and-en.mjs'
import { buildDrawerItemInsights } from './ui-audit-fixtures/drawer-item-insights.mjs'
import { buildBotCardVisibility } from './ui-audit-fixtures/bot-card-visibility.mjs'
import { buildFocusModeIdle } from './ui-audit-fixtures/focus-mode-idle.mjs'
import { buildFocusModeRunning } from './ui-audit-fixtures/focus-mode-running.mjs'

export function loadScenarios() {
  return [
    buildCleanHomeIdle(),
    buildWorkerPlusChatRunning(),
    buildParallelChatRunning(),
    buildHomeActiveWithChart(),
    buildNarrowVsWide(),
    buildLightThemeAndEn(),
    buildDrawerItemInsights(),
    buildBotCardVisibility(),
    buildFocusModeIdle(),
    buildFocusModeRunning()
  ]
}
