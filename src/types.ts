// Contratos do snapshot que o worker agrega e envia aos painéis.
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

export interface SystemMetricsSnapshot {
  atMs: number
  worker: {
    rssBytes: number
    cpuPercent: number | null
  }
  host: {
    totalMemBytes: number
    freeMemBytes: number
    usedMemBytes: number
    memoryUsagePercent: number
    cpuPercent: number | null
    cpuCount: number
  }
}

export interface MemoryDiagnosticsParsed {
  appMemoryBytes: number | null
  appPrivateMemoryBytes: number | null
  appCpu: number | null
  totalMemoryBytes: number | null
  totalPrivateMemoryBytes: number | null
  totalCpu: number | null
  host: MemoryDiagnosticsHost | null
  worktreesCount: number | null
  collectedAtMs: number | null
  collectedAtBrt: string | null
}

export interface MemoryDiagnosticsHost {
  totalMemoryBytes: number | null
  freeMemoryBytes: number | null
  availableMemoryBytes: number | null
  usedMemoryBytes: number | null
  memoryUsagePercent: number | null
  cpuCoreCount: number | null
  loadAverage1m: number | null
}

export interface MemoryDiagnosticsSide extends MemoryDiagnosticsParsed {
  ok: boolean
  error?: string
}

export interface MemoryDiagnosticsResult {
  measuredAtMs: number
  measuredAtBrt: string
  local: MemoryDiagnosticsSide
  remote: MemoryDiagnosticsSide
  remoteEnvironment: string
}

/** Estado de uma fonte de dados servida do último valor válido (cache degradado/expirado). */
export interface DegradationSourceInfo {
  /** Chave interna da consulta (ex.: `items:remote:Bot`). */
  key: string
  state: 'degraded' | 'expired'
  /** Idade do último valor válido em ms. */
  ageMs: number
  /** Idade máxima permitida antes de descartar o valor antigo. */
  maxAgeMs: number
  ttlMs: number
}

/** Metadado estruturado de degradação/idade por fonte, exposto no snapshot. */
export interface SnapshotDegradation {
  degraded: boolean
  sources: DegradationSourceInfo[]
}

export type PanelLanguageSetting = 'auto' | 'en' | 'pt-BR'

export interface PairedServerSummary {
  id: string
  name: string
  selector: string
}

/** Limiares do cockpit para alertas de memória e saída parada. */
export interface CockpitThresholds {
  memoryWarnPct: number
  memoryDangerPct: number
  staleOutputSeconds: number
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

export interface AlertsSnoozeState {
  snoozedUntilMs: number | null
}

export interface TelemetryAlertsState {
  failureOptIn: boolean
  staleOptIn: boolean
  snoozedUntilMs: number | null
}

export interface TelemetrySnapshot {
  generatedAtMs: number
  /** Sobe a cada snapshot diferente; o painel pode usar para pular repinturas. */
  revision: number
  /** Versão dos assets estáticos (`assets:bots`) quando o snapshot compacta avatares/metadados. */
  assetsVersion?: string
  bots: BotNode[]
  /** Mapa sessionId (UUID lowercase, sem `orca_session_id:`) -> bot dono da sessão. */
  sessionBots: Record<string, BotSessionRef>
  items: TaskFlowItem[]
  edges: FlowEdge[]
  summary: FlowSummary
  warnings: string[]
  /** Resumo curto (JSON-safe) da última falha do bridge CLI, quando recente. */
  diagnostics?: string
  /** Metadado estruturado das fontes degradadas/expiradas no ciclo atual. */
  degradation?: SnapshotDegradation
  /** Últimos até 25 eventos do Feed Temporal BRT (mais recente primeiro). */
  activityFeed?: ActivityFeedEvent[]
  systemMetrics?: SystemMetricsSnapshot
  /** Limiares configurados para alertas do cockpit (memória e saída parada). */
  thresholds?: CockpitThresholds
  /** Nome de exibição do operador humano (setting/overlay local), quando configurado. */
  ownerName?: string
  /** Rótulo do ambiente remoto configurado (setting/overlay local), quando houver. */
  remoteLabel?: string
  /** Rótulos customizados de estágio vindos do overlay local. */
  stageLabels?: Record<string, string>
  /** Preferência de idioma do painel (`auto` | `en` | `pt-BR`). */
  language?: PanelLanguageSetting
  /** Servidores pareados conhecidos localmente (preenchido no estado vazio para opt-in). */
  pairedServers?: PairedServerSummary[]
  /** Estado dos alertas desktop opt-in e do silenciamento temporário. */
  alertsState?: TelemetryAlertsState
}

export interface BotFsRecord {
  folder: string
  id: string
  name: string
  agent: string
  /** Motor bruto real do bot (ex.: `claude`, `codex`), preservado para não exibir `other` cru. */
  rawAgent?: string
  /** Modelo real declarado em `bot.json` (`config.launch.model`), quando presente. */
  launchModel?: string
  /** Esforço real declarado em `bot.json` (`config.launch.options.effort`), quando presente. */
  launchEffort?: string
  avatarRaw: string | null
  avatarColor: string | null
  generatedOverMascot: string | null
  avatarRevision: number | null
  avatarPngPath: string | null
  avatarMtimeMs: number | null
  avatarSize: number | null
  avatar: AvatarSource
  /** Specialty completa vinda do CLI, sem truncamento de 120 chars. */
  fullRoleLabel?: string
  /** Tipo do host do bot vindo do CLI (`local` / `ssh`). */
  hostKind?: HostKind
  /** `true` quando o bot está pausado no CLI (`bot list --json`). */
  paused?: boolean
  /** Conectores vinculados ao bot no CLI (`bot list --json`). */
  linked?: string[]
}

export interface BotMeta {
  id: string
  name: string
  agent: string
  specialty?: string
  /** Avatar cru vindo do `orca bot list --json` (ex.: `mascot:A1`), quando o CLI enviar. */
  avatar?: string | null
  /** Cor de destaque do avatar vinda do CLI, quando enviada. */
  avatarColor?: string | null
  chatsCount?: number
  paused?: boolean
  linked?: string[]
  /** Host dono do bot na Host API (`local`, `runtime:<envId>`), para `bot.open({ hostId })`. */
  hostId?: string
  /** Tipo do host do bot: `local` ou `ssh`. */
  hostKind?: HostKind
  /** Nome real do ambiente remoto, para tooltip. */
  hostDetail?: string
  /** Nome universal do ambiente remoto (`server.name` ou `server.on` do Orca). */
  hostEnvironment?: string
}

/** `links[].pr` pode vir como URL (`string`), objeto estruturado ou `null` no JSON real. */
export interface RawItemPrLink {
  shown?: boolean
  ref?: string
  number?: number
  url?: string
  state?: string | null
  checks?: string | null
  review?: string | null
  title?: string | null
  worktreeId?: string | null
}

export interface RawItemLink {
  kind: string
  ref?: string
  url?: string
  title?: string | null
  state?: string | null
  latest?: string | null
  report?: { subject?: string; body?: string } | null
  pr?: string | RawItemPrLink | null
  agent?: string | null
  host?: string | null
  startedAt?: number | null
  settledAt?: number | null
  reason?: string | null
}

/** `question` pode vir como texto ou objeto estruturado (`bot item list --json`). */
export interface RawItemQuestion {
  eventId?: string
  text?: string | null
  gist?: string | null
  decisions?: unknown[] | null
  questions?: unknown[] | null
  question?: string | null
  prompt?: string | null
}

export interface RawItem {
  number: number
  title: string
  status: string
  description?: string | null
  doneMeans?: string | null
  snoozedUntil?: number | null
  question?: string | RawItemQuestion | null
  wait?: { text?: string; at?: number } | null
  links?: RawItemLink[]
  chat?: { id?: string; title?: string; kind?: string } | null
  assignee?: { kind?: string; botId?: string; name?: string } | null
  owner?: { botId?: string; name?: string } | null
  updatedAt?: number
  lastActivityAt?: number
  /** Criação do item em ms desde a época, usada no nó inicial do grafo. */
  createdAt?: number
}

export interface RawWorker {
  dispatchId: string
  taskId: string
  state: string
  outcome?: string | null
  liveness?: string | null
  /** Estado terminal bruto de `terminal_state`/`terminalState` quando reportado. */
  terminalState?: string | null
  /** `dispatch.status` bruto quando o coletor expõe (`completed`, `failed`, `dispatched`, ...). */
  status?: string | null
  /** Fim real do dispatch em ms/ISO quando disponível. */
  finishedAt?: number | string | null
  agent?: string | null
  workspace?: string | null
  host?: string | null
  /** Host id canônico já resolvido (`runtime:<envId>`), quando o coletor sabe. */
  hostId?: string | null
  /** Rótulo de exibição normalizado pelo coletor (`Local` / `SSH`). */
  hostLabel?: string | null
  /** Nome real do ambiente remoto (ex.: `paired-workstation`). */
  hostDetail?: string | null
  /** Terminal associado ao worker no runtime local, quando reportado. */
  terminal?: string | null
  /** Handle do worker (`structworker_<uuid>`), quando o host expõe. */
  handle?: string | null
  /** `true`/`false` quando o caminho da worktree do worker foi conferido no disco local. */
  workspacePathExists?: boolean
  /** Origem da coordenação (ex.: `backend`), quando reportada. */
  coordinatedFrom?: string | null
  startedAt?: number | null
}

export interface RawWorktreeAgent {
  state?: string
  agentType?: string
  /** Metadados opcionais de sessão/transcript quando o host os expõe. */
  agent?: string | null
  model?: string | null
  provider?: string | null
  prompt?: string | null
  lastAssistantMessage?: string | null
  toolName?: string | null
  toolInput?: string | null
  stateStartedAt?: number | null
  startedAt?: number | null
  /** Última atividade do agente estruturado (`updatedAt` em `worktree ps`). */
  updatedAt?: number | null
  /** `true` quando o agente roda num host estruturado (não é só um PTY bash). */
  structuredHostOwned?: boolean
  interrupted?: boolean
  mainAgent?: { state?: string; outcome?: string } | null
  taskTitle?: string | null
  conversationName?: string | null
  /** Endereço/handle do agente em `worktree ps` (ex.: `orca_session_id:<uuid>`). */
  address?: string | null
  /** ID de sessão do Orca do agente em `worktree ps`, com ou sem prefixo `orca_session_id:`. */
  orcaSessionId?: string | null
  /** Terminal associado ao agente quando o `worktree ps` expõe (`--terminal orca_session_id:<uuid>`). */
  terminal?: string | null
  children?: RawWorktreeAgent[]
}

export type RawWorktreeStatus = 'working' | 'idle' | 'permission' | 'done' | 'active' | 'inactive'

export interface RawWorktree {
  worktreeId: string
  bot?: string | null
  botHome?: boolean
  path?: string | null
  hostId?: string | null
  /** Rótulo de exibição normalizado pelo coletor (`Local` / `SSH`). */
  hostLabel?: string | null
  /** Nome real do ambiente remoto (ex.: `paired-workstation`). */
  hostDetail?: string | null
  /** Identidade estável do worktree (`identity.key`), usada para abrir o workspace. */
  identity?: { key?: string | null } | null
  branch?: string | null
  displayName?: string | null
  /** `true`/`false` quando o caminho da worktree foi conferido no disco local. */
  pathExists?: boolean
  /** `status: "working"` (ou similar) reportado por `orca worktree ps`. */
  status?: RawWorktreeStatus | string | null
  workspaceStatus?: string | null
  lastActivityAt?: number | null
  lastOutputAt?: number | null
  linkedItems?: unknown[] | null
  agents?: RawWorktreeAgent[]
}

/** Bot dono de uma sessão do Orca (`sessionBots` no snapshot). Referência leve: sem avatar embutido. */
export interface BotSessionRef {
  botId: string
  botName: string
  /** Legado opcional: o consumidor resolve o avatar via `snapshot.bots` por `botId`. */
  avatar?: AvatarSource
  accentHex: string
  /** Última vez (ms) que a sessão foi vista numa fonte atual; usado para TTL/LRU. */
  lastSeenAtMs?: number
}

/** Um chat de bot como `orca bot chats --bot '<nome>' --json` devolve. */
export interface RawBotChat {
  id?: string
  title?: string
  lastActivityAt?: number | null
  home?: boolean
  self?: boolean
  closed?: boolean
  lastAsked?: string | null
  lastSaid?: string | null
  /** SessionId do Orca do chat (`orca_session_id:<uuid>` ou UUID), quando o host envia. */
  orcaSessionId?: string | null
  /** Modelo vivo/salvo do chat (`orca bot chats --json`); null/ausente quando desconhecido. */
  model?: string | null
  /** Esforço vivo/salvo do chat (`orca bot chats --json`); null/ausente quando desconhecido. */
  effort?: string | null
  /** Origem do esforço (`default` = padrão do modelo); null/ausente quando desconhecido. */
  effortSource?: string | null
  /** Provedor vivo do chat (`records.options.model` em `agent-session-domain.db`), quando conhecido. */
  provider?: string | null
}

/** Um agente/chat listado por `orca agent list --json`. */
export interface RawAgentInfo {
  orcaSessionId?: string | null
  kind?: string | null
  agent?: string | null
  state?: string | null
  worktreeId?: string | null
  workspace?: string | null
  repo?: string | null
  hostId?: string | null
  paneKey?: string | null
  title?: string | null
  lastAssistantMessage?: string | null
  /** Modelo vivo/salvo da sessão (`orca agent list --json`); null/ausente quando desconhecido. */
  model?: string | null
  /** Esforço vivo/salvo da sessão (`orca agent list --json`); null/ausente quando desconhecido. */
  effort?: string | null
  /** Origem do esforço (`default` = padrão do modelo); null/ausente quando desconhecido. */
  effortSource?: string | null
  updatedAt?: number | null
}

export interface WorkerShowInfo {
  dispatchId: string
  progressNote?: string
  requiresAction?: boolean
  activity?: string
  attentionCategories?: string[]
  /** `provider/model` real de `worker-show --full` (projection.provider / launch.effective). */
  providerModel?: string
  /** `dispatch.status` real (`completed`, `failed`, `dispatched`, ...). */
  dispatchStatus?: string
  /** `worker.state` real (`succeeded`, `failed`, `working`, ...). */
  workerState?: string
  /** `dispatch.completedAt` convertido em ms UTC quando existe. */
  finishedAtMs?: number
}

/** Overlay local opcional carregado de `localOverlayPath` quando explicitamente configurado. */
export interface LocalOverlay {
  botRoles?: Record<string, string>
  botAccents?: Record<string, string>
  botStages?: Record<string, string>
  stageLabels?: Record<string, string>
  /** Valores já reduzidos a `data:image/png;base64,...` pelo carregador do overlay. */
  botAvatars?: Record<string, string>
  remoteLabel?: string
  /** Ambiente remoto pareado usado quando o setting `targetEnvironment` está vazio. */
  targetEnvironment?: string
  ownerName?: string
  memoryWarnPct?: number
  memoryDangerPct?: number
  staleOutputSeconds?: number
}

export interface BuildInput {
  now: number
  showDoneHours: number
  bots: BotFsRecord[]
  botMeta: BotMeta[]
  /** Itens por chave inequívoca do bot (`bot.id`, `${scope}:${name}` ou nome legado). */
  itemsByBotName: Record<string, RawItem[]>
  workers: RawWorker[]
  worktrees: RawWorktree[]
  workerShows: Record<string, WorkerShowInfo>
  /** Chats por bot (id/escopo:nome): título/prompt da sessão viva e `model` do card. */
  botChats?: Record<string, RawBotChat[]>
  /** Agentes/chats de `orca agent list --json` (modelo vivo/salvo por sessão). */
  orcaAgents?: RawAgentInfo[]
  /** Mapa `sessionId -> bot` do snapshot anterior, reaproveitado para não multiplicar spawns. */
  previousSessionBots?: Record<string, BotSessionRef>
  /**
   * Legado: `"model"` global lido de `~/.config/opencode/opencode.jsonc`, se houver.
   * Não é mais usado na pill do card nem nas linhas de subagente (modelo vem do CLI).
   */
  opencodeGlobalModel?: string | null
  /** Overlay local opcional (papéis, cores, estágios, avatares, rótulos). */
  localOverlay?: LocalOverlay
  /** Nome do operador humano vindo de settings/overlay. */
  ownerName?: string
  /** Rótulo do ambiente remoto vindo de settings/overlay. */
  remoteLabel?: string
  /** Dados locais de tempo/tokens (somente leitura dos DBs do runtime local). */
  localUsage?: LocalUsageSnapshot
  /** Feed Temporal já projetado (read-only) para anexar ao snapshot; default usa `localUsage.activityFeed`. */
  activityFeed?: ActivityFeedEvent[]
  /** Mini-log por dispatchId de worker ativo; default usa `localUsage.workerToolLogs`. */
  workerToolLogs?: Record<string, WorkerToolLogState>
  /** Teto real de contexto (tokens) por fonte `motor/modelo` (ex.: `opencode/opencode-go/deepseek-v4.1-flash`). */
  modelContextLimits?: Record<string, number>
}

/** Pedido do painel para abrir o Home/chat de um bot. */
export interface OpenBotInput {
  botId: string
  botName: string
  folder?: string | null
  chatId?: string | null
  /** Host dono do bot (`bot.open({ botId, hostId? })` da Host API 1.11). */
  hostId?: string | null
}

/** Pedido do painel para abrir um workspace no Orca. */
export interface OpenWorkspaceInput {
  workspaceId: string
  identityKey?: string | null
  branch?: string | null
  host?: string | null
  /** Host dono do workspace (`workspace.open({ workspaceId, hostId? })`). */
  hostId?: string | null
  /** Sessão Orca do worker a focar diretamente (`agents.list` + `terminal.focus`). */
  sessionId?: string | null
}

/** Resposta das ações de navegação (sempre JSON-safe). */
export interface OpenActionResult {
  ok: boolean
  reason?: string
  opened?: 'bot' | 'workspace'
  workspaceId?: string
  fallbackCommand?: string
  message?: string
  /** `true` quando a aba da sessão do worker recebeu foco direto (sem cair no `cmd`). */
  focusedSession?: boolean
}

/** Pedido do painel para ler as últimas linhas do terminal de um workspace. */
export interface TerminalPeekInput {
  workspaceId: string
  hostId?: string | null
  maxLines?: number
}

/** Resultado da leitura de saída do terminal (sempre JSON-safe). */
export interface TerminalPeekResult {
  ok: boolean
  terminalId?: string
  terminalTitle?: string
  lines: string[]
  truncated?: boolean
  capturedAtMs: number
  error?: string
  /** `true` quando o host não oferece ou recusa `terminal:read` (mensagem limpa, sem erro de plugin). */
  capabilityDenied?: boolean
}

/** Pedido do painel para focar um terminal no Orca. */
export interface TerminalFocusInput {
  terminalId: string
  workspaceId?: string
  hostId?: string | null
}

/** Resultado do foco em um terminal (sempre JSON-safe). */
export interface TerminalFocusResult {
  ok: boolean
  focused?: boolean
  error?: string
}

/** Pedido do painel para ler o relatório final e metadados de um worker encerrado. */
export interface WorkerReportInput {
  dispatchId: string
  /** `true`/`false` conforme o snapshot classifica o worker como vivo/encerrado. */
  executionActive?: boolean
  /** Rótulo amigável já numerado (`Worker #1`), preservado na resposta. */
  workerLabel?: string
  itemNumber?: number
  itemTitle?: string
  title?: string
  model?: string
  modelLabel?: string
  status?: string
  startedAtMs?: number
  completedAtMs?: number
  workspaceId?: string
  workspaceLabel?: string
  worktreeBranch?: string
  worktreeIdentityKey?: string
  hostId?: string
  prUrl?: string
  prLabel?: string
}

/** Detalhes reais do worker (orchestration.db + snapshot) exibidos no drawer. */
export interface WorkerReportDetails {
  dispatchId: string
  /** `true` quando alguma linha real do dispatch foi encontrada no banco local. */
  found: boolean
  workerLabel?: string
  itemNumber?: number
  itemTitle?: string
  title?: string
  subject?: string
  body?: string
  reportMessageId?: string
  reportType?: string
  reportAtMs?: number
  statusRaw?: string
  workerState?: string
  dispatchStatus?: string
  dockState?: string
  outcome?: string
  model?: string
  modelLabel?: string
  effort?: string
  startedAtMs?: number
  completedAtMs?: number
  durationMs?: number
  worktreeId?: string
  worktreePath?: string
  worktreeExists?: boolean
  branch?: string
  prUrl?: string
  prLabel?: string
  error?: string
}

export type RoundToolStatus = 'completed' | 'error' | 'running' | 'pending' | 'unknown'

export interface RoundToolDetail {
  id?: string
  tool: string
  status: RoundToolStatus
  target: string
  durMs?: number
  durSecApprox?: number
  exitCode?: number
  error?: string
}

export interface RoundDetailsRequest {
  provider: 'opencode' | 'antigravity'
  sessionId: string
  roundIndex: number
  messageId?: string
  transcriptPath?: string
}

export interface RoundDetailsResponse {
  ok: boolean
  provider: 'opencode' | 'antigravity'
  sessionId: string
  roundIndex: number
  messageId?: string
  tools: RoundToolDetail[]
  partial?: boolean
  durationResolution: 'ms' | 'sec'
  error?: string
}

export interface ActivityDetailRequest {
  id: string
  detailText?: string
}

export interface ActivityDetailResponse {
  ok: boolean
  id: string
  detailText?: string
  error?: string
}

export interface ItemDetailsRequest {
  itemUid: string
  number?: number
  ownerBotId?: string
}

export interface ItemDetailsPayload {
  fullDoneMeans?: string
  fullDescription?: string
  fullNextStepLabel?: string
  fullWaitText?: string
  timelineNodes?: ItemTimelineNode[]
}

export interface ItemDetailsResponse extends ItemDetailsPayload {
  ok: boolean
  itemUid: string
  error?: string
}

export interface BotStaticAssetEntry {
  avatar?: string
  roleLabel?: string
  fullRoleLabel?: string
  folder?: string
  hostLabel?: string
  hostDetail?: string
  hostEnvironment?: string
}

export type CompactSessionBotsPayload =
  | { botIds: string[]; sessions: Record<string, number>; map?: Record<string, number> }
  | { botIds: string[]; map: Record<string, number>; sessions?: Record<string, number> }

export interface BotStaticAssetsPayload {
  assetsVersion: string
  bots: Record<string, BotStaticAssetEntry>
  /** Aliases opcionais do payload `assets:bots` (mapas separados por id do bot). */
  avatars?: Record<string, string>
  botStaticMeta?: Record<string, BotStaticAssetEntry>
  sessionBots?: CompactSessionBotsPayload | Record<string, string>
  /** `true` quando o cliente enviou `ifNoneMatchAssetsVersion` igual ao atual. */
  notModified?: boolean
}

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
  workerDispatchIds: string[]
  workers: ItemInsightWorker[]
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
}
