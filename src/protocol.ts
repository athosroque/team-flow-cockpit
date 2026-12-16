// Contrato painel <-> worker, declarado uma vez. Os painéis (HTML e components) e o worker
// leem este arquivo; nomes declarados ficam tipados de ponta a ponta.
import type {
  MemoryDiagnosticsResult,
  OpenActionResult,
  OpenBotInput,
  OpenWorkspaceInput,
  PairedServerSummary,
  TelemetrySnapshot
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
    'action:diagnostics-memory': { output: MemoryDiagnosticsResult }
    /** Ativa um servidor pareado em opt-in (`targetEnvironment`) e recarrega o snapshot. */
    'settings:activate-paired-server': {
      input: { selector: string }
      output: { ok: boolean; error?: string }
    }
    /** Lista servidores pareados conhecidos localmente (`orca host list --json`). */
    'hosts:list-paired': { output: { servers: PairedServerSummary[] } }
  }
  interface PluginPanelEvents {
    /** Enviado a todo painel aberto quando o snapshot muda. */
    snapshot: TelemetrySnapshot
  }
}
