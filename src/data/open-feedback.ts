// Feedback das ações de abertura (Home/chat de bot e workspace): sucesso não deixa
// balão/popover persistente; só falhas viram mensagem clara com fallback opcional.
import type { OpenActionResult } from '../types'

export type OpenActionKind = 'bot' | 'workspace'

export interface OpenFeedback {
  message: string
  command?: string
}

const FAILURE_MESSAGE: Record<OpenActionKind, string> = {
  bot: 'Não foi possível abrir o bot aqui.',
  workspace: 'Não foi possível abrir o workspace aqui.'
}

const ERROR_MESSAGE: Record<OpenActionKind, string> = {
  bot: 'Falha ao abrir o bot.',
  workspace: 'Falha ao abrir o workspace.'
}

/** Sucesso: sem feedback persistente na tela (o foco já vai para o Orca). */
export function openSuccessFeedback(): null {
  return null
}

/** Orientação curta após abrir a worktree de uma execução já encerrada. */
export function workspaceEndedExecutionNotice(dispatchId: string): string {
  return `Worktree aberta no Orca. Execução ${dispatchId} encerrada — histórico: orca orchestration worker-show --dispatch ${dispatchId}`
}

/** Resultado `ok: false` do worker: mensagem clara e comando de fallback quando houver. */
export function openFailureFeedback(
  kind: OpenActionKind,
  result: OpenActionResult
): OpenFeedback {
  return {
    message: result.message ?? FAILURE_MESSAGE[kind],
    ...(result.fallbackCommand ? { command: result.fallbackCommand } : {})
  }
}

/** Exceção inesperada (transporte/IPC): mensagem clara sem comando de fallback. */
export function openErrorFeedback(kind: OpenActionKind, error: unknown): OpenFeedback {
  return {
    message: error instanceof Error && error.message ? error.message : ERROR_MESSAGE[kind]
  }
}
