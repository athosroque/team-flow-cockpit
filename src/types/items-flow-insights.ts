// Contratos de itens/esteira, timeline do item, finalizados/PR-CI e insights.
// Tipos puros do snapshot; dependem apenas de `bots-sessions-telemetry`.

import type {
  AgentEngine, FlowStage, HostKind, ItemUsage, ModelStatus, SessionTaskChecklist, TaskStatus
} from './bots-sessions-telemetry'

export type TimelineNodeKind = 'owner' | 'worker' | 'failure-branch' | 'pr' | 'stage'

export type TimelineTone = 'owner' | 'worker' | 'failure' | 'pr' | 'stage'

/** Nó do grafo vertical ramificado (Opção 2) exibido no Drawer. */
export interface ItemTimelineNode {
  id: string
  kind: TimelineNodeKind
  order: number
  title: string
  subtitle: string
  badge: string
  tone: TimelineTone
  /** Motor do nó quando aplicável (`antigravity` / `opencode`). */
  agent?: AgentEngine
  /** Ícone real do agente do nó (ex.: `assets/agent-icons/openclaude.png`); `null` quando desconhecido. */
  agentIconSrc?: string | null
  /** Rótulo genérico do host (`Local` / `SSH`). */
  host?: string
  /** Nome real do ambiente remoto, para tooltip. */
  hostDetail?: string
  timestampMs?: number
  dispatchId?: string
  workspaceId?: string
  workspaceLabel?: string
  worktreeBranch?: string
  /** `worktree.identity.key`, para abrir o workspace com precisão. */
  worktreeIdentityKey?: string
  /** `true`/`false` quando o disco foi conferido; ausente em snapshots antigos. */
  worktreeExists?: boolean
  hostId?: string
  prUrl?: string
  reasonSummary?: string
  /** Título/resumo real da tarefa do worker (`links[].title` ou `report.subject`). */
  taskTitle?: string
  /** Rótulo do modelo real do worker/sessão (nunca inventado quando o host omite). */
  modelLabel?: string
  /** Classificação visual do modelo: esperado, não especificado ou fora do padrão. */
  modelStatus?: ModelStatus
  /** Teto real de contexto (tokens) do modelo deste dispatch, quando conhecido. */
  modelContextLimit?: number
  /** Mensagem técnica crua do daemon, preservada atrás de `<details>` no ramo de falha. */
  reasonRaw?: string
}

export interface TaskFlowItem {
  number: number
  title: string
  ownerBotId: string
  ownerBotName: string
  currentStage: FlowStage
  nextStepLabel: string
  /** Próximo passo integral (sem corte), para tooltip. */
  fullNextStepLabel?: string
  status: TaskStatus
  progressPct: number
  waitingReason?: string
  question?: string
  /** Prévia enxuta (1 linha, <=120 chars com `…`) da pergunta aberta quando em `needs-you`. */
  questionPreview?: string
  waitText?: string
  /** Motivo de espera integral (sem corte), para tooltip. */
  fullWaitText?: string
  linkedPrUrl?: string
  /** Número do PR (`links[].pr.number` ou inferido de `/pull/123`). */
  linkedPrNumber?: number
  /** Estado bruto do PR (`open`, `merged`, `closed`, ...). */
  linkedPrState?: string
  /** Estado dos checks do PR (`pending`, `passed`, `failed`, ...). */
  linkedPrChecks?: string
  /** Revisão registrada no PR (`links[].pr.review`, ex.: `approved`), quando veio no JSON. */
  linkedPrReview?: string
  /** Ref textual do PR (`owner/repo#123`), quando veio no JSON. */
  linkedPrRef?: string
  /** Workers ativos agora (liveness live/estado ativo) vinculados ao item. */
  activeWorkerCount?: number
  /** Bot destino do handoff/atribuição atual quando difere do dono do item. */
  handoffTargetName?: string
  /** Id do bot destino resolvido contra os bots existentes (nunca inferido por pasta/horário). */
  handoffTargetBotId?: string
  linkedDispatches: string[]
  chatId?: string
  updatedAtMs: number
  lastWorkerState?: string
  /** Descrição do item em `bot item list --json`, cortada em <=300 chars. */
  description?: string
  /** Descrição integral (sem corte), para tooltip. */
  fullDescription?: string
  /** Critério de pronto ("done means"), cortado em <=300 chars. */
  doneMeans?: string
  /** Critério de pronto integral (sem corte), para tooltip. */
  fullDoneMeans?: string
  /** Quando o item está soneca/adiado (ms desde a época). */
  snoozedUntilMs?: number
  /** Assignee bot quando difere do dono do item. */
  assigneeBotName?: string
  /** URL de issue vinculada (`links` com `kind === 'issue'` ou `link.url`). */
  linkedIssueUrl?: string
  /** Criação do item (`RawItem.createdAt`), para o nó inicial do grafo. */
  createdAtMs?: number
  /** Fechamento real do item finalizado, para a janela de tempo total em BRT. */
  closedAtMs?: number
  /**
   * Maior timestamp real de atividade do item: evento do board (`updatedAtMs`), worker
   * ativo/recente, último evento de tool, sessões delegadas, sessão do principal e feed.
   * Mantém o rodapé vivo mesmo com o board sem novos eventos.
   */
  lastActivityAtMs?: number
  /** Grafo vertical ramificado (Opção 2) do Drawer. */
  timelineNodes?: ItemTimelineNode[]
  /** Workspace mais recente resolvido para o item (mesmo com worker já encerrado). */
  linkedWorkspaceId?: string
  linkedWorkspaceLabel?: string
  linkedWorkspaceBranch?: string
  /** `worktree.identity.key` do workspace vinculado, para abrir com precisão. */
  linkedWorkspaceIdentityKey?: string
  linkedWorkspaceHostId?: string
  /** Caminho da worktree vinculada (`id::path`), para conferir existência no disco. */
  linkedWorkspacePath?: string
  /** `true`/`false` quando a existência da worktree vinculada foi conferida no disco local. */
  linkedWorkspaceExists?: boolean
  /** Origem/solicitante inferido do handoff/descrição (ex.: `Pedido de Alice via Bot Revisor`). */
  originLabel?: string
  /** Solicitante identificado quando `ownerName` está configurado. */
  originRequester?: string
  /** `true` quando a descrição indica um pedido direto sem nome configurado. */
  originDirect?: boolean
  /** Bot por onde o pedido passou (ex.: `Bot Revisor`). */
  originVia?: string
  /** Repositório derivado do worktree/branch/título. */
  repoName?: string
  /** Título amigável do chat (`Home Chat` ou título de `bot chats`). */
  chatTitle?: string
  /** `true` quando o chat do item é a Home do bot. */
  chatIsHome?: boolean
  /** Nota de fechamento de item finalizado (`closeNote`). */
  closeNote?: string
  /** Tempo/tokens reais do item (por worker e bot principal), quando houver dado local. */
  usage?: ItemUsage
  /** Checklist da execução/sessão vinculada ao item, quando houver. */
  tasks?: SessionTaskChecklist
  /** `true` quando campos completos/timeline foram movidos para `item:details` (fora do snapshot quente). */
  hasDetails?: boolean
}

export interface FlowEdge {
  id: string
  fromBotId: string
  toBotId: string
  itemNumber?: number
  kind: 'handoff' | 'worker-delegation' | 'return-review' | 'release-trigger'
  active: boolean
  label: string
}

export interface FlowSummary {
  needsYou: number
  inProgress: number
  waiting: number
  /** Workers ativos no runtime local (`hostKind === 'local'`). */
  activeWorkersLocal: number
  /** Workers ativos em host remoto pareado (`hostKind === 'ssh'`). */
  activeWorkersSsh: number
}

export type DoneHistoryWindow = '12h' | '24h' | '7d'

export type DoneHistoryOutcome = 'all' | 'done' | 'cancelled'

export interface DoneHistoryItem {
  key: string
  number: number
  title: string
  status: 'done' | 'cancelled'
  ownerBotId: string
  ownerBotName: string
  hostKind?: HostKind
  repoName?: string
  linkedPrUrl?: string
  linkedPrNumber?: number
  linkedPrState?: string
  linkedPrChecks?: string
  linkedPrRef?: string
  description?: string
  fullDescription?: string
  doneMeans?: string
  fullDoneMeans?: string
  closeNote?: string
  question?: string
  waitText?: string
  createdAtMs: number
  updatedAtMs: number
  closedAtMs?: number
  chatId?: string
  chatTitle?: string
  chatIsHome?: boolean
  assigneeBotName?: string
  linkedIssueUrl?: string
  linkedWorkspaceId?: string
  linkedWorkspaceLabel?: string
  linkedWorkspaceBranch?: string
  linkedWorkspaceIdentityKey?: string
  linkedWorkspaceHostId?: string
  /** Caminho da worktree vinculada (`id::path`), para conferir existência no disco. */
  linkedWorkspacePath?: string
  /** `true`/`false` quando a existência da worktree vinculada foi conferida no disco local. */
  linkedWorkspaceExists?: boolean
  linkedDispatches?: string[]
  lastWorkerState?: string
  timelineNodes?: ItemTimelineNode[]
  /** Tempo/tokens reais do item finalizado, quando houver dado local. */
  usage?: ItemUsage
}

export interface DoneHistoryResult {
  ok: boolean
  items: DoneHistoryItem[]
  fetchedAtMs: number
  cached: boolean
  truncated?: boolean
  error?: string
}

export type PrCiFilter = 'all' | 'failing' | 'ready' | 'pending' | 'no-pr'

/** Identidade mínima de bot existente para match exato/normalizado de dono/executor. */
export interface ItemInsightBotIdentity {
  id: string
  name?: string
  folder?: string
  hostId?: string
}

/** Pedido do Drawer para ler insights sob demanda de um item (nunca entra no snapshot). */
export interface ItemInsightsInput {
  itemNumber: number
  ownerBotId?: string
  linkedDispatches?: string[]
  chatId?: string
  updatedAtMs?: number
  /** Estado/checks do PR já presentes no item (fora do snapshot S5), para suprimir falso Pendentes: CI. */
  linkedPrState?: string
  linkedPrChecks?: string
  /** Bots existentes para casar dono/executor do handoff sem inferência por pasta/horário. */
  bots?: ItemInsightBotIdentity[]
  /** Mapa sessão -> bot (`snapshot.sessionBots`) para resolver chats de handoff. */
  sessionBots?: Record<string, { botId?: string; botName?: string }>
}

export interface ItemInsightWorker {
  dispatchId: string
  taskId?: string
  stageLabel?: string
  title?: string
  /** Título limpo (sem prefixo de estágio/markdown), para exibição compacta no card do worker. */
  cleanTitle?: string
  /** Ordinal cronológico 1-based dentro do item (`Worker #N`). */
  ordinal?: number
  /** Rótulo amigável `Worker #N` alinhado ao ordinal do item. */
  workerLabel?: string
  /** Sessão Orca normalizada (UUID lowercase) do worker, para correlação com o snapshot. */
  sessionId?: string
  /** `creator_orca_session_id` normalizado (sessão que disparou o worker). */
  creatorSessionId?: string
  /** Workspace/worktree real do worker (`worker_dispatches.worktree_id`), quando registrado. */
  workspaceId?: string
  /** `true` quando o worker iniciou e ainda não tem fim registrado (em curso até `nowMs`). */
  inProgress?: boolean
  model?: string
  effort?: string
  status?: string
  startedAtMs?: number
  completedAtMs?: number
  /** Tempo ativo de execução/tools do worker (`startedAtMs` → `completedAtMs`/agora). */
  durationMs?: number
  peakContextTokens?: number
  contextLimit?: number
  contextAlert: boolean
  tokensTotal?: number
  source: 'item-link' | 'origin-ref' | 'event-ref' | 'input' | 'delegation'
}

export interface ItemInsightStage {
  index: number
  title: string
  model?: string
  effort?: string
  skillsPrescribed: string[]
  status?: string
}

export interface ItemInsightPrescribedSkill {
  name: string
  path?: string
  source: 'task-spec' | 'manifesto'
}

export type ItemInsightReaderKind = 'worker' | 'handoff' | 'principal' | 'validator'

export interface ItemInsightReaderRef {
  /** Rótulo curto exibido no mini-badge (ex.: `'W#1'`, `'Orca-Dev'`, `'Team lead'`). */
  label: string
  kind: ItemInsightReaderKind
  /** ID do nó no ExecutionGraph (`'root'`, `'worker:<dispatchId>'`, `'handoff:<id>'`, `'validator:<id>'`). */
  nodeId?: string
  dispatchId?: string
  sessionId?: string
  botId?: string
  botName?: string
}

export interface ItemInsightReadSkill {
  sessionId: string
  dispatchId?: string
  name: string
  path: string
  readAtMs?: number
  outputBytes: number
  truncated50k: boolean
  partial: boolean
  sourceTool: 'read' | 'skill'
  reader?: ItemInsightReaderRef
}

export interface ItemInsightSkillComparison {
  name: string
  status: 'read' | 'unread' | 'extra'
  prescribedBy: Array<'task-spec' | 'manifesto'>
  readCount: number
  truncated50k: boolean
  partial: boolean
  maxOutputBytes: number
  sourceTools: Array<'read' | 'skill'>
  readers?: ItemInsightReaderRef[]
}

export interface ItemInsightLongRead {
  sessionId: string
  dispatchId?: string
  /** Caminho legível (primeira leitura observada); a deduplicação usa chave normalizada própria. */
  path: string
  /** Tamanho representativo consolidado (maior `outputBytes` observado entre as leituras). */
  outputBytes: number
  truncated50k: boolean
  readAtMs?: number
  /** Quantidade total de leituras do mesmo arquivo normalizado (`2` exibe `×2`). */
  count?: number
  /** Origens/workers ordenados e deduplicados que leram o arquivo (ex.: `['W#1', 'W#2']`). */
  sources?: string[]
  readers?: ItemInsightReaderRef[]
}

export interface ItemInsightTimeBucket {
  key: 'workers' | 'inProgress' | 'validator' | 'ci' | 'coordination'
  ms?: number
  pct?: number
  intervalCount: number
  unavailable?: boolean
}

export type ItemInsightPendingPhase = 'workers' | 'validator' | 'ci'

export interface ItemInsightTime {
  windowStartMs?: number
  windowEndMs?: number
  /**
   * Tempo corrido (elapsed) da janela do item: `windowEndMs - windowStartMs`.
   * Distinto de `toolActiveDurationMs` (tempo ativo em tools).
   */
  totalMs?: number
  /**
   * Tempo ativo em tools: união dos intervalos reais de workers concluídos e em curso
   * dentro da janela do item (nunca o tempo corrido nem a soma duplicada de paralelos).
   */
  toolActiveDurationMs?: number
  /** Tempo efetivo real de execução (intervalos ativos das transições de status do item). */
  executionDurationMs?: number
  /** Tempo em fila/pausa (fila inicial + intervalos em Planned/pausado), nunca negativo. */
  queueDurationMs?: number
  /** Primeiro início de execução efetiva derivado das transições de status. */
  executionStartedAtMs?: number
  /** Último fim de execução efetiva derivado das transições de status. */
  executionEndedAtMs?: number
  buckets: ItemInsightTimeBucket[]
  overlapsResolvedByUnion: boolean
  notes?: string[]
  /** União dos intervalos de workers concluídos, recortada à janela do item. */
  workersCompletedMs?: number
  /** Soma bruta das durações de todos os workers (esforço acumulado, sem união). */
  workersEffortMs?: number
  /** União dos intervalos de workers em curso até `nowMs`, sem sobrepor os concluídos. */
  inProgressMs?: number
  /**
   * Resíduo do tempo do item fora da união das fases medidas (workers concluídos ∪
   * workers em curso ∪ validador ∪ CI), sempre `>= 0`; nunca absorve worker em curso.
   */
  coordinationMs?: number
  /** Fases sem intervalos/eventos medidos (`workers`, `validator`, `ci`), em ordem canônica. */
  pendingPhases?: ItemInsightPendingPhase[]
}

export interface ItemInsightSkills {
  prescribed: ItemInsightPrescribedSkill[]
  read: ItemInsightReadSkill[]
  comparison: ItemInsightSkillComparison[]
  longReads: ItemInsightLongRead[]
}

export interface ItemInsightTriage {
  found: boolean
  sourceEventIds: number[]
  profile?: 'P' | 'M' | 'G'
  scout: 'used' | 'skipped' | 'unknown'
  strategy?: string
  stages: ItemInsightStage[]
  /** `true` somente quando há Manifesto de Divisão formal nos eventos do item. */
  hasFormalManifesto?: boolean
  /** Estágios reais detectados (manifesto formal ou rótulos/estágios dos workers). */
  detectedStagesCount?: number
  /** Workers reais acionados detectados no item. */
  detectedWorkersCount?: number
  /** Ondas/estágios paralelos distintos detectados nos workers. */
  detectedWavesCount?: number
}

export interface ItemInsightWorkers {
  total: number
  highContextCount: number
  items: ItemInsightWorker[]
}

/** Handoff do item com bot destino, alvo de abertura e workers filhos aninhados. */
export interface ItemInsightHandoff {
  id: string
  sessionId?: string
  chatId?: string
  messageId?: string
  handoffMessageId?: string
  sourceSessionId?: string
  parentSessionId?: string
  subject?: string
  depth?: number
  createdAtMs?: number
  targetBotId?: string
  targetBotName?: string
  targetBotFolder?: string
  targetBotHostId?: string
  botId?: string
  workspaceId?: string
  hostId?: string
  role?: 'handoff' | 'validator'
  completedAtMs?: number
  workerDispatchIds: string[]
  workers: ItemInsightWorker[]
}

/** PR resolvido do item (link formal ou evidência em closeNote/eventos/comentários/relatórios). */
export interface ItemInsightResolvedPr {
  url: string
  number?: number
  state?: 'open' | 'merged' | 'closed' | string
  ref?: string
  checks?: string
  source?: 'item-link' | 'close-note' | 'event' | 'comment' | 'worker-report'
}

/** Grupo de checklist de tarefas (`update_steps`/`todowrite`) de um ator participante do item. */
export interface ItemInsightTaskGroup {
  actorLabel: string
  actorKind: 'owner' | 'handoff' | 'worker' | 'validator'
  phaseLabel?: string
  sessionId?: string
  dispatchId?: string
  tasks: SessionTaskChecklist
}

/** Fluxo do item `Dono → Executor` resolvido contra bots existentes. */
export interface ItemInsightFlow {
  ownerBotId?: string
  ownerBotName?: string
  ownerBotFolder?: string
  executorBotId?: string
  executorBotName?: string
  executorBotFolder?: string
  hasHandoff: boolean
}

/** Insights reais do Drawer lidos sob demanda (browser-safe, sem saída de tools). */
export interface ItemInsights {
  itemNumber: number
  found: boolean
  generatedAtMs: number
  unavailable?: string[]
  error?: string
  ownerBotId?: string
  ownerBotName?: string
  ownerBotFolder?: string
  chatId?: string
  flow?: ItemInsightFlow
  handoffs?: ItemInsightHandoff[]
  workers: ItemInsightWorkers
  triage: ItemInsightTriage
  skills: ItemInsightSkills
  time: ItemInsightTime
  resolvedPr?: ItemInsightResolvedPr
  participants?: ItemInsightBotIdentity[]
  taskGroups?: ItemInsightTaskGroup[]
}
