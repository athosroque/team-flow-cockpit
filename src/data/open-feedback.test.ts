import { assert, test } from 'orca/testing'
import {
  openErrorFeedback,
  openFailureFeedback,
  openSuccessFeedback,
  workspaceEndedExecutionNotice
} from './open-feedback'

test('sucesso ao abrir workspace/bot não gera feedback persistente', () => {
  assert.equal(openSuccessFeedback(), null)
})

test('orientação de execução encerrada informa worktree aberta e histórico worker-show', () => {
  assert.equal(
    workspaceEndedExecutionNotice('ctx_3db35b894e6b'),
    'Worktree aberta no Orca. Execução ctx_3db35b894e6b encerrada — histórico: orca orchestration worker-show --dispatch ctx_3db35b894e6b'
  )
})

test('falha ao abrir workspace preserva mensagem e comando de fallback', () => {
  assert.deepEqual(
    openFailureFeedback('workspace', {
      ok: false,
      reason: 'paired_workspace_not_openable_yet',
      message: 'Não foi possível localizar/abrir este workspace.',
      fallbackCommand: "orca worktree activate --worktree 'id:wt-1'"
    }),
    {
      message: 'Não foi possível localizar/abrir este workspace.',
      command: "orca worktree activate --worktree 'id:wt-1'"
    }
  )
})

test('falha ao abrir bot usa mensagem padrão quando o worker não manda texto', () => {
  assert.deepEqual(openFailureFeedback('bot', { ok: false }), {
    message: 'Não foi possível abrir o bot aqui.'
  })
})

test('falha sem comando de fallback não cria chave command', () => {
  const feedback = openFailureFeedback('workspace', {
    ok: false,
    message: 'Falhou'
  })
  assert.deepEqual(feedback, { message: 'Falhou' })
  assert.equal('command' in feedback, false)
})

test('exceção na abertura vira mensagem clara de erro', () => {
  assert.deepEqual(openErrorFeedback('workspace', new Error('IPC caiu')), {
    message: 'IPC caiu'
  })
  assert.deepEqual(openErrorFeedback('bot', 'sem detalhes'), {
    message: 'Falha ao abrir o bot.'
  })
  assert.deepEqual(openErrorFeedback('workspace', null), {
    message: 'Falha ao abrir o workspace.'
  })
})
