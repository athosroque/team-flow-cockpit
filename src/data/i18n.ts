// Camada i18n browser-safe (pt-BR e en) para o Team Flow Cockpit.
// Mantém 100% dos textos pt-BR originais intactos e traduz as superfícies principais +
// Onboarding de estado vazio quando o idioma ativo for `en`.
import type { PanelLanguageSetting } from '../types'

export type PanelLocale = 'pt-BR' | 'en'

export function resolvePanelLocale(
  setting: PanelLanguageSetting | undefined,
  runtimeLocale?: string | null
): PanelLocale {
  if (setting === 'en') return 'en'
  if (setting === 'pt-BR') return 'pt-BR'
  if (setting === undefined) return 'pt-BR'
  const candidate =
    (runtimeLocale ?? '').trim() ||
    (typeof navigator !== 'undefined' && typeof navigator.language === 'string'
      ? navigator.language
      : '')
  const lowered = candidate.toLowerCase()
  if (lowered.startsWith('pt')) return 'pt-BR'
  if (lowered.startsWith('en')) return 'en'
  return 'en'
}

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
  diagBarLabel: string
  diagBarTitle: string
  diagExported: string
  dossierExported: string
  exportCancelled: string
  exportUnavailable: string
  exportFailed: string
  bridgeCacheReset: string
  bridgeCacheResetFailed: (reason: string) => string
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
  botCardHandoffChatLabel: string
  chatParentTagChat: string
  chatSessionDetailsLabel: string
  chatSessionReturnLabel: string
  chatParentOriginTooltip: (sender: string) => string
  chatParentBotTooltip: string
  chatParentTimeNow: string
  chatParentTimeAgo: (age: string) => string
  chatParentTimeNoActivity: string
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
}

const PT_BR: PanelStrings = {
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
  diagBarLabel: 'Diagnóstico',
  diagBarTitle: 'Abrir saúde da ponte e exportação de diagnóstico',
  diagExported: 'Diagnóstico exportado.',
  dossierExported: 'Dossiê exportado.',
  exportCancelled: 'Exportação cancelada.',
  exportUnavailable: 'Exportação indisponível neste ambiente.',
  exportFailed: 'Não foi possível exportar o arquivo.',
  bridgeCacheReset: 'Cache da ponte limpo e snapshot atualizado.',
  bridgeCacheResetFailed: (reason) => `Não foi possível limpar o cache da ponte: ${reason}`,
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
  botCardHandoffChatLabel: 'Chat de handoff',
  chatParentTagChat: 'Chat',
  chatSessionDetailsLabel: 'Detalhes',
  chatSessionReturnLabel: 'Retorno',
  chatParentOriginTooltip: (sender) => `Abrir chat de origem: ${sender}`,
  chatParentBotTooltip: 'Abrir chat do bot',
  chatParentTimeNow: 'agora',
  chatParentTimeAgo: (age) => `há ${age}`,
  chatParentTimeNoActivity: 'sem atividade',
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
  insightsBadgeTruncated: 'Truncado > 50 KB',
  insightsBadgePartial: 'Parcial',
  insightsLongReadsTitle: 'Leituras longas / docs grandes',
  insightsLongReadTruncated: '> 50 KB (truncado)',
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
  insightsTimePending: (labels) => `Pendentes: ${labels}`
}

const EN: PanelStrings = {
  locale: 'en',
  ownerDefault: 'you',
  ownerDefaultCap: 'You',
  chipYou: 'You',
  chipActive: 'Active',
  chipWaiting: 'Waiting',
  filtersButton: 'Filters',
  filtersDrawerLabel: '⚙ Filters',
  filtersDrawerTitleOpen: 'Collapse filters',
  filtersDrawerTitleClosed: 'Open filters',
  filtersDrawerTitleActive: 'Active filters — open to adjust',
  esteiraDrawerLabel: '📋 Pipeline',
  esteiraDrawerTitleOpen: 'Collapse pipeline',
  esteiraDrawerTitleClosed: 'Open pipeline',
  esteiraDrawerCount: (count) => `${count} active`,
  drawersGroupLabel: 'Filters and pipeline',
  refreshTitle: 'Refresh now',
  stateLabel: 'State',
  engineLabel: 'Engine',
  allLabel: 'All',
  activePlural: 'Active',
  reviewLabel: 'Review',
  nonIdleLabel: 'Non-idle',
  blockedShort: 'Blocked',
  pipelineTitle: 'Active pipeline items',
  openCountSuffix: 'open',
  colStatus: 'Status',
  colItem: 'Item',
  colOwner: 'Owner',
  colLink: 'Link',
  colAge: 'Open for',
  emptyFilterItems: 'No items match the current filter.',
  emptyBeltActive: (count) => `${count} open in Active · No items match the current filter.`,
  emptyBeltBacklog: (count) => `${count} in backlog · No items match the current filter.`,
  openBacklogShortcut: (count) => `Open Backlog (${count}) →`,
  expandColumns: 'Expand columns',
  collapseEmptyBelt: 'Collapse empty strip',
  hideChart: 'Hide chart',
  humanGatePrefix: 'Waiting on',
  humanActionBadge: 'Human action',
  nextStepPrefix: 'Next step:',
  botsTitle: 'Team bots',
  botsVisibleOf: (visible, total, openItems) =>
    `${visible} of ${total} visible · ${openItems} open items`,
  orderActivity: 'By activity',
  orderManual: 'Manual',
  resetOrder: 'Reset',
  hostFilterGroupLabel: 'Filter bots by host or environment',
  hostFilterAllTitle: 'Show all environments',
  hostFilterLocalTitle: 'Show local host bots only',
  hostFilterSshTitle: 'Show remote SSH bots only',
  hostFilterEnvTitle: (label) => `Filter by environment ${label}`,
  emptyFilterBots: 'No bots match the current filter.',
  showAllBots: 'Show all bots',
  clearFilters: 'Clear filters',
  emptyTitle: 'No bots found in this environment',
  emptySubtitle:
    'Start with a portable Starter Team Lead bot or opt in to a paired server.',
  emptyStep1Title: '1. Create your 1st starter bot (Team Lead)',
  emptyStep1Desc:
    'A portable orchestrator that organizes tasks, tracks done criteria, and proposes specialist bots on demand.',
  emptyStep1Copy: 'Copy orca bot create command',
  emptyStep2Title: '2. Paired server or reload',
  emptyStep2DescPaired:
    'Paired servers are opt-in (disabled by default). Enable one below to include remote bots:',
  emptyStep2DescReload:
    'Just created a bot or started Orca? Reload to scan your local environment.',
  emptyStep2Activate: (name) => `Enable ${name}`,
  emptyStep2Reload: 'Reload now',
  emptyPairedActivated: (name) => `Paired server "${name}" enabled. Reloading…`,
  emptyPairedFailed: (reason) => `Could not enable paired server: ${reason}`,
  copiedToast: 'Command copied.',
  exportMd: 'Export MD',
  exportMdTitle: 'Export item dossier as Markdown',
  terminalLabel: 'Terminal',
  terminalPeekTitle: 'View live terminal output',
  diagBarLabel: 'Diagnostics',
  diagBarTitle: 'Open bridge health and diagnostics export',
  diagExported: 'Diagnostics exported.',
  dossierExported: 'Dossier exported.',
  exportCancelled: 'Export canceled.',
  exportUnavailable: 'Export unavailable in this environment.',
  exportFailed: 'Could not export the file.',
  bridgeCacheReset: 'Bridge cache cleared and snapshot refreshed.',
  bridgeCacheResetFailed: (reason) => `Could not clear bridge cache: ${reason}`,
  terminalFocusFailed: (reason) => `Could not focus terminal: ${reason}`,
  mailRequestLabel: 'Request',
  mailWorkerReturnLabel: 'Reply',
  mailWorkerReturnTitle: 'Worker report',
  tabActive: 'Active',
  tabCompleted: 'Completed',
  historyLoading: 'Loading completed items…',
  historyEmpty: 'No completed items in this window.',
  historyError: (reason) => `Could not load completed items: ${reason}`,
  historyTruncated: 'List truncated — narrow the window to see more items.',
  refreshButton: 'Refresh',
  closeNoteLabel: 'Close note',
  statusDone: 'Done',
  statusCancelled: 'Cancelled',
  historyWindow12h: '12h',
  historyWindow24h: '24h',
  historyWindow7d: '7d',
  historyWindowGroup: 'Time window',
  historyOutcomeAll: 'All',
  historyOutcomeDone: 'Done',
  historyOutcomeCancelled: 'Cancelled',
  doneDurationTitle: 'Total item duration',
  drawerMetaLabel: 'Item metadata',
  drawerTimeLabel: 'Total time',
  drawerTokensLabel: 'Item tokens',
  drawerTokensTitle: 'Consolidated item tokens',
  drawerPrLabel: 'Pull Request & CI',
  drawerParticipantsLabel: 'Participating bots',
  drawerTimeCardLabel: 'Execution time',
  drawerTokensCardLabel: 'Tokens & Cost',
  drawerStagesCardLabel: 'Stages & PR',
  drawerRunningStatus: (bot) => `● Running · ${bot}`,
  drawerTelemetryLive: 'live',
  drawerTelemetryPartial: 'partial',
  drawerTelemetryLiveTitle: 'Live telemetry',
  drawerTelemetryPartialTitle: 'Incomplete telemetry: includes unread slice',
  drawerPrPending: 'PR pending',
  drawerWorkerActive: (count) => (count === 1 ? '1 active worker' : `${count} active workers`),
  drawerStageOf: (index, total) => `Stage ${index} / ${total}`,
  drawerCriteriaCount: (count) => (count === 1 ? '1 criterion' : `${count} criteria`),
  drawerStageStepperLabel: 'Item stage',
  drawerStageOpen: '1·Open',
  drawerStageExecution: '2·Execution',
  drawerStageReview: '3·Review',
  drawerStageDone: '4·Done',
  stepStateDone: 'done',
  stepStateCurrent: 'current',
  stepStatePending: 'pending',
  participantRoleOwner: 'owner',
  participantRoleExecutor: 'executor',
  participantRoleValidator: 'validator',
  participantRoleParticipant: 'participant',
  prCiApproved: 'CI passed',
  prChecksPassed: 'passed',
  prChecksFailed: 'failed',
  prChecksPending: 'pending',
  prChecksQueued: 'queued',
  prChecksRunning: 'in progress',
  prChecksCancelled: 'cancelled',
  prChecksSkipped: 'skipped',
  prChecksNeutral: 'neutral',
  prCiGroup: 'PR / CI',
  prCiFailing: 'CI failing',
  prCiReady: 'Ready to merge',
  prCiPending: 'CI running',
  prCiNone: 'No PR',
  openChecks: 'Open Checks ↗',
  alertsSnooze30m: 'Snooze 30m',
  alertsResume: 'Resume alerts',
  alertsSnoozed: 'Alerts snoozed',
  notifyWorkerFailureTitle: 'Worker failed or blocked on permission',
  notifyWorkerFailureBody: (worker) =>
    `Worker ${worker} entered real failure or a permission block.`,
  notifyStaleWorkerTitle: 'Worker stalled without output',
  notifyStaleWorkerBody: (worker) =>
    `Worker ${worker} has produced no output above the stale threshold.`,
  tasksTitle: 'Tasks',
  tasksExpand: 'Expand tasks',
  tasksCollapse: 'Collapse tasks',
  tasksMoreSteps: (count) => `+${count} more steps`,
  tasksSummaryOnlyHint: 'Compact summary due to snapshot budget',
  botCardHomeActive: '● Home active',
  botCardChatActive: '● Active chat',
  botCardHandoffActive: '● Active handoff',
  botCardWorkerTag: '⚡ WORKER',
  botCardWorkerActive: (count) =>
    count === 1 ? '⚡ 1 active worker' : `⚡ ${count} active workers`,
  botCardChatStatus: (elapsed) => (elapsed ? `● active · ${elapsed}` : '● active'),
  botCardWorkerStatus: (elapsed) => (elapsed ? `● running · ${elapsed}` : '● running'),
  botCardHomeIdleWithAge: (age) => `Home · ${age} ago (idle)`,
  botCardHomeIdleFallback: 'Home (idle)',
  botCardHomeScopePrefix: 'Home',
  botCardHomeIdleCollapsed: 'Home (idle)',
  botCardRoundsCount: (count) => (count === 1 ? '1 round' : `${count} rounds`),
  botCardRecentPrefix: 'Recent:',
  botCardRecentUntitledChat: 'Untitled chat',
  botCardTasksCount: (countText) => `Tasks ${countText}`,
  botCardAgeNow: 'Just now',
  botCardAgeAgo: (age) => `${age} ago`,
  botCardDelegationBannerPrefix: 'Running via',
  botCardDelegationWorkerPill: (count) =>
    count === 1 ? '⚡ 1 worker' : `⚡ ${count} workers`,
  botCardDelegationChatPill: '💬 active chat',
  botCardDelegationPillAria: (summary) => `Active delegation: ${summary}`,
  botCardDelegationPillMultiple: (count) => (count === 1 ? '1 bot' : `${count} bots`),
  botCardDelegationPillWorkerShort: (count) => `⚡ ${count}w`,
  botCardDelegationPillChatShort: '💬',
  botCardHandoffChatLabel: 'Handoff chat',
  chatParentTagChat: 'Chat',
  chatSessionDetailsLabel: 'Details',
  chatSessionReturnLabel: 'Return',
  chatParentOriginTooltip: (sender) => `Open origin chat: ${sender}`,
  chatParentBotTooltip: 'Open bot chat',
  chatParentTimeNow: 'now',
  chatParentTimeAgo: (age) => `${age} ago`,
  chatParentTimeNoActivity: 'no activity',
  insightsSectionTitle: 'Item insights',
  insightsLoading: 'Loading item telemetry...',
  insightsEmpty: 'No detailed telemetry recorded for this item',
  insightsWorkersTitle: (count) => `Workers dispatched (${count})`,
  insightsHighContextPill: (count) => `⚠ ${count} > 300k`,
  insightsHighContextTitle: (count) => `${count} worker(s) with context peak > 300k`,
  insightsWorkersEmpty: 'No workers recorded for this item',
  insightsModelTitle: (model) => `Actual model: ${model}`,
  insightsCtxPeakTitle: (tokens) => `Context peak: ${tokens}`,
  insightsDurationTitle: 'Worker duration',
  insightsTriageTitle: 'Triage / Breakdown',
  insightsProfileBadge: (profile) => `Profile ${profile}`,
  insightsProfileTitle: 'Manifest profile',
  insightsScoutBadge: (value) => `Scout: ${value}`,
  insightsScoutUsed: 'Used',
  insightsScoutSkipped: 'Skipped',
  insightsScoutUnknown: 'Unknown',
  insightsStrategyLine: (text) => `Strategy: ${text}`,
  insightsTriageNotFound: 'No breakdown manifest recorded',
  insightsStageIndex: (index) => `Stage ${index}`,
  insightsNoStages: 'No stages in the manifest',
  insightsSkillsTitle: 'Skills (Prescribed vs. Read)',
  insightsSkillRead: 'Read',
  insightsSkillUnread: 'Unread',
  insightsSkillExtra: 'Extra',
  insightsReadCountTitle: (count) => `Read ${count} times`,
  insightsBadgeTruncated: 'Truncated > 50 KB',
  insightsBadgePartial: 'Partial',
  insightsLongReadsTitle: 'Long reads / large docs',
  insightsLongReadTruncated: '> 50 KB (truncated)',
  insightsSkillsEmpty: 'No skills or long reads recorded',
  insightsUnavailableAntigravity: 'Antigravity skills unavailable — no reads inferred.',
  insightsUnavailableOpencodeDb: 'OpenCode database unavailable — reads not verified.',
  insightsTimeTitle: 'Time distribution',
  insightsTimeBarLabel: 'Time distribution by category',
  insightsBucketWorkers: 'Completed workers',
  insightsBucketValidator: 'Validator',
  insightsBucketCi: 'CI',
  insightsBucketCoordination: 'Coordination',
  insightsTimeNoData: '— no data',
  insightsOverlapNote: 'Overlaps resolved by interval union',
  insightsAuditTimeBreakdown: (elapsed, active) => `${elapsed} elapsed (${active} in workers)`,
  drawerFlowLabel: 'Flow',
  drawerFlowOwner: 'Owner',
  drawerFlowExecutor: 'Executor',
  drawerDoneTitle: 'Ready when',
  drawerNextStepTitle: 'Next step',
  drawerExpand: 'Expand',
  drawerCollapse: 'Collapse',
  drawerOpenChat: 'Open chat ↗',
  executionsTitle: 'Executions',
  execGraphView: 'Graph',
  execListView: 'List',
  execViewLabel: 'Executions view',
  execGraphAria: (count) => `Execution graph: ${count} node(s)`,
  execLegendLabel: 'Graph color legend',
  execLegendRoot: 'Main bot',
  execLegendHandoff: 'Handoff',
  execLegendOk: 'Healthy',
  execLegendWarn: 'Alert',
  execLegendIdle: 'Idle',
  execInspectorTitle: 'Inspector',
  execKindWorker: 'Worker',
  execKindRoot: 'Main bot',
  execKindHandoff: 'Handoff',
  execKindValidator: 'Validator',
  execKindAuditor: 'Auditor',
  execRoleCoordinator: 'Coordinator',
  execRoleExecutor: 'Executor',
  execRoleValidator: 'Validator',
  execRoleAuditor: 'Auditor',
  execCtxNeutral: 'no context telemetry',
  execValidationSession: 'Validation session',
  execAuditSession: 'Audit session',
  execGraphEmpty: 'No executions recorded yet',
  execChainTitle: 'Macro chain',
  execChainAria: (count) => `Macro chain: ${count} bot(s) in execution order`,
  execGanttTitle: 'Workers Gantt',
  execGanttAria: (count) => `Workers Gantt (chronological, BRT): ${count} row(s)`,
  execGanttAxisLabel: 'Times in BRT (America/Sao_Paulo)',
  execGanttPreviousPhase: 'Earlier phase',
  execGanttFollowingPhase: 'Later phase',
  execGanttPause: (duration) => `Pause of ${duration}`,
  execGanttWindowTitle: (window) => `Main window in BRT: ${window}`,
  execGanttPeakContext: 'Peak context',
  execGanttCacheHit: 'cache hit',
  execGanttNow: 'now',
  execGanttRounds: (count) => (count === 1 ? '1 round' : `${count} rounds`),
  roundToolsLoading: (round) => `Loading tools for round R${round}…`,
  roundToolsTitle: (round, count) => `R${round} · ${count} ${count === 1 ? 'tool' : 'tools'}`,
  roundToolsEmpty: 'No tools in this round',
  roundToolsError: (reason) => `Could not load tools: ${reason}`,
  roundToolsClose: 'Close round details',
  roundToolsOpenHint: (round) => `View tools for round R${round}`,
  activityDetailLoading: 'Loading event detail…',
  insightsAuditTitle: 'Audit, Skills & Time',
  insightsAuditStages: (count) => (count === 1 ? '1 stage' : `${count} stages`),
  insightsAuditSkills: (count) => (count === 1 ? '1 skill' : `${count} skills`),
  insightsAuditLongReads: (count) =>
    count === 1 ? '1 long read' : `${count} long reads`,
  insightsAuditTime: (duration) => `time ${duration}`,
  insightsSlicingDetected: (stages, workers) => {
    const stagesPart = stages === 1 ? '1 stage detected' : `${stages} stages detected`
    const workersPart = workers === 1 ? '1 worker launched' : `${workers} workers launched`
    return `Slicing: ${stagesPart} · ${workersPart} · no formal manifesto`
  },
  insightsBucketInProgress: 'In progress',
  insightsTimePending: (labels) => `Pending: ${labels}`
}

export function getPanelStrings(locale: PanelLocale): PanelStrings {
  return locale === 'en' ? EN : PT_BR
}

const EXACT_EN_MAP: ReadonlyArray<readonly [string, string]> = [
  ['Estado', 'State'],
  ['Motor', 'Engine'],
  ['Itens ativos na esteira', 'Active pipeline items'],
  ['Status', 'Status'],
  ['Item', 'Item'],
  ['Dono', 'Owner'],
  ['Vínculo', 'Link'],
  ['Aberto há', 'Open for'],
  ['Ação humana', 'Human action'],
  ['Bots do time', 'Team bots'],
  ['⚡ Por atividade', '⚡ By activity'],
  ['⋮⋮ Manual', '⋮⋮ Manual'],
  ['⚙ Filtros', '⚙ Filters'],
  ['📋 Esteira', '📋 Pipeline'],
  ['Abrir filtros', 'Open filters'],
  ['Recolher filtros', 'Collapse filters'],
  ['Filtros ativos — abrir para ajustar', 'Active filters — open to adjust'],
  ['Abrir esteira', 'Open pipeline'],
  ['Recolher esteira', 'Collapse pipeline'],
  ['Filtros e esteira', 'Filters and pipeline'],
  ['Filtrar bots por host ou ambiente', 'Filter bots by host or environment'],
  ['Mostrar todos os ambientes', 'Show all environments'],
  ['Mostrar apenas bots do host local', 'Show local host bots only'],
  ['Mostrar apenas bots remotos via SSH', 'Show remote SSH bots only'],
  ['↺ Resetar', '↺ Reset'],
  ['Sem itens no filtro atual.', 'No items match the current filter.'],
  ['Expandir colunas', 'Expand columns'],
  ['Recolher faixa vazia', 'Collapse empty strip'],
  ['▾ Ocultar gráfico', '▾ Hide chart'],
  ['⚡ Atividade', '⚡ Activity'],
  ['Modo Foco', 'Focus Mode'],
  ['Nenhum bot corresponde ao filtro atual.', 'No bots match the current filter.'],
  ['Mostrar todos os bots', 'Show all bots'],
  ['Limpar filtros', 'Clear filters'],
  ['Limpar filtro', 'Clear filter'],
  ['Limpar seleção', 'Clear selection'],
  ['Bloqueio / Erro', 'Blocked / Error'],
  ['Executando agora', 'Running now'],
  ['Revisão', 'Review'],
  ['Aguardando externo (PR/CI)', 'Waiting on external (PR/CI)'],
  ['Plugin + Host local', 'Plugin + Local host'],
  ['Host local', 'Local host'],
  ['Medir Orca', 'Measure Orca'],
  ['Medindo…', 'Measuring…'],
  ['Sem ambiente remoto configurado — somente host local', 'No paired remote environment — local host only'],
  ['Sob demanda, fora do polling', 'On demand, outside polling'],
  ['Em curso', 'In progress'],
  ['Aguardando', 'Waiting'],
  ['Bloqueado', 'Blocked'],
  ['Planejado', 'Planned'],
  ['Concluído', 'Done'],
  ['Executando', 'Working'],
  ['Falhou', 'Failed'],
  ['Abrir ↗', 'Open ↗'],
  ['Abrir chat ↗', 'Open chat ↗'],
  ['Abrir drawer do item', 'Open item in drawer'],
  ['Abrir workspace do worker', 'Open worker workspace'],
  ['Chat de handoff vinculado ao item', 'Handoff chat linked to item'],
  ['Chat de handoff', 'Handoff chat'],
  ['💬 Chat de handoff', '💬 Handoff chat'],
  ['Abrir Worktree ↗', 'Open Worktree ↗'],
  ['Abrir Checks ↗', 'Open Checks ↗'],
  ['Fechar ✕', 'Close ✕'],
  ['Exportar MD', 'Export MD'],
  ['Pedido', 'Request'],
  ['Retorno', 'Reply'],
  ['Diagnóstico', 'Diagnostics'],
  ['Ativos', 'Active'],
  ['Backlog', 'Backlog'],
  ['Finalizados', 'Completed'],
  ['Itens no backlog', 'Backlog items'],
  ['Mover p/ Backlog', 'Move to Backlog'],
  ['Trazer p/ Ativos', 'Bring to Active'],
  ['cache (reaproveitado)', 'cache (reused)'],
  ['+Δ novo', '+Δ new'],
  ['Planejado', 'Planned'],
  ['Estacionado', 'Parked'],
  ['Nenhum item no backlog.', 'No items in backlog.'],
  ['Atualizar', 'Refresh'],
  ['Nota de fechamento', 'Close note'],
  ['Cancelado', 'Cancelled'],
  ['Erro', 'Error'],
  ['Pergunta', 'Question'],
  ['Resposta', 'Reply'],
  ['Escalação', 'Escalation'],
  ['Decisão', 'Decision'],
  ['Item fechado', 'Item closed'],
  ['Concluídos', 'Done'],
  ['Cancelados', 'Cancelled'],
  ['Todos', 'All'],
  ['1·Aberto', '1·Open'],
  ['2·Execução', '2·Execution'],
  ['3·Revisão', '3·Review'],
  ['4·Concluído', '4·Done'],
  ['Tempo total', 'Total time'],
  ['Bots participantes', 'Participating bots'],
  ['Pull Request & CI', 'Pull Request & CI'],
  ['Metadados do item', 'Item metadata'],
  ['Estágio do item', 'Item stage'],
  ['Tokens consolidados do item', 'Consolidated item tokens'],
  ['CI aprovado', 'CI passed'],
  ['checks: pendentes', 'checks: pending'],
  ['checks: aprovados', 'checks: passed'],
  ['checks: falharam', 'checks: failed'],
  ['Handoffs', 'Handoffs'],
  ['Workers', 'Workers'],
  ['Itens', 'Items'],
  ['Atividade', 'Activity'],
  ['Atividade recente (BRT)', 'Recent activity (BRT)'],
  ['Nenhum evento recente neste filtro.', 'No recent events in this filter.'],
  ['CI falhando', 'CI failing'],
  ['Pronto p/ merge', 'Ready to merge'],
  ['CI rodando', 'CI running'],
  ['Sem PR', 'No PR'],
  ['Silenciar 30m', 'Snooze 30m'],
  ['Reativar alertas', 'Resume alerts'],
  ['Alertas silenciados', 'Alerts snoozed'],
  ['Exportar dossiê do item em Markdown', 'Export item dossier as Markdown'],
  ['● Você', '● You'],
  ['? Você', '? You'],
  ['Precisa de você', 'Needs you'],
  ['? Precisa de você', '? Needs you'],
  ['● Erro', '● Error'],
  ['● Ativo', '● Active'],
  ['● Revisão', '● Review'],
  ['● Aguard.', '● Waiting'],
  ['○ Planej.', '○ Planned'],
  ['● Feito', '● Done'],
  ['● Concluído', '● Done'],
  ['Lista', 'List'],
  ['Kanban', 'Kanban'],
  ['Decidir ↗', 'Decide ↗'],
  ['Sem itens neste estágio.', 'No items in this stage.'],
  ['Último chat', 'Latest chat'],
  ['▸ Gráfico', '▸ Chart'],
  ['▾ Gráfico', '▾ Chart'],
  ['Chat ativo', 'Active chat'],
  ['Chat recente', 'Recent chat'],
  ['Chat sem título', 'Untitled chat'],
  ['○ Agora', '○ Just now'],
  ['○ Sem atividade', '○ No activity'],
  ['Home limpo · 0 rodadas', 'Clean Home · 0 rounds'],
  ['Último chat limpo · 0 rodadas', 'Clean latest chat · 0 rounds'],
  ['Tarefas', 'Tasks'],
  ['Expandir tarefas', 'Expand tasks'],
  ['Recolher tarefas', 'Collapse tasks'],
  ['Resumo compactado pelo orçamento do snapshot', 'Compact summary due to snapshot budget'],
  ['Insights do item', 'Item insights'],
  ['Carregando telemetria do item...', 'Loading item telemetry...'],
  ['Sem telemetria detalhada registrada para este item', 'No detailed telemetry recorded for this item'],
  ['Nenhum worker registrado para este item', 'No workers recorded for this item'],
  ['Triagem / Fatiamento', 'Triage / Breakdown'],
  ['Sem Manifesto de Divisão registrado', 'No breakdown manifest recorded'],
  ['Sem estágios no manifesto', 'No stages in the manifest'],
  ['Skills (Prescritas vs. Lidas)', 'Skills (Prescribed vs. Read)'],
  ['Lida', 'Read'],
  ['Não lida', 'Unread'],
  ['Extra', 'Extra'],
  ['Truncado > 50 KB', 'Truncated > 50 KB'],
  ['Parcial', 'Partial'],
  ['Leituras longas / docs grandes', 'Long reads / large docs'],
  ['> 50 KB (truncado)', '> 50 KB (truncated)'],
  ['Nenhuma skill ou leitura longa registrada', 'No skills or long reads recorded'],
  ['Skills do Antigravity indisponíveis — nenhuma leitura inferida.', 'Antigravity skills unavailable — no reads inferred.'],
  ['Banco do OpenCode indisponível — leituras não verificadas.', 'OpenCode database unavailable — reads not verified.'],
  ['Distribuição de tempo', 'Time distribution'],
  ['Validador', 'Validator'],
  ['Coordenação', 'Coordination'],
  ['— sem dados', '— no data'],
  ['Sobreposições resolvidas por união de intervalos', 'Overlaps resolved by interval union'],
  ['Usado', 'Used'],
  ['Dispensado', 'Skipped'],
  ['Não informado', 'Unknown'],
  ['Fluxo', 'Flow'],
  ['Dono', 'Owner'],
  ['Pronto quando', 'Ready when'],
  ['Próximo passo', 'Next step'],
  ['Expandir', 'Expand'],
  ['Recolher', 'Collapse'],
  ['▸ Expandir', '▸ Expand'],
  ['▾ Recolher', '▾ Collapse'],
  ['Auditoria, Skills & Tempo', 'Audit, Skills & Time'],
  ['Workers concluídos', 'Completed workers'],
  ['Tokens do item', 'Item tokens'],
  ['Tempo do item', 'Item time'],
  ['Estágio', 'Stage'],
  ['Validador', 'Validator'],
  ['Execuções', 'Executions'],
  ['Grafo', 'Graph'],
  ['Coordenador', 'Coordinator'],
  ['Executor', 'Executor'],
  ['Auditor', 'Auditor'],
  ['Validação', 'Validation'],
  ['Auditoria', 'Audit'],
  ['Coordenação do item', 'Item coordination'],
  ['Sessão de validação', 'Validation session'],
  ['Sessão de auditoria', 'Audit session'],
  ['sem telemetria de contexto', 'no context telemetry'],
  ['Saudável', 'Healthy'],
  ['Alerta', 'Alert'],
  ['Ocioso', 'Idle'],
  ['Inspetor', 'Inspector'],
  ['Bot principal', 'Main bot'],
  ['Nenhuma execução registrada ainda', 'No executions recorded yet'],
  ['Interrompido', 'Interrupted'],
  ['Em execução', 'In progress'],
  ['Mensagem técnica', 'Technical message'],
  ['Falha no dispatch', 'Dispatch failure'],
  ['Motor desconhecido', 'Unknown engine'],
  ['Bot principal que tocou o item', 'Main bot that touched the item'],
  ['Chat sem sessão nativa', 'No native session chat'],
  ['Sem sessão nativa/tokens do bot principal nesta janela', 'No native session/principal bot tokens in this window'],
  ['Sem tokens locais desta sessão de handoff', 'No local tokens for this handoff session'],
  ['chat sem sessão', 'chat without session'],
  ['mediana', 'median'],
  ['pico', 'peak'],
  ['atenção', 'attention'],
  ['alerta', 'alert'],
  ['crítico', 'critical'],
  ['Contexto pico', 'Peak context'],
  ['agora', 'now']
]

const EXACT_EN_LOOKUP = new Map<string, string>(EXACT_EN_MAP)

/** Traduz textos principais renderizados de pt-BR para inglês sem alterar o template base. */
export function translateUiTextToEnglish(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return text
  const exact = EXACT_EN_LOOKUP.get(trimmed)
  if (exact) return text.replace(trimmed, exact)
  return text
    .replace(/^(\s*)\?\s+(\d+)\s+Você$/, '$1? $2 You')
    .replace(/^(\s*)(\d+)\s+Você$/, '$1$2 You')
    .replace(/^(\d+)\s+Ativo$/, '$1 Active')
    .replace(/^(\d+)\s+ativo$/, '$1 active')
    .replace(/^(\d+)\s+ativos$/, '$1 active')
    .replace(/^(\d+)\s+Espera$/, '$1 Waiting')
    .replace(/^⚙\s+Filtros(\s*\(\d+\))?(\s*[▴▾▸])?$/, '⚙ Filters$1$2')
    .replace(/^📋\s+Esteira$/, '📋 Pipeline')
    .replace(/^Todos\s*\((\d+)\)$/, 'All ($1)')
    .replace(/^Itens\s*\((\d+)\)$/, 'Items ($1)')
    .replace(/^Ativos\s*\((\d+)\)$/, 'Active ($1)')
    .replace(/^(\d+)\s+no backlog$/, '$1 in backlog')
    .replace(/^Revisão\s*\((\d+)\)$/, 'Review ($1)')
    .replace(/^Não ociosos\s*\((\d+)\)$/, 'Non-idle ($1)')
    .replace(/^Bloq\.\s*\((\d+)\)$/, 'Blocked ($1)')
    .replace(/^(\d+)\s+aberto\(s\)$/, '$1 open')
    .replace(/^(\d+)\s+aberto\(s\) em Ativos · Sem itens no filtro atual\.$/, '$1 open in Active · No items match the current filter.')
    .replace(/^(\d+)\s+no backlog · Sem itens no filtro atual\.$/, '$1 in backlog · No items match the current filter.')
    .replace(/^Abrir Backlog \((\d+)\) →$/, 'Open Backlog ($1) →')
    .replace(/^(\d+)\s+ocultos?$/, '$1 hidden')
    .replace(/^(\d+)\s+de\s+(\d+)\s+visíveis\s+·\s+(\d+)\s+itens abertos$/, '$1 of $2 visible · $3 open items')
    .replace(/^●\s+Pendências que dependem de\s+você$/i, '● Waiting on you')
    .replace(/^●\s+Pendências que dependem de\s+(.+)$/, '● Waiting on $1')
    .replace(
      /^Itens que dependem de (.+) · clique para filtrar\/focar Needs you$/,
      'Items waiting on $1 · click to filter/focus Needs you'
    )
    .replace(
      /^Precisa de você: (\d+) item · clique para abrir o item em Needs you$/,
      'Needs you: $1 item · click to open the item'
    )
    .replace(
      /^Precisa de você: (\d+) itens · clique para abrir o item em Needs you$/,
      'Needs you: $1 items · click to open the item'
    )
    .replace(/^Precisa de você: (\d+)$/, 'Needs you: $1')
    .replace(/^Próximo passo:\s*/, 'Next step: ')
    .replace(/^Medir Orca & (.+)$/, 'Measure Orca & $1')
    .replace(/^Última leitura\s+/, 'Last reading ')
    .replace(/^Atualizar agora$/, 'Refresh now')
    .replace(/^Editando\s+·\s+/, 'Editing · ')
    .replace(/^Buscando\s+·\s+/, 'Searching · ')
    .replace(/^Lendo\s+·\s+/, 'Reading · ')
    .replace(/^Subagente\s+·\s+/, 'Subagent · ')
    .replace(/\s·\s(\d+)\sespera$/, ' · $1 waiting')
    .replace(/\s·\s(\d+)\sitens$/, ' · $1 items')
    .replace(/\s·\s(\d+)\splanejado(s?)$/, ' · $1 planned')
    .replace(/^Último chat · (\d+) rodada$/, 'Latest chat · $1 round')
    .replace(/^Último chat · (\d+) rodadas$/, 'Latest chat · $1 rounds')
    .replace(/^Home · (\d+) rodada$/, 'Home · $1 round')
    .replace(/^Home · (\d+) rodadas$/, 'Home · $1 rounds')
    .replace(/^○ Agora$/, '○ Just now')
    .replace(/^○ Há (\d+)([smhd])$/, '○ $1$2 ago')
    .replace(/^○ Sem atividade$/, '○ No activity')
    .replace(/^● Executando · /, '● Working · ')
    .replace(/^● Executando$/, '● Working')
    .replace(/· Há (\d+)([smhd])/g, '· $1$2 ago')
    .replace(/· há (\d+)([smhd])(?!\s*\(inativa\))/g, '· $1$2 ago')
    .replace(/· Agora\b/g, '· Just now')
    .replace(/· agora\b/g, '· now')
    .replace(/· sem atividade\b/g, '· no activity')
    .replace(/^Abrir Home de (.+)$/, 'Open $1 Home')
    .replace(/^Filtrar por ambiente (.+)$/, 'Filter by environment $1')
    .replace(/^Abrir chat de origem: (.+)$/, 'Open origin chat: $1')
    .replace(/^Abrir chat do bot$/, 'Open bot chat')
    .replace(/^Passado por /, 'Sent by ')
    .replace(/(^| · )Abrir chat de /g, '$1Open chat of ')
    .replace(/^Subcards paralelos do bot: /, 'Parallel bot subcards: ')
    .replace(/cache \(reaproveitado\)/g, 'cache (reused)')
    .replace(/^ativo agora$/, 'active now')
    .replace(/(\d+)\s+workers ativos\b/g, '$1 active workers')
    .replace(/(\d+)\s+worker ativo\b/g, '$1 active worker')
    .replace(/(\d+)\s+chats paralelos\b/g, '$1 parallel chats')
    .replace(/(\d+)\s+chat paralelo\b/g, '$1 parallel chat')
    .replace(/^Abrir chat (\S+) de (.+) no Orca$/, 'Open chat $1 of $2 in Orca')
    .replace(/^Abrir Item #(\d+) no drawer$/, 'Open Item #$1 in drawer')
    .replace(/ · Abrir drawer do item$/g, ' · Open item in drawer')
    .replace(/^Abrir workspace do worker:\s*/, 'Open worker workspace: ')
    .replace(/^Copiar ID técnico: /, 'Copy technical ID: ')
    .replace(/ · última atividade /g, ' · last activity ')
    .replace(/ · modelo /g, ' · model ')
    .replace(/ · sessão /g, ' · session ')
    .replace(/^Última atividade real do chat: /, 'Last activity of chat: ')
    .replace(/do teto efetivo /g, 'of effective cap ')
    .replace(/· 0 rodadas\b/g, '· 0 rounds')
    .replace(/^▸ Gráfico$/, '▸ Chart')
    .replace(/^▾ Gráfico$/, '▾ Chart')
    .replace(/^\+(\d+)\s+etapas$/, '+$1 more steps')
    .replace(/^Workers acionados \((\d+)\)$/, 'Workers dispatched ($1)')
    .replace(/^Perfil ([PMG])$/, 'Profile $1')
    .replace(/^Scout: Usado$/, 'Scout: Used')
    .replace(/^Scout: Dispensado$/, 'Scout: Skipped')
    .replace(/^Scout: Não informado$/, 'Scout: Unknown')
    .replace(/^Estágio (\d+)$/, 'Stage $1')
    .replace(/^Estágio (\d+)\/(\d+)\b/, 'Stage $1/$2')
    .replace(/^Estágio (\d+)\b/, 'Stage $1')
    .replace(/^Bot principal( · .+)?$/, 'Main bot$1')
    .replace(/Bot principal \((\d+)\)/g, 'Main bot ($1)')
    .replace(/^Coordenador( · .+)?$/, 'Coordinator$1')
    .replace(/^Validador( \(R\d+\))?$/, 'Validator$1')
    .replace(/^Auditor( \(R\d+\))?$/, 'Auditor$1')
    .replace(/^(Validador|Auditor) \(R(\d+)\)$/, (_match, role: string, round: string) => `${role === 'Auditor' ? 'Auditor' : 'Validator'} (R${round})`)
    .replace(/^Sessão de validação(?: de (.+))?$/, (_match, name?: string) => `Validation session${name ? ` of ${name}` : ''}`)
    .replace(/^Sessão de auditoria(?: de (.+))?$/, (_match, name?: string) => `Audit session${name ? ` of ${name}` : ''}`)
    .replace(/^Abrir chat de (.+) no Orca$/, 'Open chat of $1 in Orca')
    .replace(/^Tokens do chat de validação na janela do item$/, 'Validation chat tokens for the item window')
    .replace(/^Cache hit do chat de validação na janela do item$/, 'Validation chat cache hit for the item window')
    .replace(/^Contexto por rodada do chat de validação$/, 'Validation chat context per round')
    .replace(/^Janela da validação em BRT: /, 'Validation window in BRT: ')
    .replace(/^Tokens do chat de handoff na janela do item$/, 'Handoff chat tokens for the item window')
    .replace(/^Cache hit do chat de handoff na janela do item$/, 'Handoff chat cache hit for the item window')
    .replace(/^Contexto por rodada do chat de handoff$/, 'Handoff chat context per round')
    .replace(/^Janela do handoff em BRT: /, 'Handoff window in BRT: ')
    .replace(/^Modelo da sessão: /, 'Session model: ')
    .replace(/^Sem tokens locais desta sessão de validação$/, 'No local tokens for this validation session')
    .replace(/^Chat sem sessão$/, 'No session chat')
    .replace(/^há (\d+)([smhd])$/, '$1$2 ago')
    .replace(/^Estratégia: (.+)$/, 'Strategy: $1')
    .replace(/^Modelo real: (.+)$/, 'Actual model: $1')
    .replace(/^Pico de contexto: (.+)$/, 'Context peak: $1')
    .replace(/^● Home ativa$/, '● Home active')
    .replace(/^● Novo chat ativo$/, '● Active chat')
    .replace(/^● Handoff ativo$/, '● Active handoff')
    .replace(/^⚡\s+1 worker ativo$/, '⚡ 1 active worker')
    .replace(/^⚡\s+(\d+)\s+workers ativos$/, '⚡ $1 active workers')
    .replace(/^● ativo( · .+)?$/, '● active$1')
    .replace(/^● rodando( · .+)?$/, '● running$1')
    .replace(/^Home · há (.+) \(inativa\)$/, 'Home · $1 ago (idle)')
    .replace(/^Home \(inativa\)$/, 'Home (idle)')
    .replace(/^Recente:/, 'Recent:')
    .replace(/\bTarefas (\d+)\/(\d+)\b/g, 'Tasks $1/$2')
    .replace(/^Pendentes: (.+)$/, (_match, labels: string) => {
      const translated = labels
        .split(' · ')
        .map((label) => translateUiTextToEnglish(label.trim()))
        .join(' · ')
      return `Pending: ${translated}`
    })
    .replace(
      /^Fatiamento: (\d+) (?:estágio|estágios) (?:detectado|detectados) · (\d+) (?:worker|workers) (?:acionado|acionados) · sem manifesto formal$/,
      (_match, stages: string, workers: string) => {
        const stagesPart = Number(stages) === 1 ? '1 stage detected' : `${stages} stages detected`
        const workersPart = Number(workers) === 1 ? '1 worker launched' : `${workers} workers launched`
        return `Slicing: ${stagesPart} · ${workersPart} · no formal manifesto`
      }
    )
    .replace(/^Delegação ativa: /, 'Active delegation: ')
    .replace(/^Em execução via$/, 'Running via')
    .replace(/^Em execução via /, 'Running via ')
    .replace(/^● Em execução · (.+)$/, '● Running · $1')
    .replace(/^Criado /, 'Created ')
    .replace(/(^| · )Ativo /g, '$1Active ')
    .replace(/\(há (\d+)([smhd])\)/g, '($1$2 ago)')
    .replace(/^(\d+) critérios$/, '$1 criteria')
    .replace(/^(\d+) critério$/, '$1 criterion')
    .replace(/^(\d+) workers ativos$/, '$1 active workers')
    .replace(/^1 worker ativo$/, '1 active worker')
    .replace(/^PR pendente$/, 'PR pending')
    .replace(/^ao vivo$/, 'live')
    .replace(/^parcial$/, 'partial')
    .replace(/^Pronto quando \((\d+) critérios\)$/, 'Ready when ($1 criteria)')
    .replace(/^Pronto quando \((\d+) critério\)$/, 'Ready when ($1 criterion)')
    .replace(/💬 chat ativo/g, '💬 active chat')
    .replace(/Home \(ociosa\)/g, 'Home (idle)')
    .replace(/\b(\d+) rodadas\b/g, '$1 rounds')
    .replace(/\b(\d+) rodada\b/g, '$1 round')
    .replace(/^Há (\d+)([smhd])$/, '$1$2 ago')
    .replace(/→\s*agora\b/g, '→ now')
    .replace(/^Agora$/, 'Just now')
}

interface TranslatableDomNode {
  childNodes?: Iterable<{ nodeType: number; nodeValue: string | null }>
  getAttribute?: (name: string) => string | null
  setAttribute?: (name: string, value: string) => void
}

/** Aplica tradução `en` nos cabeçalhos, chips, estados e botões principais no DOM renderizado. */
export function translatePanelDomToEnglish(container: {
  matches?: (selector: string) => boolean
  querySelectorAll: (selector: string) => Iterable<TranslatableDomNode>
}): void {
  const selector =
    '.tac-chip, .tac-group-label, .fbtn, .pa-seg, .bots-host-filter, .bots-host-btn, .bots-host-btn-label, .pa-belt-empty-text, .pa-belt-link, .pa-belt-expand, .pa-belt-collapse, .section-title, .sub, .pipe-head span, .stage-badge, .gate-next, .pill, .tool-pill-text, .bot-role, .empty-hint, .bot-order-mode-btn, .leg-item, .mini-btn, .pipe-backlog-btn, .kb-backlog-btn, .drawer-backlog-btn, .backlog-bring-btn, .bot-recency, .bot-scope-count, .bot-legend-item, .sys-popover-title, .sys-popover-at, .sys-meter-label, .sys-measure-hint, .pipe-view-btn, .kb-needs-badge, .kb-needs-cta, .kb-col-label, .kb-col-vert, .kb-col-empty, .act-filter, .act-badge, .bot-chart-toggle, .bot-chart-scope, .bot-chart-summary strong, .bot-state-tag, .bot-home-name, .bot-activity-head, .bot-activity-pill, .bot-secondary-chat-row, .bot-secondary-chat-origin, .bot-secondary-chat-link, .bot-secondary-chat-static, .bot-secondary-chat-tag, .bot-secondary-chat-title, .bot-secondary-chat-arrow, .bot-secondary-chat-meta, .bot-secondary-chat-state, .bot-secondary-chat-time, .chat-origin-avatar, .bot-worker-sub-line, .bot-worker-sub-tag, .bot-worker-sub-pct, .bot-worker-sub-open, .bot-worker-sub-status, .bot-home-collapse-toggle, .bot-recent-collapse-toggle, .bot-delegation-target-name, .bot-delegation-multi-label, .bot-delegation-live-short, .thread-title-link, .thread-title-static, .thread-worker-name, .thread-copy-id, .task-checklist-head, .task-checklist-label, .task-checklist-current, .task-checklist-count, .task-checklist-text, .task-checklist-more, .task-checklist-head-right, .insights-block-title, .insights-loading, .insights-empty, .insights-empty-line, .insights-worker-stage, .insights-duration, .insights-model-pill, .insights-ctx-pill, .insights-alert-pill, .insights-profile-badge, .insights-scout-badge, .insights-strategy, .insights-stage-index, .insights-stage-title, .insights-stage-status, .insights-skill-name, .insights-skill-status, .insights-badge-trunc, .insights-badge-partial, .insights-skill-count, .insights-note, .insights-subhead, .insights-long-path, .insights-long-size, .insights-long-count, .insights-long-sources, .insights-slicing-line, .insights-audit-title, .insights-audit-summary, .insights-audit-action, .insights-time-pending, .insights-time-label, .insights-time-value, .drawer-flow-bot, .drawer-done-title, .drawer-done-preview, .drawer-collapse-toggle, .drawer-next-banner, .drawer-next-label, .drawer-live-chip, .drawer-meta-label, .drawer-telemetry-badge, .drawer-status-running, .drawer-done-num, .drawer-kpi-sub, .drawer-stamps, .exec-handoff-name, .exec-insight-meta, .exec-view-btn, .exec-graph-node, .exec-graph-node-name, .exec-graph-node-sub, .exec-graph-node-badge, .exec-graph-edge-label, .exec-graph-legend-item, .exec-graph-empty, .exec-inspector-title, .exec-inspector-kind, .prop-label, .top-drawer-btn, .top-drawer-label, .top-drawer-cnt, .top-drawer-arrow, .top-header-needs'
  const translateLabel = (value: string): string => {
    const direct = translateUiTextToEnglish(value)
    if (direct !== value) return direct
    const prefixed = /^([↗▸▾]\s+)(.+)$/.exec(value)
    if (!prefixed) return value
    const inner = translateUiTextToEnglish(prefixed[2])
    return inner === prefixed[2] ? value : `${prefixed[1]}${inner}`
  }
  const targets: TranslatableDomNode[] = []
  if (typeof container.matches === 'function' && container.matches(selector)) targets.push(container)
  for (const el of container.querySelectorAll(selector)) targets.push(el)
  for (const el of targets) {
    if (el.childNodes) {
      for (const node of el.childNodes) {
        if (node.nodeType === 3 && node.nodeValue) {
          const translated = translateLabel(node.nodeValue)
          if (translated !== node.nodeValue) node.nodeValue = translated
        }
      }
    }
    const title = el.getAttribute?.('title')
    if (title === 'Atualizar agora') {
      el.setAttribute?.('title', 'Refresh now')
      el.setAttribute?.('aria-label', 'Refresh now')
    } else if (title) {
      const translatedTitle = translateLabel(title)
      if (translatedTitle !== title) el.setAttribute?.('title', translatedTitle)
    }
    const ariaLabel = el.getAttribute?.('aria-label')
    if (ariaLabel) {
      const translated = translateLabel(ariaLabel)
      if (translated !== ariaLabel) el.setAttribute?.('aria-label', translated)
    }
  }
}
