// Contratos do snapshot, registros crus do Orca, entradas de build e protocolo RPC.
// Tipos puros do snapshot; dependem de `bots-sessions-telemetry` e `items-flow-insights`.

import type {
  ActivityFeedEvent, AvatarSource, BotNode, HostKind, LocalUsageSnapshot, WorkerToolLogState
} from './bots-sessions-telemetry'
import type {
  FlowEdge, FlowSummary, ItemTimelineNode, TaskFlowItem
} from './items-flow-insights'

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
