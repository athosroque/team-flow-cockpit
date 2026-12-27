// Contratos de bots, chats, sessões, workers, tokens e telemetria do snapshot.
// Tudo aqui é JSON puro: nenhuma instância de classe, nenhum Date, nenhuma função.

export type AgentEngine = 'antigravity' | 'opencode' | 'other'

/** Qualidade do modelo real informado pelo host: esperado, omitido ou fora do padrão. */
export type ModelStatus = 'standard' | 'unspecified' | 'nonstandard'

export type TaskStatus =
  | 'needs-you'
  | 'in-progress'
  | 'reviewing'
  | 'waiting'
  | 'planned'
  | 'done'
  | 'blocked'

export type FlowStage =
  | 'spec'
  | 'autor'
  | 'review-local'
  | 'auditor'
  | 'integration'
  | 'release'
  | 'human-gate'

export type BotLiveState =
  | 'working'
  | 'reviewing'
  | 'waiting'
  | 'needs-you'
  | 'blocked'
  | 'idle'

export type WorkerState = 'working' | 'waiting' | 'succeeded' | 'failed'

/** Classificação distinta da atenção de um worker: permissão, crédito, erro ou ok. */
export type WorkerAttentionKind = 'permission' | 'credit' | 'error' | 'ok'

/** `Local` é o runtime onde o Orca Desktop roda; `SSH` é um host remoto pareado. */
export type HostKind = 'local' | 'ssh'

/**
 * Tokens de uma sessão/trecho: `input` é entrada nova (sem cache), `output` é saída;
 * cache lido/escrito, raciocínio e custo ficam separados de entrada/saída.
 */
export interface TokenUsageSummary {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  reasoning: number
  cost?: number
}

/** Uma rodada (mensagem assistant com tokens) de uma sessão nativa do opencode. */
export interface TokenRound {
  /** `message.time_created` em ms UTC. */
  atMs: number
  /** Entrada nova (`tokens.input`). */
  input: number
  /** Cache lido (`tokens.cache.read`): contexto reaproveitado da rodada passada. */
  cacheRead: number
  /** Cache escrito (`tokens.cache.write`), somado ao contexto da rodada. */
  cacheWrite: number
  /** Contexto da rodada = `input + cacheRead + cacheWrite`. */
  context: number
  /** Saída (`tokens.output`); raciocínio é campo separado e nunca entra aqui. */
  output: number
  /** `true` quando a rodada (> 1) perdeu o prompt cache e reenviou o contexto como entrada nova. */
  cacheMiss?: boolean
}

/** Rodada compacta: `[context, input, cacheRead, output, cacheWrite, dtSec, cacheMissBit]`. */
export type CompactRoundTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  0 | 1
]

/** Série de rodadas de um escopo (chat nativo atual ou janela de um worker). */
export interface TokenRoundSeries {
  /** Últimas rodadas em ordem cronológica (limitadas no payload; `total` conta todas). */
  rounds: TokenRound[]
  /** Representação compacta opcional no fio (`roundsTuples` + `roundsBaseAtMs`). */
  roundsTuples?: CompactRoundTuple[]
  roundsBaseAtMs?: number
  /** Total de rodadas do escopo (não só as enviadas em `rounds`). */
  total: number
  /** Mediana do contexto da rodada em todas as rodadas do escopo. */
  medianContext: number
  /** Pico do contexto da rodada no escopo. */
  peakContext: number
  /** Número (1-based) da rodada do pico. */
  peakRound: number
  /** Contexto da última rodada do escopo. */
  lastContext: number
  /** Quantidade de rodadas (> 1) com perda real de prompt cache no escopo. */
  missCount?: number
  /** `true` quando a série começa após um `/clear` (`providerContextBoundary`). */
  contextBoundary?: boolean
  /** `true` quando o escopo está limpo (pós-`/clear` ou virgem): 0 rodadas, contexto 0, sem cache residual. */
  clean?: boolean
  /** `providerContextBoundary.clearedAt` real (ms UTC) quando a limpeza veio de `/clear`. */
  clearedAtMs?: number
}

/** `completed` = fim registrado; `running` = em andamento (parcial); `no-end` = sem fim registrado. */
export type DispatchTimingStatus = 'completed' | 'running' | 'no-end'

/** Tempo e tokens de um despacho/worker, recortados pela janela real do despacho. */
export interface DispatchUsage {
  dispatchedAtMs?: number
  completedAtMs?: number
  timingStatus?: DispatchTimingStatus
  /** Estado bruto de `worker_dispatches.state` (ex.: `succeeded`, `stop_unknown`). */
  workerState?: string
  /** Estado bruto de `dispatch_contexts.status` (`completed`, `failed`, `dispatched`, ...). */
  dispatchStatus?: string
  /** Estado vivo reportado em `worker_dock_facts.state` (`ready`, `succeeded`, `failed`, ...). */
  dockState?: string
  /** Presença viva reportada em `worker_presence.presence` (`working`, `resting`, `prompt`, `gone`). */
  presence?: string
  /** Modelo real de `worker_dock_facts.model` sem o sufixo de esforço. */
  model?: string
  /** Esforço real separado do sufixo `#high`/`#max` de `worker_dock_facts.model`. */
  effort?: string
  /** Título da tarefa (`tasks.task_title`/`display_name`), quando registrado. */
  taskTitle?: string
  tokens?: TokenUsageSummary
  /** Rodadas (assistant com tokens) da janela do worker, para o mini gráfico individual. */
  rounds?: TokenRoundSeries
  /** `true` quando os tokens cobrem trecho parcial (em andamento ou sem fim registrado). */
  tokensPartial?: boolean
  /** Teto real de contexto (tokens) do modelo deste worker, quando conhecido. */
  modelContextLimit?: number
}

/** Chat de handoff delegado por `msg_<id>` (sessão criada no bot destinatário). */
export interface DelegatedSessionUsage {
  sessionId: string
  messageId: string
  sourceSessionId?: string
  subject?: string
  depth?: number
  createdAtMs?: number
  /** Alias explícito de `sessionId` (`chatId`/`data-chat-id` em `action:open-bot`). */
  chatId?: string
  /** Alias explícito de `sourceSessionId`: sessão que disparou o handoff. */
  parentSessionId?: string
  /** Alias explícito de `messageId` (`msg_...` do handoff). */
  handoffMessageId?: string
  /** Workspace real do handoff/workers filhos (`worker_dispatches.worktree_id`), quando registrado. */
  workspaceId?: string
  /** Bot destino resolvido deterministicamente contra os bots existentes. */
  targetBotId?: string
  targetBotName?: string
  targetBotFolder?: string
  targetBotHostId?: string
  /** Alias de `targetBotId` para ações de abertura do chat de handoff. */
  botId?: string
  /** Modelo real da sessão de handoff (`agent-session-domain.db`), quando conhecido. */
  model?: string
  effort?: string
  modelLabel?: string
  tokens?: TokenUsageSummary
  /** Rodadas (assistant com tokens) do chat de handoff na janela do item. */
  rounds?: TokenRoundSeries
  /** Teto real de contexto do modelo da sessão de handoff, quando conhecido. */
  modelContextLimit?: number
  tokensPartial?: boolean
  workerDispatchIds?: string[]
}

export type CostPricingStatus = 'reported' | 'estimated' | 'mixed' | 'unpriced'

export interface ProviderTokenCostSlice {
  tokens: TokenUsageSummary
  /** Custo real reportado pela fonte (ex.: `message.data.cost` do OpenCode). */
  reportedCostUsd?: number
  /** Custo estimado apenas via tabela pública oficial verificável (nunca inventado). */
  estimatedCostUsd?: number
  /** Total de tokens (`input + output + cacheRead + cacheWrite + reasoning`) com custo coberto. */
  pricedTokens: number
  /** Total de tokens sem tarifa oficial verificável. */
  unpricedTokens: number
  pricingStatus: CostPricingStatus
  /** Modelos distintos sem tarifa pública oficial verificável (ex.: `gemini-4-neon`). */
  unpricedModels?: string[]
  /** Campos não reportados pela fonte (ex.: `['thinking', 'cacheWrite']` no Antigravity). */
  missingFields?: Array<'thinking' | 'cacheWrite'>
}

export interface ItemCostBreakdown {
  opencode?: ProviderTokenCostSlice
  antigravity?: ProviderTokenCostSlice
  other?: ProviderTokenCostSlice
  /** `true` quando sessão `Home` compartilhada foi excluída da soma para evitar contaminação. */
  sharedHomeExcluded?: boolean
  /** Quantidade de sessões `Home` compartilhadas excluídas do cálculo do item. */
  excludedHomeCount?: number
}

/** Chat do bot principal que tocou o item (`creator_orca_session_id` dos despachos). */
export interface ItemPrincipalUsage {
  chatId?: string
  tokens?: TokenUsageSummary
  /** Rodadas (assistant com tokens) do chat principal na janela do item. */
  rounds?: TokenRoundSeries
  /** Referência deduplicada ao `chatRounds` do bot quando omitido no fio. */
  principalRoundsFromBotId?: string
  /** Teto real de contexto (tokens) do modelo do chat principal, quando conhecido. */
  modelContextLimit?: number
  /** `true` quando o chat principal foi excluído da soma por ser `Home` compartilhada. */
  excludedSharedHome?: boolean
}

/** Tempo e tokens de um item (em andamento ou finalizado), sempre a partir das fontes reais. */
export interface ItemUsage {
  /** Criação real em `bot-items.sqlite` (ms UTC). */
  createdAtMs?: number
  /** Fechamento real em `bot-items.sqlite` (ms UTC). */
  closedAtMs?: number
  /**
   * Início efetivo da execução (1º handoff/delegação ou 1º dispatch/worker), nunca
   * anterior a `createdAtMs`. Ausente enquanto o item está apenas na fila.
   */
  executionStartedAtMs?: number
  /** Tempo efetivo de execução (soma apenas intervalos ativos, sem pausas em Planned). */
  executionDurationMs?: number
  /** Tempo em fila/pausa (fila inicial + retornos para Planned/pausado). */
  queueDurationMs?: number
  /** `running` (em andamento), `closed` (finalizado) ou `unknown` (sem dado). */
  timeStatus?: 'running' | 'closed' | 'unknown'
  /** Total do item = soma dos workers (por janela) + bot principal + chats de handoff (sem duplicação). */
  tokens?: TokenUsageSummary
  /** `true` quando algum componente do total é parcial. */
  tokensPartial?: boolean
  /** Quebra de custo/tokens por provedor com status de tarifa (real, estimado ou sem tarifa oficial). */
  costBreakdown?: ItemCostBreakdown
  principal?: ItemPrincipalUsage
  /** Referência deduplicada ao `chatRounds` do bot quando omitido no fio. */
  principalRoundsFromBotId?: string
  /** Usos por dispatch ligado ao item (tempo/tokens de cada worker, direto ou delegado). */
  dispatches?: Record<string, DispatchUsage>
  /** Sessões/chats de handoff delegados por `msg_<id>` vinculados ao item. */
  delegatedSessions?: DelegatedSessionUsage[]
}

/** Registro de dispatch lido das fontes locais (inclui vínculo com o item). */
export interface LocalDispatchUsageRecord extends DispatchUsage {
  dispatchId: string
  taskId?: string
  itemUid?: string
  itemNumber?: number
  creatorSessionId?: string
}

/** Registro de item lido das fontes locais (tempo, tokens, principal e dispatches). */
export interface LocalItemUsageRecord extends ItemUsage {
  uid: string
  number: number
  ownerBotId: string
  chatId?: string
  dispatchIds?: string[]
}

/** Modelo/provedor atualmente selecionado numa sessão/chat do Orca. */
export interface SessionModelInfo {
  provider?: string
  model?: string
  effort?: string
  effortSource?: string
  /** `lastTurn.at` (ms UTC) da sessão, quando registrado. */
  lastTurnAtMs?: number
}

/** Categoria do Feed Temporal (a UI ainda aplica o filtro `all`). */
export type ActivityFeedCategory = 'handoffs' | 'workers' | 'items'

export type ActivityFeedEventKind =
  | 'handoff'
  | 'question'
  | 'reply'
  | 'worker_done'
  | 'escalation'
  | 'decision_gate'
  | 'merge_ready'
  | 'worker_start'
  | 'worker_finish'
  | 'item_created'
  | 'item_status'
  | 'item_closed'

/** Desfecho semântico de encerramento de worker no Feed Temporal. */
export type ActivityFeedOutcome = 'done' | 'canceled' | 'error'

/** Evento factual do Feed Temporal, sempre com timestamp real convertido para BRT. */
export interface ActivityFeedEvent {
  id: string
  category: ActivityFeedCategory
  kind: ActivityFeedEventKind
  /** Epoch ms UTC; nunca preenchido com "agora". */
  timestampMs: number
  /** `HH:MM:SS` em America/Sao_Paulo (GMT-3). */
  timeBrt: string
  /** `DD/MM/YYYY` em America/Sao_Paulo (GMT-3). */
  dateBrt: string
  /** Bot/handle resolvido por vínculo real no DB/snapshot; senão `desconhecido (<id curto>)`. */
  actorLabel: string
  targetLabel: string
  /** Resumo factual em 1 linha (<=110 chars). */
  summary: string
  /** Vínculo factual com item (somente quando existe no DB). */
  itemUid?: string
  itemNumber?: number
  itemOwnerBotId?: string
  /** Chave composta do Drawer (`itemCompositeKey`) quando o item está no snapshot. */
  itemKey?: string
  dispatchId?: string
  /** Texto completo legível do evento (cap por evento e orçamento global no feed). */
  detailText?: string
  /** `true` quando `detailText` foi movido para `activity:detail` (fora do snapshot quente). */
  hasDetail?: boolean
  /** Desfecho semântico real de encerramento de worker (`worker_done`/`worker_finish`). */
  outcome?: ActivityFeedOutcome
  /** Vínculo factual para abrir o Drawer/Worker/Chat no Orca. */
  botId?: string
  chatId?: string
  sessionId?: string
  workspaceId?: string
  worktreeBranch?: string
  worktreeIdentityKey?: string
  hostId?: string
  workerLabel?: string
}

export type WorkerToolLogStatus = 'live' | 'ok' | 'error'

/** Entrada factual do mini-log de tools de um worker ativo. */
export interface WorkerToolLogEntry {
  timestampMs: number
  /** `HH:MM:SS` em America/Sao_Paulo (GMT-3). */
  timeBrt: string
  tool: string
  /** Argumento/alvo principal em 1 linha (<=70 chars). */
  target: string
  /** `live` só para a ação ao vivo do `worktree ps`; `ok`/`error` pelo registro real da tool. */
  status: WorkerToolLogStatus
}

/** `telemetryAvailable: false` = sem telemetria local (nunca significa "0 ações"). */
export interface WorkerToolLogState {
  telemetryAvailable: boolean
  /** Até 5 entradas, ordenadas da mais recente para a mais antiga. */
  entries: WorkerToolLogEntry[]
  /**
   * Tempo ativo em tools observado no recorte do worker (janela entre o 1º e o último
   * evento real de tool, incluindo a ação `live`), em ms. Distinto do tempo corrido do
   * worker/item; ausente quando não há ao menos 2 eventos ou não há telemetria.
   */
  toolActiveDurationMs?: number
}

/** Status de uma etapa do checklist de tarefas da sessão (`update_steps`/`todowrite`). */
export type TaskChecklistStepStatus = 'done' | 'in_progress' | 'pending' | 'skipped' | 'failed';

/** Ferramenta de origem do checklist (`update_steps` ou `todowrite`). */
export type TaskChecklistSource = 'update_steps' | 'todowrite';

/** Etapa normalizada do checklist (título limpo e truncado em `MAX_TASK_TITLE_CHARS`). */
export interface TaskChecklistStep {
  title: string;
  status: TaskChecklistStepStatus;
}

/** Checklist da sessão vindo da última tool-call `update_steps`/`todowrite` pós-`/clear`. */
export interface SessionTaskChecklist {
  done: number;
  total: number;
  currentTitle?: string;
  steps?: TaskChecklistStep[];
  truncated?: boolean;
  summaryOnly?: boolean;
  updatedAtMs?: number;
  source?: TaskChecklistSource;
}

/** Dados locais de tempo/tokens agregados pelo worker (JSON puro; nunca vai inteiro ao painel). */
export interface LocalUsageSnapshot {
  /** chatId (lowercase) -> modelo/provedor selecionado na sessão do Orca. */
  sessionModels?: Record<string, SessionModelInfo>
  /** sessionId (lowercase) -> checklist de tarefas da sessão (`update_steps`/`todowrite`). */
  sessionTasks?: Record<string, SessionTaskChecklist>
  /** chatId (lowercase) -> tokens acumulados da(s) sessão(ões) nativa(s) do chat. */
  chatTokens: Record<string, TokenUsageSummary>
  /** chatId (lowercase) -> rodadas da(s) sessão(ões) nativa(s) atual(is) do chat; `clean: true` = pós-`/clear`/virgem (0 rodadas). */
  chatRounds: Record<string, TokenRoundSeries>
  /** chatId (lowercase) -> `true` quando a fonte local foi lida ou a sessão está limpa (pós-`/clear`/virgem). */
  chatTelemetryAvailable?: Record<string, boolean>
  /** dispatchId -> tempo/tokens recortados pela janela do despacho. */
  dispatches: Record<string, LocalDispatchUsageRecord>
  /** uid do item -> uso do item. */
  itemsByUid: Record<string, LocalItemUsageRecord>
  /** `${ownerBotId.toLowerCase()}#${number}` -> uso do item. */
  itemsByKey: Record<string, LocalItemUsageRecord>
  /** Últimos até 25 eventos do Feed Temporal (mais recente primeiro). */
  activityFeed?: ActivityFeedEvent[]
  /** Mini-log das últimas 5 tools por dispatchId de worker ativo. */
  workerToolLogs?: Record<string, WorkerToolLogState>
}

/** `worker` é um dispatch orquestrado; `session` é um chat/sessão viva sem Item formal. */
export type ExecutionKind = 'worker' | 'session'

/** Como o painel deve carregar a imagem. `data` já vai em base64; `asset` é relativo ao plugin. */
export interface AvatarSource {
  kind: 'data' | 'asset' | 'fallback'
  /** `data:image/png;base64,...`, `assets/bot-mascots/E1.svg` ou null quando só há iniciais. */
  src: string | null
}

/** Subagente aninhado de uma execução (`agents[].children` em `worktree ps`). */
export interface WorkerChild {
  id: string
  name: string
  /** Nome integral do subagente (sem corte de 80 chars), para tooltip. */
  fullName?: string
  agent: string
  state: string
  toolName?: string
  toolInput?: string
  /** Ferramenta integral do subagente (`toolName: toolInput`), para tooltip. */
  fullToolText?: string
  startedAtMs?: number
}

export interface WorkerExecution {
  dispatchId: string
  taskId: string
  parentBotId: string
  parentBotName: string
  /** Legado opcional: o painel resolve o avatar pelo `snapshot.bots` usando `parentBotId`. */
  parentBotAvatar?: AvatarSource
  /** Motor do worker, normalmente `opencode`. */
  agent: AgentEngine
  agentIconSrc: string | null
  modelLabel: string
  /** Classificação visual do modelo real (`provider/model`) para destaque no painel. */
  modelStatus?: ModelStatus
  /** Esforço vivo/salvo da sessão (`orca agent list`/`bot chats`); nunca vem de config/bot.json. */
  effort?: string | null
  /** Origem do esforço (`default` = padrão do modelo); nulo/ausente em builds antigos. */
  effortSource?: string | null
  /** Rótulo genérico do host: `Local` ou `SSH`. */
  host: string
  /** Id do host na Host API (`local`, `runtime:<envId>`, ...), usado em `workspace.open({ hostId })`. */
  hostId?: string
  /** Tipo do host para filtros: `local` (runtime do Orca) ou `ssh` (remoto pareado). */
  hostKind?: HostKind
  /** Nome real do ambiente remoto (ex.: `paired-workstation`), para tooltip. */
  hostDetail?: string
  workspaceLabel: string
  state: WorkerState
  /** Estado bruto original do worker/dispatch (`stopped`, `stop_unknown`, `in_progress`, ...). */
  rawState?: string
  /** Liveness bruto de `orchestration worker-list` (`live`, `exited`, ...); ausente em snapshots antigos. */
  liveness?: string
  startedAtMs: number
  progressHint?: string
  /** Progresso integral (sem corte), para tooltip. */
  fullProgressHint?: string
  /** Ferramenta em execução no agente vivo (`toolName` de `worktree ps`). */
  toolName?: string
  /** Entrada da ferramenta, cortada em <=120 chars. */
  toolInput?: string
  /** Texto integral da ferramenta (nome + entrada completa), para tooltip. */
  fullToolText?: string
  /** Última mensagem do assistente, cortada em <=160 chars. */
  lastMessage?: string
  /** Última mensagem integral do assistente, para tooltip. */
  fullLastMessage?: string
  /** Início do estado atual do agente (`stateStartedAt` / `startedAt`). */
  stateStartedAtMs?: number
  /** Última saída de texto do worktree, para detectar trava. */
  lastOutputAtMs?: number
  /** Última rodada estruturada real (OpenCode `rounds[].atMs`), para silêncio sem falso positivo. */
  lastRoundAtMs?: number
  /** Última tool estruturada real (`toolLog.entries[].timestampMs`). */
  lastToolAtMs?: number
  /** Último turno/atualização da sessão estruturada (`sessionModels[].lastTurnAtMs`). */
  sessionUpdatedAtMs?: number
  /** `true` quando roda em sessão estruturada/host-owned sem PTY legível (`structworker_*`). */
  structuredHostOwned?: boolean
  /** Worktree em `status: "permission"` (aguardando aprovação no Terminal). */
  permissionBlocked?: boolean
  /** Agente marcado como `interrupted`. */
  interrupted?: boolean
  /** Categorias de atenção reportadas por `worker-show` (ex.: `permission`). */
  attentionCategories?: string[]
  /** Classificação distinta de atenção (permissão, crédito, erro ou ok). */
  attentionKind?: WorkerAttentionKind
  /** Resumo curto do motivo da falha (tooltip e nó do grafo). */
  failureSummary?: string
  /** Subagentes aninhados (até 6 por execução). */
  children?: WorkerChild[]
  /** `worker` (padrão quando ausente) ou `session` para chat vivo sem dispatch/Item. */
  kind?: ExecutionKind
  /** Chat aberto que originou uma sessão viva. */
  chatId?: string
  /** Sessão/criador que originou o dispatch (`creator_orca_session_id` normalizado), quando registrado. */
  creatorSessionId?: string
  /** Sessão Orca remetente do handoff real (`messages.from_handle`), para abrir o chat de origem. */
  originSessionId?: string
  /** Sessão Orca do agente deste worker (`orcaSessionId`/`worktree ps`), para focar a aba direto. */
  agentSessionId?: string
  /** `true` quando a sessão é a Home do próprio bot (já exibida no topo do card, sem subcard). */
  homeChat?: boolean
  /** Título do chat/sessão ou da tarefa do worker, vindo de `orca bot chats` / `links[].title`. */
  title?: string
  /** Título integral (sem corte), para tooltip. */
  fullTitle?: string
  /** Pedido/prompt da sessão Home (`agent.prompt` ou `chat.lastAsked`), cortado para exibição. */
  prompt?: string
  /** Pedido/prompt integral, para tooltip. */
  fullPrompt?: string
  /** Número do item dono que contém este dispatch. */
  itemNumber?: number
  /** Título do item dono que contém este dispatch. */
  itemTitle?: string
  /** Workspace real, para a ação "Ir para Workspace". */
  workspaceId?: string
  worktreeBranch?: string
  /** `worktree.identity.key`, para abrir o workspace com precisão. */
  worktreeIdentityKey?: string
  /** `true`/`false` quando a existência da worktree foi conferida no disco local. */
  worktreeExists?: boolean
  /** Terminal/handle associado ao worker (`structworker_<uuid>`), quando o host reporta. */
  terminal?: string
  /** Handle alternativo do worker (`structworker_<uuid>`), quando o host reporta. */
  handle?: string
  /** Tempo/tokens reais do worker (fontes locais; ausente quando não há dado). */
  usage?: DispatchUsage
  /**
   * Série isolada de rodadas desta execução apenas: janela do dispatch (worker) ou
   * chat nativo do handoff (`kind === 'session'`), nunca somada/emprestada do Home ou de outra execução.
   */
  rounds?: TokenRoundSeries
  /** Tokens isolados desta execução (mesma janela/fonte de `rounds`). */
  tokens?: TokenUsageSummary
  /** Teto real de contexto (tokens) do modelo desta execução, quando conhecido. */
  modelContextLimit?: number
  /** Rodadas com perda real de prompt cache nesta execução (0 quando há série). */
  cacheMisses?: number
  /** Mini-log das últimas 5 tools (somente workers ativos; `telemetryAvailable` explícito). */
  toolLog?: WorkerToolLogState
  /**
   * Ação/tool atual resumida (<=90 chars, ex.: `Terminal · npx ...`), somente para
   * workers em execução; removível sob pressão de budget do snapshot.
   */
  currentTool?: string
  /** Checklist da sessão do worker ou chat paralelo em execução, quando houver. */
  tasks?: SessionTaskChecklist
  /** `dispatch.status` bruto quando disponível (`completed`, `failed`, `dispatched`, ...). */
  status?: string | null
  /** Fim real da execução em ms/ISO (`dispatch.completedAt`/`finishedAt`), quando o host expõe. */
  finishedAt?: number | string | null
}

/** Metadados factuais de um chat do bot (Home ou chat paralelo `--chat new`). */
export interface BotChatRef {
  /** Id da sessão/chat (`bot chats --all --json`) usado para abrir o chat e casar telemetria. */
  sessionId: string
  /** Título factual do chat, limitado para o payload. */
  title?: string
  /** `true` somente para a Home do bot (`home: true` ou título Home legado). */
  isHome: boolean
  /** Última atividade real do chat em BRT (`DD/MM/YYYY HH:MM BRT`, America/Sao_Paulo). */
  lastActivityAt?: string
  /** Mesmo instante em ms UTC (epoch), para ordenação/comparação. */
  lastActivityAtMs?: number
  /** `true`/`false` quando a telemetria local foi conferida; ausente em host remoto/sem leitura local. */
  hasLocalTelemetry?: boolean
}

/** Chat paralelo `--chat new` (nunca a Home) mais recente/ativo com telemetria local. */
export interface RecentNonHomeChat {
  /** Id do chat/sessão (`bot chats --all --json`), usado em `bot.open({ chatId })`. */
  sessionId: string
  /** Alias explícito do mesmo id para ações que usam `chatId` (`open-actions.ts`). */
  chatId: string
  /** Título real do chat no Orca. */
  title?: string
  /** Workspace vinculado ao chat quando resolvível (`workspace.open`). */
  workspaceId?: string
  /** Host do bot/chat para `bot.open({ hostId })`. */
  hostId?: string
  /** Contexto da última rodada (tokens) do chat, quando há rodadas. */
  contextTokens?: number
  /** Teto real de contexto do modelo do chat, quando conhecido. */
  contextLimit?: number
  /** Percentual do teto usado na última rodada (`contextTokens / contextLimit * 100`). */
  contextPct?: number
  /** Total de rodadas do chat (`0` quando só ativo/sem rodadas). */
  roundsCount: number
  /** Tokens acumulados do chat, quando houver. */
  tokens?: TokenUsageSummary
  /** Série de rodadas do chat para o indicador secundário. */
  rounds?: TokenRoundSeries
  /** Última atividade real do chat em ms UTC. */
  activityAtMs?: number
  /** Última atividade real do chat em ms UTC (alias explícito de `activityAtMs`). */
  lastActivityAtMs?: number
  /** Última atividade real do chat em BRT (`DD/MM/YYYY HH:MM BRT`). */
  activityAt?: string
  /** `true` quando o chat está aberto/ativo no Orca (não significa execução em andamento). */
  isActive: boolean
  /** `true` quando o chat está executando agora (`working`/`running`) ou listado nas linhas ativas/subcards do bot. */
  isRunning?: boolean
  /** `active` (chat aberto) ou `recent` (chat fechado com telemetria). */
  status: 'active' | 'recent'
  /** Rótulo do modelo real do chat, quando conhecido. */
  modelLabel?: string
  /** Sessão Orca remetente quando este chat é um handoff real (`messages.from_handle`). */
  originSessionId?: string
  /** Checklist da sessão do chat paralelo, quando houver. */
  tasks?: SessionTaskChecklist
}

export interface BotNode {
  id: string
  folder: string
  name: string
  roleLabel: string
  /** Texto completo da specialty sem corte de 120 chars, para tooltip do subtítulo. */
  fullRoleLabel?: string
  agent: AgentEngine
  /** Motor bruto real do bot (ex.: `claude`, `codex`, `opencode/opencode-go/...`) para exibição fiel. */
  rawAgent?: string
  /** Modelo real declarado em `bot.json` (`config.launch.model`), quando presente. */
  launchModel?: string
  /** Esforço real declarado em `bot.json` (`config.launch.options.effort`), quando presente. */
  launchEffort?: string
  /** Esforço vivo/salvo do chat (`orca bot chats`/`orca agent list`); nunca vem de config/bot.json. */
  effort?: string | null
  /** Origem do esforço (`default` = padrão do modelo); nulo/ausente em builds antigos. */
  effortSource?: string | null
  modelLabel: string
  /** Classificação visual do modelo real (`provider/model`) para destaque no painel. */
  modelStatus?: ModelStatus
  avatar: AvatarSource
  accentHex: string
  liveState: BotLiveState
  activeChatsCount: number
  activeWorkers: WorkerExecution[]
  openItemsCount: number
  needsYouCount: number
  /** Bot pausado no Orca (`bot list --json` -> `paused`). */
  paused?: boolean
  /** Conectores vinculados ao bot (`linked`, ex.: `GitHub`). */
  linked?: string[]
  /** Host dono do bot na Host API (`local`, `runtime:<envId>`), para `bot.open({ hostId })`. */
  hostId?: string
  /** Tipo do host do bot: `local` ou `ssh` (para filtros e tooltips). */
  hostKind?: HostKind
  /** Nome real do ambiente remoto, para tooltip. */
  hostDetail?: string
  /** Nome universal do ambiente remoto vindo do Orca (`server.name` ou `server.on`); ausente em local/fallback SSH. */
  hostEnvironment?: string
  /** Tokens acumulados da sessão nativa do chat exibido no card (Home ou chat aberto). */
  chatTokens?: TokenUsageSummary
  /** Rodadas da sessão nativa atual do chat exibido (mesmo escopo de `chatTokens`). */
  chatRounds?: TokenRoundSeries
  /** Chat cuja sessão nativa originou `chatTokens`, para tooltip. */
  chatUsageId?: string
  /**
   * `true` quando o chat de escopo tem fonte local de telemetria legível ou está limpo
   * (pós-`/clear`/virgem); `false` quando a fonte não existe/não pôde ser lida.
   * Ausente em snapshots antigos.
   */
  chatTelemetryAvailable?: boolean
  /** Provedor vivo do chat Home (`opencode`, `antigravity`, `claude`, ...), quando conhecido. */
  liveProvider?: string
  /** Teto real de contexto (tokens) do modelo selecionado, quando conhecido. */
  modelContextLimit?: number
  /** Escopo de exibição das métricas (`Home` ou título do chat). */
  chatScopeLabel?: string
  /** Última atividade conhecida do chat de escopo (ms UTC). */
  chatLastActivityAtMs?: number
  /** Último pedido conhecido no chat Home (`chat.lastAsked`), para a linha compacta do card. */
  chatLastAsked?: string
  /**
   * Chat da telemetria/gráfico principal do card: sempre a Home quando o bot tem Home
   * (pós-`/clear` ou virgem = Home limpa `0%`/0 rodadas); sem Home, o mais recente com
   * telemetria local válida. Nunca cai em `--chat new` quando há Home.
   */
  telemetryChat?: BotChatRef
  /** Chat mais recente do bot por atividade real; pode não ter telemetria e diferir de `telemetryChat`. */
  latestChat?: BotChatRef
  /** `true` quando `telemetryChat` foi omitido no fio por ser idêntico a `latestChat`. */
  telemetryChatSameAsLatest?: boolean
  /**
   * Chat `--chat new` (não-Home) mais recente/ativo com telemetria local, exposto separado
   * da telemetria principal (sempre ancorada na Home). Ausente quando não há elegível.
   */
  recentNonHomeChat?: RecentNonHomeChat
  /** Todos os chats não-Home ativos/com workers vinculados (em ordem de atividade); `recentNonHomeChat` mantém o principal por retrocompatibilidade. */
  activeNonHomeChats?: RecentNonHomeChat[]
  /**
   * Indicador factual de telemetria local: `false` só quando nenhum chat/sessão do bot
   * tem telemetria local válida; `true` quando ao menos um tem (inclusive Home limpa
   * pós-`/clear` ou virgem); ausente em host remoto/sem leitura.
   */
  hasLocalTelemetry?: boolean
  /** Última atividade real do bot em ms UTC (máximo entre todos os chats e workers/dispatches). */
  lastActivityAtMs?: number
  /** Última atividade real do bot em BRT (`DD/MM/YYYY HH:MM BRT`). */
  lastActivityAt?: string
  /** Checklist da sessão Home do bot, somente quando há etapas. */
  homeTasks?: SessionTaskChecklist
}
