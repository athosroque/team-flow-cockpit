export {
  BATTERY_IDS,
  BATTERY_LABELS,
  PRODUCTION_PT_LEAK_TERMS,
  SECONDARY_PT_TERMS,
  CLICKABLE_CURSOR_SELECTORS,
  STATIC_CONTROL_SELECTORS,
  DASHED_BORDER_SELECTORS,
  HOST_FILTER_TOOLBAR_SELECTORS,
  HOST_FILTER_GEOMETRY_VIEWPORTS,
  TOPBAR_GEOMETRY_SELECTORS,
  TOPBAR_GEOMETRY_VIEWPORTS,
  TOPBAR_SINGLE_LINE_MIN_VIEWPORT,
  TOPBAR_SINGLE_LINE_MAX_HEIGHT_PX,
  TOPBAR_SINGLE_LINE_TOP_TOLERANCE_PX,
  TOPBAR_SINGLE_LINE_CENTER_TOLERANCE_PX,
  S5_COMPACT_BYTE_LIMIT,
  BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS,
  CLEAN_TREE_GEOMETRY_SELECTORS,
  BOT_CARD_VISIBILITY_GEOMETRY_VIEWPORTS,
  GANTT_INSPECTOR_GEOMETRY_VIEWPORTS,
  GANTT_NARROW_BAR_PCT,
  PARTICIPANT_ARROW_GEOMETRY_MIN_COUNT,
  INSIGHTS_TIME_SUM_TOLERANCE_PCT,
  PRODUCTION_WARNING_CODES,
  utf8ByteLength,
  evaluateSnapshotCompact,
  formatBrtDateTime,
  findTermMatches,
  countOccurrences,
  normalizeNoteText,
  notesEquivalent,
  findSiblingCollisions,
  evaluateI18nPayload,
  summarizeBatteries
} from './ui-audit-checks/shared.mjs'
export { evaluateAntiDuplication } from './ui-audit-checks/anti-duplication.mjs'
export { getClickProbes, getRoundDetailProbes } from './ui-audit-checks/click-probes.mjs'
export { evaluateClickContract } from './ui-audit-checks/click-contract.mjs'
export { evaluateCssGeometry } from './ui-audit-checks/css-geometry.mjs'
export { evaluateHostFilterGeometry, evaluateTopBarGeometry, evaluateBotCardVisibilityGeometry } from './ui-audit-checks/geometry-views.mjs'
export {
  FOCUS_MODE_CONTRAST_MIN,
  FOCUS_MODE_CONTRAST_SELECTORS,
  FOCUS_MODE_GEOMETRY_VIEWPORTS,
  FOCUS_MODE_PENDING_ROW_MAX_HEIGHT_PX,
  FOCUS_MODE_REQUIRED_GEOMETRY_SELECTORS,
  contrastRatio,
  evaluateFocusModeGeometry,
  parseCssColor,
  relativeLuminance
} from './ui-audit-checks/focus-mode.mjs'
