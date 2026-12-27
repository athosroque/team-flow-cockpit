// Funções puras que reconciliam bots, itens e workers num snapshot determinístico.
// Nada aqui toca o sistema de arquivos, o CLI ou o host: é tudo entrada -> saída JSON.
// Barrel da implementação modular em `./graph-builder/`; preserva todos os exports públicos.

export { MAX_TASK_CHECKLIST_BLOCK_BYTES } from './session-tasks'

export {
  ATTENTION_LABEL,
  ageBand,
  classifyWorkerAttention,
  cleanDecorativeTitle,
  engineLabel,
  formatAgeCompact,
  formatBrasiliaDateTime,
  formatPrLabel,
  formatUtcTimesToBrasilia,
  hostKindOf,
  hostLabelOf,
  humanizeFailureReason,
  isRedundantNextStep,
  itemCompositeKey,
  isStaleOutput,
  isValidTimestampMs,
  lastWorkspaceWorkerIndices,
  normalizeComparableText,
  normalizeStatusKey,
  planTimelineRows,
  questionPreviewText,
  extractRawQuestionText,
  prLabelForItem,
  prStateLabel,
  prStateTone,
  stageLongLabel,
  stageShortLabel,
  summarizeReason,
  taskStatusLabel,
  taskStatusPillLabel,
  translatePrChecks,
  workerStateLabel,
  workerStateTone
} from './view-helpers'

export type {
  PrLabelInput,
  TimelineCollapsedRun,
  TimelinePlanRow,
  WorkerAttention,
  WorkerAttentionSignal
} from './view-helpers'

export { MAX_FULL_FIELD_CHARS, modelChatForBot, chatMatchesBotProvider, modelChatForBotProvider, selectBotChats } from './graph-builder/chat-model'
export { isActiveWorker, resolveHostDisplay } from './graph-builder/worker-live'
export { extractPrInfo, normalizeFlowStage, deriveStage, deriveStatus, deriveProgress, deriveNextStep, deriveItemOrigin, sortItems } from './graph-builder/items-flow'
export { buildItemTimeline, summarize } from './graph-builder/timeline'
export { MAX_SESSION_BOTS, SESSION_BOT_TTL_MS, buildSessionBotMap, utf8ByteLength, taskChecklistBlockBytes, enforceTaskChecklistBudget, MAX_SNAPSHOT_BYTES, SAFE_SNAPSHOT_BYTES } from './graph-builder/snapshot-budget'
export { extractWireSnapshotAndColdStores, readActivityDetailResponse, readItemDetailsResponse, compactSnapshotToByteBudget } from './graph-builder/snapshot-wire'
export { buildSnapshot } from './graph-builder/snapshot-build'

export type { BotChatSelection } from './graph-builder/chat-model'
export type { HostDisplay } from './graph-builder/worker-live'
export type { ItemContext, PrInfo, DeriveStageSignals, DeriveStageOptions, NextStepContext, ItemOrigin, ItemTimeline } from './graph-builder/items-flow'
export type { ResolvedWorkspace, TimelineBuildInput } from './graph-builder/timeline'
export type { SnapshotBudgetResult } from './graph-builder/snapshot-budget'
export type { SnapshotColdStores } from './graph-builder/snapshot-wire'
