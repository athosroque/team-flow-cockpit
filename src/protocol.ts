// Contrato painel <-> worker, declarado uma vez. Os painéis (HTML e components) e o worker
// leem este arquivo; nomes declarados ficam tipados de ponta a ponta.
import type {
  ActivityDetailRequest,
  ActivityDetailResponse,
  AlertsSnoozeState,
  BotStaticAssetsPayload,
  DoneHistoryResult,
  DoneHistoryWindow,
  ItemDetailsRequest,
  ItemDetailsResponse,
  ItemInsights,
  ItemInsightsInput,
  MemoryDiagnosticsResult,
  OpenActionResult,
  OpenBotInput,
  OpenWorkspaceInput,
  PairedServerSummary,
  RoundDetailsRequest,
  RoundDetailsResponse,
  TelemetrySnapshot,
  TerminalFocusInput,
  TerminalFocusResult,
  TerminalPeekInput,
  TerminalPeekResult,
  WorkerReportDetails,
  WorkerReportInput
} from './types'

export {}

declare module 'orca' {
  interface PluginRequests {
    /** Snapshot em cache (ou o primeiro, montado na hora se ainda não houver). */
    'snapshot:initial': { output: TelemetrySnapshot }
    /** Força nova leitura das fontes e devolve o snapshot; `force` ignora o TTL do CLI. */
    'snapshot:refresh': { input?: { force?: boolean }; output: TelemetrySnapshot }
    /** Abre o Home/chat de um bot (ou devolve comando de fallback quando pareado). */
    'action:open-bot': { input: OpenBotInput; output: OpenActionResult }
    /** Volta para a Home/Bots (`worktree.history.back`) com fallback para `openBot`. */
    'action:home-back': { input?: OpenBotInput; output: OpenActionResult }
    /** Abre um workspace no Orca (ou devolve comando de fallback quando pareado). */
    'action:open-workspace': { input: OpenWorkspaceInput; output: OpenActionResult }
    /** Lê as últimas linhas do terminal associado a um workspace. */
    'action:terminal-peek': { input: TerminalPeekInput; output: TerminalPeekResult }
    /** Foca um terminal existente no Orca. */
    'action:terminal-focus': { input: TerminalFocusInput; output: TerminalFocusResult }
    /** Lê relatório final e metadados reais de um worker no orchestration.db/snapshot. */
    'action:worker-report': { input: WorkerReportInput; output: WorkerReportDetails }
    /** Lê insights reais do Drawer de um item sob demanda (fora do snapshot). */
    'action:item-insights': { input: ItemInsightsInput; output: ItemInsights }
    /** Metadados estáticos/avatares dos bots fora do snapshot compacto (`assetsVersion`). */
    'assets:bots': {
      input?: { ifNoneMatchAssetsVersion?: string }
      output: BotStaticAssetsPayload
    }
    /** Lê o texto integral de um evento do Feed Temporal sob demanda. */
    'activity:detail': { input: ActivityDetailRequest; output: ActivityDetailResponse }
    /** Lê campos completos/timeline de um item sob demanda (fora do snapshot). */
    'item:details': { input: ItemDetailsRequest; output: ItemDetailsResponse }
    /** Lê os detalhes lazy das tools de uma rodada (OpenCode/Antigravity). */
    'rounds:details': { input: RoundDetailsRequest; output: RoundDetailsResponse }
    'action:diagnostics-memory': { output: MemoryDiagnosticsResult }
    /** Limpa caches do bridge e devolve o snapshot atualizado. */
    'bridge:reset-cache': { output: TelemetrySnapshot }
    /** Ativa um servidor pareado em opt-in (`targetEnvironment`) e recarrega o snapshot. */
    'settings:activate-paired-server': {
      input: { selector: string }
      output: { ok: boolean; error?: string }
    }
    /** Lista servidores pareados conhecidos localmente (`orca host list --json`). */
    'hosts:list-paired': { output: { servers: PairedServerSummary[] } }
    /** Lista itens finalizados (concluídos/cancelados) na janela selecionada. */
    'action:items-history': {
      input: { window: DoneHistoryWindow; force?: boolean }
      output: DoneHistoryResult
    }
    /** Silencia alertas desktop por N minutos (`0` reativa imediatamente). */
    'action:alerts-snooze': { input: { minutes: number }; output: AlertsSnoozeState }
  }
  interface PluginPanelEvents {
    /** Enviado a todo painel aberto quando o snapshot muda. */
    snapshot: TelemetrySnapshot
  }
}
