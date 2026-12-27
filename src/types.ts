// Contratos do snapshot que o worker agrega e envia aos painéis.
// Tudo aqui é JSON puro: nenhuma instância de classe, nenhum Date, nenhuma função.
// Barrel dos submódulos em `./types/`; preserva 100% dos exports de tipos.

export type {
  AgentEngine, ModelStatus, TaskStatus, FlowStage, BotLiveState, WorkerState,
  WorkerAttentionKind, HostKind, TokenUsageSummary, TokenRound, CompactRoundTuple, TokenRoundSeries,
  CostPricingStatus, ProviderTokenCostSlice, ItemCostBreakdown,
  DispatchTimingStatus, DispatchUsage, DelegatedSessionUsage, ItemPrincipalUsage, ItemUsage, LocalDispatchUsageRecord,
  LocalItemUsageRecord, SessionModelInfo, ActivityFeedCategory, ActivityFeedEventKind, ActivityFeedOutcome, ActivityFeedEvent,
  WorkerToolLogStatus, WorkerToolLogEntry, WorkerToolLogState, TaskChecklistStepStatus, TaskChecklistSource, TaskChecklistStep,
  SessionTaskChecklist, LocalUsageSnapshot, ExecutionKind, AvatarSource, WorkerChild, WorkerExecution,
  BotChatRef, RecentNonHomeChat, BotNode
} from './types/bots-sessions-telemetry'

export type {
  TimelineNodeKind, TimelineTone, ItemTimelineNode, TaskFlowItem, FlowEdge, FlowSummary,
  DoneHistoryWindow, DoneHistoryOutcome, DoneHistoryItem, DoneHistoryResult, PrCiFilter, ItemInsightBotIdentity,
  ItemInsightsInput, ItemInsightWorker, ItemInsightStage, ItemInsightPrescribedSkill, ItemInsightReadSkill, ItemInsightSkillComparison,
  ItemInsightReaderKind, ItemInsightReaderRef, ItemInsightLongRead, ItemInsightTimeBucket, ItemInsightPendingPhase, ItemInsightTime, ItemInsightSkills, ItemInsightTriage,
  ItemInsightWorkers, ItemInsightHandoff, ItemInsightFlow, ItemInsightResolvedPr, ItemInsightTaskGroup, ItemInsights
} from './types/items-flow-insights'

export type {
  SystemMetricsSnapshot, MemoryDiagnosticsParsed, MemoryDiagnosticsHost, MemoryDiagnosticsSide, MemoryDiagnosticsResult, DegradationSourceInfo,
  SnapshotDegradation, PanelLanguageSetting, PairedServerSummary, CockpitThresholds, AlertsSnoozeState, TelemetryAlertsState,
  TelemetrySnapshot, BotFsRecord, BotMeta, RawItemPrLink, RawItemLink, RawItemQuestion,
  RawItem, RawWorker, RawWorktreeAgent, RawWorktreeStatus, RawWorktree, BotSessionRef,
  RawBotChat, RawAgentInfo, WorkerShowInfo, LocalOverlay, BuildInput, OpenBotInput,
  OpenWorkspaceInput, OpenActionResult, TerminalPeekInput, TerminalPeekResult, TerminalFocusInput, TerminalFocusResult,
  WorkerReportInput, WorkerReportDetails, RoundToolStatus, RoundToolDetail, RoundDetailsRequest, RoundDetailsResponse,
  ActivityDetailRequest, ActivityDetailResponse, ItemDetailsRequest, ItemDetailsPayload, ItemDetailsResponse, BotStaticAssetEntry,
  CompactSessionBotsPayload, BotStaticAssetsPayload
} from './types/snapshot-protocol-config'
