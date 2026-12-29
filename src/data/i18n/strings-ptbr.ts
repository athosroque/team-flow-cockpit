export type PanelLocale = 'pt-BR' | 'en'

export interface PanelStrings {
  locale: PanelLocale
  ownerDefault: string
  ownerDefaultCap: string
  chipYou: string
  chipActive: string
  chipWaiting: string
  filtersButton: string
  filtersDrawerLabel: string
  filtersDrawerTitleOpen: string
  filtersDrawerTitleClosed: string
  filtersDrawerTitleActive: string
  esteiraDrawerLabel: string
  esteiraDrawerTitleOpen: string
  esteiraDrawerTitleClosed: string
  esteiraDrawerCount: (count: number) => string
  drawersGroupLabel: string
  refreshTitle: string
  stateLabel: string
  engineLabel: string
  allLabel: string
  activePlural: string
  reviewLabel: string
  nonIdleLabel: string
  blockedShort: string
  pipelineTitle: string
  openCountSuffix: string
  colStatus: string
  colItem: string
  colOwner: string
  colLink: string
  colAge: string
  emptyFilterItems: string
  emptyBeltActive: (count: number) => string
  emptyBeltBacklog: (count: number) => string
  openBacklogShortcut: (count: number) => string
  expandColumns: string
  collapseEmptyBelt: string
  hideChart: string
  humanGatePrefix: string
  humanActionBadge: string
  nextStepPrefix: string
  botsTitle: string
  botsVisibleOf: (visible: number, total: number, openItems: number) => string
  orderActivity: string
  orderManual: string
  resetOrder: string
  hostFilterGroupLabel: string
  hostFilterAllTitle: string
  hostFilterLocalTitle: string
  hostFilterSshTitle: string
  hostFilterEnvTitle: (label: string) => string
  emptyFilterBots: string
  showAllBots: string
  clearFilters: string
  focusToggleOff: string
  focusToggleOn: string
  focusToggleTitle: string
  focusSummaryRunning: (count: number) => string
  focusSummaryPending: (count: number) => string
  focusSummaryResting: (count: number) => string
  focusSummaryEmpty: string
  focusRestCount: (count: number) => string
  focusRestMore: (count: number) => string
  focusRestShow: string
  focusRestHide: string
  focusRestDrawerAria: string
  focusEmptyNoActive: string
  focusItemCount: (count: number) => string
  focusPendingExpandTitle: string
  focusPendingCollapseLabel: string
  focusPendingCollapseTitle: string
  // Empty state onboarding (0 bots)
  emptyTitle: string
  emptySubtitle: string
  emptyStep1Title: string
  emptyStep1Desc: string
  emptyStep1Copy: string
  emptyStep2Title: string
  emptyStep2DescPaired: string
  emptyStep2DescReload: string
  emptyStep2Activate: (name: string) => string
  emptyStep2Reload: string
  emptyPairedActivated: (name: string) => string
  emptyPairedFailed: (reason: string) => string
  copiedToast: string
  exportMd: string
  exportMdTitle: string
  terminalLabel: string
  terminalPeekTitle: string
  dossierExported: string
  terminalFocusFailed: (reason: string) => string
  mailRequestLabel: string
  mailWorkerReturnLabel: string
  mailWorkerReturnTitle: string
  // Fase 3 — aba de itens e histórico de finalizados
  tabActive: string
  tabCompleted: string
  historyLoading: string
  historyEmpty: string
  historyError: (reason: string) => string
  historyTruncated: string
  refreshButton: string
  closeNoteLabel: string
  statusDone: string
  statusCancelled: string
  // Fase 3 — janelas e desfechos do histórico
  historyWindow12h: string
  historyWindow24h: string
  historyWindow7d: string
  historyWindowGroup: string
  historyOutcomeAll: string
  historyOutcomeDone: string
  historyOutcomeCancelled: string
  doneDurationTitle: string
  drawerMetaLabel: string
  drawerTimeLabel: string
  drawerTokensLabel: string
  drawerTokensTitle: string
  drawerPrLabel: string
  drawerParticipantsLabel: string
  drawerTimeCardLabel: string
  drawerTokensCardLabel: string
  drawerStagesCardLabel: string
  drawerRunningStatus: (bot: string) => string
  drawerTelemetryLive: string
  drawerTelemetryPartial: string
  drawerTelemetryLiveTitle: string
  drawerTelemetryPartialTitle: string
  drawerPrPending: string
  drawerFooterClosed: string
  drawerFooterDone: string
  drawerCopySummary: string
  drawerWorkerActive: (count: number) => string
  drawerStageOf: (index: number, total: number) => string
  drawerCriteriaCount: (count: number) => string
  drawerStageStepperLabel: string
  drawerStageOpen: string
  drawerStageExecution: string
  drawerStageReview: string
  drawerStageDone: string
  stepStateDone: string
  stepStateCurrent: string
  stepStatePending: string
  participantRoleOwner: string
  participantRoleExecutor: string
  participantRoleValidator: string
  participantRoleParticipant: string
  prCiApproved: string
  prChecksPassed: string
  prChecksFailed: string
  prChecksPending: string
  prChecksQueued: string
  prChecksRunning: string
  prChecksCancelled: string
  prChecksSkipped: string
  prChecksNeutral: string
  // Fase 3 — filtros PR / CI
  prCiGroup: string
  prCiFailing: string
  prCiReady: string
  prCiPending: string
  prCiNone: string
  openChecks: string
  // Fase 3 — alertas desktop opt-in
  alertsSnooze30m: string
  alertsResume: string
  alertsSnoozed: string
  notifyWorkerFailureTitle: string
  notifyWorkerFailureBody: (worker: string) => string
  notifyStaleWorkerTitle: string
  notifyStaleWorkerBody: (worker: string) => string
  tasksTitle: string
  tasksExpand: string
  tasksCollapse: string
  tasksMoreSteps: (count: number) => string
  tasksSummaryOnlyHint: string
  botCardHomeActive: string
  botCardChatActive: string
  botCardHandoffActive: string
  botCardWorkerTag: string
  botCardWorkerActive: (count: number) => string
  botCardChatStatus: (elapsed: string) => string
  botCardWorkerStatus: (elapsed: string) => string
  botCardHomeIdleWithAge: (age: string) => string
  botCardHomeIdleFallback: string
  botCardHomeScopePrefix: string
  botCardHomeIdleCollapsed: string
  botCardRoundsCount: (count: number) => string
  botCardRecentPrefix: string
  botCardRecentUntitledChat: string
  botCardTasksCount: (countText: string) => string
  botCardAgeNow: string
  botCardAgeAgo: (age: string) => string
  botCardDelegationBannerPrefix: string
  botCardDelegationWorkerPill: (count: number) => string
  botCardDelegationChatPill: string
  botCardDelegationPillAria: (summary: string) => string
  botCardDelegationPillMultiple: (count: number) => string
  botCardDelegationPillWorkerShort: (count: number) => string
  botCardDelegationPillChatShort: string
  botCardDelegationElapsedTitle: (since: string, workers: number) => string
  botCardDelegationEntryElapsedTitle: (since: string, workers: number) => string
  botCardDelegationTotalWord: string
  botCardDelegationCountShort: (count: number) => string
  chatParentElapsedTitle: (since: string) => string
  botCardHandoffChatLabel: string
  chatParentTagChat: string
  chatSessionDetailsLabel: string
  chatSessionReturnLabel: string
  chatParentOriginTooltip: (sender: string) => string
  chatParentBotTooltip: string
  chatParentTimeNow: string
  chatParentTimeAgo: (age: string) => string
  chatParentTimeNoActivity: string
  chatParentCollapseToggleTitle: (expanded: boolean) => string
  chatParentWorkersShort: (count: number) => string
  chatParentDoneWavesSummary: (count: number, preview?: string) => string
  chatParentDoneWavesShow: string
  chatParentDoneWavesHide: (count: number) => string
  chatParentDoneWavesCollapse: string
  // Item #143 — Insights do Drawer (sob demanda)
  insightsSectionTitle: string
  insightsLoading: string
  insightsEmpty: string
  insightsWorkersTitle: (count: number) => string
  insightsHighContextPill: (count: number) => string
  insightsHighContextTitle: (count: number) => string
  insightsWorkersEmpty: string
  insightsModelTitle: (model: string) => string
  insightsCtxPeakTitle: (tokens: string) => string
  insightsDurationTitle: string
  insightsTriageTitle: string
  insightsProfileBadge: (profile: string) => string
  insightsProfileTitle: string
  insightsScoutBadge: (value: string) => string
  insightsScoutUsed: string
  insightsScoutSkipped: string
  insightsScoutUnknown: string
  insightsStrategyLine: (text: string) => string
  insightsTriageNotFound: string
  insightsStageIndex: (index: number) => string
  insightsNoStages: string
  insightsSkillsTitle: string
  insightsSkillRead: string
  insightsSkillUnread: string
  insightsSkillExtra: string
  insightsReadCountTitle: (count: number) => string
  insightsBadgeTruncated: string
  insightsBadgePartial: string
  insightsLongReadsTitle: string
  insightsLongReadTruncated: string
  insightsSkillsEmpty: string
  insightsUnavailableAntigravity: string
  insightsUnavailableOpencodeDb: string
  insightsTimeTitle: string
  insightsTimeBarLabel: string
  insightsBucketWorkers: string
  insightsBucketValidator: string
  insightsBucketCi: string
  insightsBucketCoordination: string
  insightsTimeNoData: string
  insightsOverlapNote: string
  insightsAuditTimeBreakdown: (elapsed: string, active: string) => string
  drawerFlowLabel: string
  drawerFlowOwner: string
  drawerFlowExecutor: string
  drawerDoneTitle: string
  drawerNextStepTitle: string
  drawerExpand: string
  drawerCollapse: string
  drawerOpenChat: string
  executionsTitle: string
  execGraphView: string
  execListView: string
  execViewLabel: string
  execGraphAria: (count: number) => string
  execLegendLabel: string
  execLegendRoot: string
  execLegendHandoff: string
  execLegendOk: string
  execLegendWarn: string
  execLegendIdle: string
  execInspectorTitle: string
  execKindWorker: string
  execKindRoot: string
  execKindHandoff: string
  execKindValidator: string
  execKindAuditor: string
  execRoleCoordinator: string
  execRoleExecutor: string
  execRoleValidator: string
  execRoleAuditor: string
  execCtxNeutral: string
  execValidationSession: string
  execAuditSession: string
  execGraphEmpty: string
  execChainTitle: string
  execChainAria: (count: number) => string
  execGanttTitle: string
  execGanttAria: (count: number) => string
  execGanttAxisLabel: string
  execGanttPreviousPhase: string
  execGanttFollowingPhase: string
  execGanttPause: (duration: string) => string
  execGanttWindowTitle: (window: string) => string
  execGanttPeakContext: string
  execGanttCacheHit: string
  execGanttNow: string
  execGanttRounds: (count: number) => string
  roundToolsLoading: (round: number) => string
  roundToolsTitle: (round: number, count: number) => string
  roundToolsEmpty: string
  roundToolsError: (reason: string) => string
  roundToolsClose: string
  roundToolsOpenHint: (round: number) => string
  activityDetailLoading: string
  insightsAuditTitle: string
  insightsAuditStages: (count: number) => string
  insightsAuditSkills: (count: number) => string
  insightsAuditLongReads: (count: number) => string
  insightsAuditTime: (duration: string) => string
  insightsSlicingDetected: (stages: number, workers: number) => string
  insightsBucketInProgress: string
  insightsTimePending: (labels: string) => string
  // Item 189 — Tokens & Custo (real, estimado, sem tarifa oficial e Home excluída)
  tokensNoLocalTokensTitle: string
  tokensCostUnpriced: string
  tokensCostActualTag: string
  tokensCostEstimatedTag: string
  tokensCostProviderOther: string
  tokensCostProviderUnpriced: (provider: string) => string
  tokensCostCoverageNote: (pct: number) => string
  tokensCostCoverageCard: (pricedPct: number, unpricedPct: number) => string
  tokensCostReportedTooltip: (provider: string, coveragePct: number | null) => string
  tokensCostEstimatedTooltip: (provider: string, coveragePct: number | null) => string
  tokensCostReportedLine: (provider: string, cost: string) => string
  tokensCostEstimatedLine: (provider: string, cost: string) => string
  tokensCostFallbackReportedLine: (cost: string) => string
  tokensCostUnpricedLine: (provider: string, models: string) => string
  tokensBreakdownLine: (
    input: string,
    output: string,
    cacheRead: string,
    cacheWrite: string,
    reasoning: string
  ) => string
  tokensProviderTokensLabel: (provider: string, breakdown: string) => string
  tokensReasoningLabel: (count: string) => string
  tokensReasoningTooltip: string
  tokensCacheReadLabel: (count: string) => string
  tokensCacheWrittenNote: (count: string) => string
  tokensSharedHomeExcludedShort: string
  tokensSharedHomeExcludedEmpty: string
  tokensSharedHomeExcludedTooltip: string
  tokensAntigravityMissingFieldsNote: (fields: string) => string
  tokensTooltipPrincipalChat: (chatId: string) => string
  tokensTooltipPrincipalTokens: (inline: string) => string
  tokensTooltipHandoffCount: (count: number) => string
  principalSharedHomeExcluded: string
  principalNoTokensTitle: string
  execInspectorHintOpen: string
  execInspectorHintOpenState: string
  execInspectorClose: string
  execInspectorCloseAria: string
  insightsKpiSlicingLabel: string
  insightsKpiSlicingValue: (stages: number, workers: number) => string
  insightsKpiWavesValue: (waves: number, workers: number) => string
  insightsTimeWorkersWallEffort: (wall: string, effort: string) => string
  insightsKpiManifestoApplied: string
  insightsKpiNoManifesto: string
  insightsManifestoDetails: (count: number) => string
  insightsKpiSkillsLabel: string
  insightsKpiSkillsReadValue: (read: number, total: number) => string
  insightsKpiSkillsExtraValue: (count: number) => string
  insightsKpiSkillsPrescribedNone: string
  insightsKpiSkillsAdherence: (pct: number, readers: number) => string
  insightsKpiSkillsSurgicalSpec: string
  insightsKpiFilesLabel: string
  insightsKpiFilesTruncated: (count: number) => string
  insightsKpiLongReadsSub: (count: number) => string
  insightsKpiCutNote: string
  insightsTimeEffectiveNote: string
  insightsTimeWaitingLabel: string
  insightsSkillsSubNote: string
  insightsReaderOpenTitle: (label: string) => string
  insightsLongStatusTruncated: string
  insightsLongStatusOk: string
}

export const PT_BR: PanelStrings = {
  locale: 'pt-BR',
  ownerDefault: 'você',
  ownerDefaultCap: 'Você',
  chipYou: 'Você',
  chipActive: 'Ativo',
  chipWaiting: 'Espera',
  filtersButton: 'Filtros',
  filtersDrawerLabel: '⚙ Filtros',
  filtersDrawerTitleOpen: 'Recolher filtros',
  filtersDrawerTitleClosed: 'Abrir filtros',
  filtersDrawerTitleActive: 'Filtros ativos — abrir para ajustar',
  esteiraDrawerLabel: '📋 Esteira',
  esteiraDrawerTitleOpen: 'Recolher esteira',
  esteiraDrawerTitleClosed: 'Abrir esteira',
  esteiraDrawerCount: (count) => (count === 1 ? '1 ativo' : `${count} ativos`),
  drawersGroupLabel: 'Filtros e esteira',
  refreshTitle: 'Atualizar agora',
  stateLabel: 'Estado',
  engineLabel: 'Motor',
  allLabel: 'Todos',
  activePlural: 'Ativos',
  reviewLabel: 'Revisão',
  nonIdleLabel: 'Não ociosos',
  blockedShort: 'Bloq.',
  pipelineTitle: 'Itens ativos na esteira',
  openCountSuffix: 'aberto(s)',
  colStatus: 'Status',
  colItem: 'Item',
  colOwner: 'Dono',
  colLink: 'Vínculo',
  colAge: 'Aberto há',
  emptyFilterItems: 'Sem itens no filtro atual.',
  emptyBeltActive: (count) => `${count} aberto(s) em Ativos · Sem itens no filtro atual.`,
  emptyBeltBacklog: (count) => `${count} no backlog · Sem itens no filtro atual.`,
  openBacklogShortcut: (count) => `Abrir Backlog (${count}) →`,
  expandColumns: 'Expandir colunas',
  collapseEmptyBelt: 'Recolher faixa vazia',
  hideChart: 'Ocultar gráfico',
  humanGatePrefix: 'Pendências que dependem de',
  humanActionBadge: 'Ação humana',
  nextStepPrefix: 'Próximo passo:',
  botsTitle: 'Bots do time',
  botsVisibleOf: (visible, total, openItems) =>
    `${visible} de ${total} visíveis · ${openItems} itens abertos`,
  orderActivity: 'Por atividade',
  orderManual: 'Manual',
  resetOrder: 'Resetar',
  hostFilterGroupLabel: 'Filtrar bots por host ou ambiente',
  hostFilterAllTitle: 'Mostrar todos os ambientes',
  hostFilterLocalTitle: 'Mostrar apenas bots do host local',
  hostFilterSshTitle: 'Mostrar apenas bots remotos via SSH',
  hostFilterEnvTitle: (label) => `Filtrar por ambiente ${label}`,
  emptyFilterBots: 'Nenhum bot corresponde ao filtro atual.',
  showAllBots: 'Mostrar todos os bots',
  clearFilters: 'Limpar filtros',
  focusToggleOff: 'Modo Foco',
  focusToggleOn: 'Modo Foco · Ativos + Itens',
  focusToggleTitle:
    'Modo Foco (Ativos + Itens): mostra bots rodando, com pendência, erro, bloqueio ou Needs you; os demais ficam na gaveta de repouso',
  focusSummaryRunning: (count) => `${count} rodando`,
  focusSummaryPending: (count) => `${count} com pendência`,
  focusSummaryResting: (count) => `${count} em repouso`,
  focusSummaryEmpty: '0 bots',
  focusRestCount: (count) => (count === 1 ? '1 bot em repouso' : `${count} bots em repouso`),
  focusRestMore: (count) => `e +${count}`,
  focusRestShow: 'Mostrar ▾',
  focusRestHide: 'Ocultar ▴',
  focusRestDrawerAria: 'Mostrar ou ocultar bots em repouso',
  focusEmptyNoActive: 'Nenhum bot rodando ou com pendência no momento.',
  focusItemCount: (count) => (count === 1 ? '1 item' : `${count} itens`),
  focusPendingExpandTitle: 'Expandir bot para card completo',
  focusPendingCollapseLabel: 'Recolher ▴',
  focusPendingCollapseTitle: 'Recolher para linha compacta',
  emptyTitle: 'Nenhum bot encontrado neste ambiente',
  emptySubtitle:
    'Comece criando um bot Team Lead inicial ou ative um servidor pareado.',
  emptyStep1Title: '1. Criar seu 1º bot padrão (Starter Team Lead)',
  emptyStep1Desc:
    'Um coordenador portátil que organiza itens, mantém critérios claros e propõe bots especialistas sob demanda.',
  emptyStep1Copy: 'Copiar comando orca bot create',
  emptyStep2Title: '2. Servidor pareado ou recarregar',
  emptyStep2DescPaired:
    'Servidores pareados ficam desligados por padrão (opt-in). Ative um abaixo para listar bots remotos:',
  emptyStep2DescReload:
    'Acabou de criar um bot ou configurar o Orca? Recarregue para descobrir os bots locais.',
  emptyStep2Activate: (name) => `Ativar ${name}`,
  emptyStep2Reload: 'Recarregar agora',
  emptyPairedActivated: (name) => `Servidor pareado "${name}" ativado. Recarregando…`,
  emptyPairedFailed: (reason) => `Não foi possível ativar o servidor pareado: ${reason}`,
  copiedToast: 'Comando copiado.',
  exportMd: 'Exportar MD',
  exportMdTitle: 'Exportar dossiê do item em Markdown',
  terminalLabel: 'Terminal',
  terminalPeekTitle: 'Ver saída do terminal ao vivo',
  dossierExported: 'Dossiê exportado.',
  terminalFocusFailed: (reason) => `Não foi possível focar o terminal: ${reason}`,
  mailRequestLabel: 'Pedido',
  mailWorkerReturnLabel: 'Retorno',
  mailWorkerReturnTitle: 'Retorno de worker',
  tabActive: 'Ativos',
  tabCompleted: 'Finalizados',
  historyLoading: 'Carregando finalizados…',
  historyEmpty: 'Nenhum item finalizado nesta janela.',
  historyError: (reason) => `Não foi possível carregar finalizados: ${reason}`,
  historyTruncated: 'Lista truncada — refine a janela para ver mais itens.',
  refreshButton: 'Atualizar',
  closeNoteLabel: 'Nota de fechamento',
  statusDone: 'Concluído',
  statusCancelled: 'Cancelado',
  historyWindow12h: '12h',
  historyWindow24h: '24h',
  historyWindow7d: '7d',
  historyWindowGroup: 'Janela de tempo',
  historyOutcomeAll: 'Todos',
  historyOutcomeDone: 'Concluídos',
  historyOutcomeCancelled: 'Cancelados',
  doneDurationTitle: 'Duração total do item',
  drawerMetaLabel: 'Metadados do item',
  drawerTimeLabel: 'Tempo total',
  drawerTokensLabel: 'Tokens do item',
  drawerTokensTitle: 'Tokens consolidados do item',
  drawerPrLabel: 'Pull Request & CI',
  drawerParticipantsLabel: 'Bots participantes',
  drawerTimeCardLabel: 'Tempo em execução',
  drawerTokensCardLabel: 'Tokens & Custo',
  drawerStagesCardLabel: 'Estágios & PR',
  drawerRunningStatus: (bot) => `● Em execução · ${bot}`,
  drawerTelemetryLive: 'ao vivo',
  drawerTelemetryPartial: 'parcial',
  drawerTelemetryLiveTitle: 'Telemetria ao vivo',
  drawerTelemetryPartialTitle: 'Telemetria incompleta: inclui trecho sem leitura completa',
  drawerPrPending: 'PR pendente',
  drawerFooterClosed: 'Fechado',
  drawerFooterDone: 'Concluído',
  drawerCopySummary: 'Copiar resumo',
  drawerWorkerActive: (count) => (count === 1 ? '1 worker ativo' : `${count} workers ativos`),
  drawerStageOf: (index, total) => `Estágio ${index} / ${total}`,
  drawerCriteriaCount: (count) => (count === 1 ? '1 critério' : `${count} critérios`),
  drawerStageStepperLabel: 'Estágio do item',
  drawerStageOpen: '1·Aberto',
  drawerStageExecution: '2·Execução',
  drawerStageReview: '3·Revisão',
  drawerStageDone: '4·Concluído',
  stepStateDone: 'concluído',
  stepStateCurrent: 'atual',
  stepStatePending: 'pendente',
  participantRoleOwner: 'dono',
  participantRoleExecutor: 'executor',
  participantRoleValidator: 'validador',
  participantRoleParticipant: 'participante',
  prCiApproved: 'CI aprovado',
  prChecksPassed: 'aprovados',
  prChecksFailed: 'falharam',
  prChecksPending: 'pendentes',
  prChecksQueued: 'na fila',
  prChecksRunning: 'em andamento',
  prChecksCancelled: 'cancelados',
  prChecksSkipped: 'ignorados',
  prChecksNeutral: 'neutros',
  prCiGroup: 'PR / CI',
  prCiFailing: 'CI falhando',
  prCiReady: 'Pronto p/ merge',
  prCiPending: 'CI rodando',
  prCiNone: 'Sem PR',
  openChecks: 'Abrir Checks ↗',
  alertsSnooze30m: 'Silenciar 30m',
  alertsResume: 'Reativar alertas',
  alertsSnoozed: 'Alertas silenciados',
  notifyWorkerFailureTitle: 'Worker falhou ou bloqueou permissão',
  notifyWorkerFailureBody: (worker) =>
    `O worker ${worker} entrou em falha real ou bloqueio de permissão.`,
  notifyStaleWorkerTitle: 'Worker travado sem saída',
  notifyStaleWorkerBody: (worker) => `O worker ${worker} está sem saída acima do limiar.`,
  tasksTitle: 'Tarefas',
  tasksExpand: 'Expandir tarefas',
  tasksCollapse: 'Recolher tarefas',
  tasksMoreSteps: (count) => `+${count} etapas`,
  tasksSummaryOnlyHint: 'Resumo compactado pelo orçamento do snapshot',
  botCardHomeActive: '● Home ativa',
  botCardChatActive: '● Novo chat ativo',
  botCardHandoffActive: '● Handoff ativo',
  botCardWorkerTag: '⚡ WORKER',
  botCardWorkerActive: (count) =>
    count === 1 ? '⚡ 1 worker ativo' : `⚡ ${count} workers ativos`,
  botCardChatStatus: (elapsed) => (elapsed ? `● ativo · ${elapsed}` : '● ativo'),
  botCardWorkerStatus: (elapsed) => (elapsed ? `● rodando · ${elapsed}` : '● rodando'),
  botCardHomeIdleWithAge: (age) => `Home · há ${age} (inativa)`,
  botCardHomeIdleFallback: 'Home (inativa)',
  botCardHomeScopePrefix: 'Home',
  botCardHomeIdleCollapsed: 'Home (ociosa)',
  botCardRoundsCount: (count) => (count === 1 ? '1 rodada' : `${count} rodadas`),
  botCardRecentPrefix: 'Recente:',
  botCardRecentUntitledChat: 'Chat sem título',
  botCardTasksCount: (countText) => `Tarefas ${countText}`,
  botCardAgeNow: 'Agora',
  botCardAgeAgo: (age) => `Há ${age}`,
  botCardDelegationBannerPrefix: 'Em execução via',
  botCardDelegationWorkerPill: (count) =>
    count === 1 ? '⚡ 1 worker' : `⚡ ${count} workers`,
  botCardDelegationChatPill: '💬 chat ativo',
  botCardDelegationPillAria: (summary) => `Delegação ativa: ${summary}`,
  botCardDelegationPillMultiple: (count) => (count === 1 ? '1 bot' : `${count} bots`),
  botCardDelegationPillWorkerShort: (count) => `⚡ ${count}w`,
  botCardDelegationPillChatShort: '💬',
  botCardDelegationElapsedTitle: (since, workers) =>
    `Tempo total em execução desde ${since}${workers > 0 ? ` (${workers} ${workers === 1 ? 'worker' : 'workers'})` : ''}`,
  botCardDelegationEntryElapsedTitle: (since, workers) =>
    `Tempo efetivo da delegação desde ${since}${workers > 0 ? ` (${workers} ${workers === 1 ? 'worker' : 'workers'})` : ''}`,
  botCardDelegationTotalWord: 'total',
  botCardDelegationCountShort: (count) => `${count} deleg.`,
  chatParentElapsedTitle: (since) => `Tempo total do handoff desde ${since}`,
  botCardHandoffChatLabel: 'Chat de handoff',
  chatParentTagChat: 'Chat',
  chatSessionDetailsLabel: 'Detalhes',
  chatSessionReturnLabel: 'Retorno',
  chatParentOriginTooltip: (sender) => `Abrir chat de origem: ${sender}`,
  chatParentBotTooltip: 'Abrir chat do bot',
  chatParentTimeNow: 'agora',
  chatParentTimeAgo: (age) => `há ${age}`,
  chatParentTimeNoActivity: 'sem atividade',
  chatParentCollapseToggleTitle: (expanded) =>
    expanded ? 'Recolher árvore do handoff' : 'Expandir árvore do handoff',
  chatParentWorkersShort: (count) => `⚡ ${count}w`,
  chatParentDoneWavesSummary: (count, preview) =>
    count === 1
      ? preview
        ? `1 onda concluída (${preview})`
        : '1 onda concluída'
      : `${count} ondas concluídas`,
  chatParentDoneWavesShow: 'Ver',
  chatParentDoneWavesHide: (count) =>
    count === 1 ? 'Ocultar onda concluída' : `Ocultar ${count} ondas concluídas`,
  chatParentDoneWavesCollapse: 'Recolher',
  insightsSectionTitle: 'Insights do item',
  insightsLoading: 'Carregando telemetria do item...',
  insightsEmpty: 'Sem telemetria detalhada registrada para este item',
  insightsWorkersTitle: (count) => `Workers acionados (${count})`,
  insightsHighContextPill: (count) => `⚠ ${count} > 300k`,
  insightsHighContextTitle: (count) => `${count} worker(s) com pico de contexto > 300k`,
  insightsWorkersEmpty: 'Nenhum worker registrado para este item',
  insightsModelTitle: (model) => `Modelo real: ${model}`,
  insightsCtxPeakTitle: (tokens) => `Pico de contexto: ${tokens}`,
  insightsDurationTitle: 'Duração do worker',
  insightsTriageTitle: 'Triagem / Fatiamento',
  insightsProfileBadge: (profile) => `Perfil ${profile}`,
  insightsProfileTitle: 'Perfil do Manifesto',
  insightsScoutBadge: (value) => `Scout: ${value}`,
  insightsScoutUsed: 'Usado',
  insightsScoutSkipped: 'Dispensado',
  insightsScoutUnknown: 'Não informado',
  insightsStrategyLine: (text) => `Estratégia: ${text}`,
  insightsTriageNotFound: 'Sem Manifesto de Divisão registrado',
  insightsStageIndex: (index) => `Estágio ${index}`,
  insightsNoStages: 'Sem estágios no manifesto',
  insightsSkillsTitle: 'Skills (Prescritas vs. Lidas)',
  insightsSkillRead: 'Lida',
  insightsSkillUnread: 'Não lida',
  insightsSkillExtra: 'Extra',
  insightsReadCountTitle: (count) => `Lida ${count} vezes`,
  insightsBadgeTruncated: 'Truncado',
  insightsBadgePartial: 'Parcial',
  insightsLongReadsTitle: 'Leituras longas',
  insightsLongReadTruncated: 'Truncado',
  insightsSkillsEmpty: 'Nenhuma skill ou leitura longa registrada',
  insightsUnavailableAntigravity: 'Skills do Antigravity indisponíveis — nenhuma leitura inferida.',
  insightsUnavailableOpencodeDb: 'Banco do OpenCode indisponível — leituras não verificadas.',
  insightsTimeTitle: 'Distribuição de tempo',
  insightsTimeBarLabel: 'Distribuição de tempo por categoria',
  insightsBucketWorkers: 'Workers concluídos',
  insightsBucketValidator: 'Validador',
  insightsBucketCi: 'CI',
  insightsBucketCoordination: 'Coordenação',
  insightsTimeNoData: '— sem dados',
  insightsOverlapNote: 'Sobreposições resolvidas por união de intervalos',
  insightsAuditTimeBreakdown: (elapsed, active) => `${elapsed} corridos (${active} em workers)`,
  drawerFlowLabel: 'Fluxo',
  drawerFlowOwner: 'Dono',
  drawerFlowExecutor: 'Executor',
  drawerDoneTitle: 'Pronto quando',
  drawerNextStepTitle: 'Próximo passo',
  drawerExpand: 'Expandir',
  drawerCollapse: 'Recolher',
  drawerOpenChat: 'Abrir chat ↗',
  executionsTitle: 'Execuções',
  execGraphView: 'Grafo',
  execListView: 'Lista',
  execViewLabel: 'Visão de execuções',
  execGraphAria: (count) => `Grafo de execuções: ${count} nó(s)`,
  execLegendLabel: 'Legenda de cores do grafo',
  execLegendRoot: 'Bot principal',
  execLegendHandoff: 'Handoff',
  execLegendOk: 'Saudável',
  execLegendWarn: 'Alerta',
  execLegendIdle: 'Ocioso',
  execInspectorTitle: 'Inspetor',
  execKindWorker: 'Worker',
  execKindRoot: 'Bot principal',
  execKindHandoff: 'Handoff',
  execKindValidator: 'Validador',
  execKindAuditor: 'Auditor',
  execRoleCoordinator: 'Coordenador',
  execRoleExecutor: 'Executor',
  execRoleValidator: 'Validador',
  execRoleAuditor: 'Auditor',
  execCtxNeutral: 'sem telemetria de contexto',
  execValidationSession: 'Sessão de validação',
  execAuditSession: 'Sessão de auditoria',
  execGraphEmpty: 'Nenhuma execução registrada ainda',
  execChainTitle: 'Cadeia macro de bots',
  execChainAria: (count) => `Cadeia macro de bots: ${count} bot(s) em ordem de execução`,
  execGanttTitle: 'Gantt dos workers',
  execGanttAria: (count) => `Gantt dos workers (cronológico, BRT): ${count} linha(s)`,
  execGanttAxisLabel: 'Horários em BRT (America/Sao_Paulo)',
  execGanttPreviousPhase: 'Fase anterior',
  execGanttFollowingPhase: 'Fase posterior',
  execGanttPause: (duration) => `Pausa de ${duration}`,
  execGanttWindowTitle: (window) => `Janela principal em BRT: ${window}`,
  execGanttPeakContext: 'Contexto pico',
  execGanttCacheHit: 'cache hit',
  execGanttNow: 'agora',
  execGanttRounds: (count) => (count === 1 ? '1 rodada' : `${count} rodadas`),
  roundToolsLoading: (round) => `Carregando tools da rodada R${round}…`,
  roundToolsTitle: (round, count) => `R${round} · ${count} ${count === 1 ? 'tool' : 'tools'}`,
  roundToolsEmpty: 'Nenhuma tool nesta rodada',
  roundToolsError: (reason) => `Não foi possível carregar as tools: ${reason}`,
  roundToolsClose: 'Fechar detalhes da rodada',
  roundToolsOpenHint: (round) => `Ver tools da rodada R${round}`,
  activityDetailLoading: 'Carregando detalhe do evento…',
  insightsAuditTitle: 'Auditoria, Skills & Tempo',
  insightsAuditStages: (count) => (count === 1 ? '1 estágio' : `${count} estágios`),
  insightsAuditSkills: (count) => (count === 1 ? '1 skill' : `${count} skills`),
  insightsAuditLongReads: (count) =>
    count === 1 ? '1 leitura longa' : `${count} leituras longas`,
  insightsAuditTime: (duration) => `tempo ${duration}`,
  insightsSlicingDetected: (stages, workers) => {
    const stagesPart = stages === 1 ? '1 estágio detectado' : `${stages} estágios detectados`
    const workersPart = workers === 1 ? '1 worker acionado' : `${workers} workers acionados`
    return `Fatiamento: ${stagesPart} · ${workersPart} · sem manifesto formal`
  },
  insightsBucketInProgress: 'Em curso',
  insightsTimePending: (labels) => `Pendentes: ${labels}`,
  tokensNoLocalTokensTitle: 'Sem tokens locais para este item',
  tokensCostUnpriced: 'sem tarifa oficial',
  tokensCostActualTag: 'real',
  tokensCostEstimatedTag: 'est.',
  tokensCostProviderOther: 'Outros',
  tokensCostProviderUnpriced: (provider) => `${provider} sem tarifa`,
  tokensCostCoverageNote: (pct) => `Custo cobre ${pct}% dos tokens`,
  tokensCostCoverageCard: (pricedPct, unpricedPct) =>
    `${pricedPct}% tarifado · ${unpricedPct}% sem tarifa`,
  tokensCostReportedTooltip: (provider, coveragePct) =>
    coveragePct === null
      ? `Custo real reportado pelo ${provider}`
      : `Custo real reportado pelo ${provider} (${coveragePct}% dos tokens)`,
  tokensCostEstimatedTooltip: (provider, coveragePct) =>
    coveragePct === null
      ? `Custo estimado pela tarifa pública oficial (${provider})`
      : `Custo estimado pela tarifa pública oficial (${provider}, ${coveragePct}% dos tokens)`,
  tokensCostReportedLine: (provider, cost) => `Custo real reportado (${provider}): ${cost}`,
  tokensCostEstimatedLine: (provider, cost) => `Custo estimado (${provider}): ${cost}`,
  tokensCostFallbackReportedLine: (cost) => `Custo real reportado: ${cost}`,
  tokensCostUnpricedLine: (provider, models) =>
    models ? `Sem tarifa oficial (${provider}): ${models}` : `Sem tarifa oficial (${provider})`,
  tokensBreakdownLine: (input, output, cacheRead, cacheWrite, reasoning) =>
    `Entrada nova: ${input} · Saída: ${output} · Cache lido: ${cacheRead} · Cache escrito: ${cacheWrite} · Raciocínio: ${reasoning}`,
  tokensProviderTokensLabel: (provider, breakdown) => `${provider}: ${breakdown}`,
  tokensReasoningLabel: (count) => `raciocínio ${count}`,
  tokensReasoningTooltip: 'Raciocínio é contado separadamente e não entra em ↓ saída',
  tokensCacheReadLabel: (count) => `cache lido ${count}`,
  tokensCacheWrittenNote: (count) => `cache escrito ${count}`,
  tokensSharedHomeExcludedShort: 'Home excluída',
  tokensSharedHomeExcludedEmpty: 'Home compartilhada excluída',
  tokensSharedHomeExcludedTooltip:
    'A sessão Home compartilhada foi excluída da soma deste item para evitar contaminação de outros assuntos.',
  tokensAntigravityMissingFieldsNote: (fields) => `Antigravity não reporta ${fields} no transcript`,
  tokensTooltipPrincipalChat: (chatId) => `bot principal: chat ${chatId}`,
  tokensTooltipPrincipalTokens: (inline) => `bot principal: ${inline}`,
  tokensTooltipHandoffCount: (count) =>
    `${count} sessão(ões) de handoff incluída(s) no total, sem duplicação`,
  principalSharedHomeExcluded: 'Home compartilhada excluída da soma do item',
  principalNoTokensTitle: 'Sem sessão nativa/tokens do bot principal nesta janela',
  execInspectorHintOpen: 'Clique em um bot ou barra para abrir o Inspetor',
  execInspectorHintOpenState: 'Inspetor aberto — clique no nó novamente ou em × Fechar',
  execInspectorClose: '× Fechar',
  execInspectorCloseAria: 'Fechar Inspetor',
  insightsKpiSlicingLabel: 'Fatiamento',
  insightsKpiSlicingValue: (stages, workers) =>
    `${stages} ${stages === 1 ? 'estágio' : 'estágios'} · ${workers} ${workers === 1 ? 'worker' : 'workers'}`,
  insightsKpiWavesValue: (waves, workers) =>
    `${waves} ${waves === 1 ? 'onda' : 'ondas'} · ${workers} ${workers === 1 ? 'worker' : 'workers'}`,
  insightsTimeWorkersWallEffort: (wall, effort) => `${wall} parede (${effort} esforço)`,
  insightsKpiManifestoApplied: 'Manifesto aplicado',
  insightsKpiNoManifesto: 'Sem manifesto formal',
  insightsManifestoDetails: (count) => `Estágios do manifesto (${count})`,
  insightsKpiSkillsLabel: 'Skills',
  insightsKpiSkillsReadValue: (read, total) =>
    `${read} / ${total} ${total === 1 ? 'lida' : 'lidas'}`,
  insightsKpiSkillsExtraValue: (count) => `${count} ${count === 1 ? 'extra' : 'extras'}`,
  insightsKpiSkillsPrescribedNone: '0 prescritas',
  insightsKpiSkillsAdherence: (pct, readers) => {
    const suffix = readers > 0 ? ` · ${readers} ${readers === 1 ? 'leitor' : 'leitores'}` : ''
    return `${pct}% aderência${suffix}`
  },
  insightsKpiSkillsSurgicalSpec: 'Spec cirúrgica',
  insightsKpiFilesLabel: 'Leituras longas',
  insightsKpiFilesTruncated: (count) => `${count} ${count === 1 ? 'truncado' : 'truncados'}`,
  insightsKpiLongReadsSub: (count) =>
    `${count} ${count === 1 ? 'leitura longa' : 'leituras longas'}`,
  insightsKpiCutNote: 'Corte OpenCode: 50 KB',
  insightsTimeEffectiveNote: '100% sobre tempo efetivo',
  insightsTimeWaitingLabel: 'Aguardando:',
  insightsSkillsSubNote: 'Clique em um leitor para abrir o Inspetor',
  insightsReaderOpenTitle: (label) => `Abrir Inspetor em ${label}`,
  insightsLongStatusTruncated: 'Truncado',
  insightsLongStatusOk: 'OK'
}
