import { assert, test } from 'orca/testing'
import {
  findAgentMailSenderBot,
  isStructWorkerHandle,
  parseAgentMail,
  resolveAgentMailSenderSession,
  resolveAgentMailSenderWorker
} from './agent-mail'

test('agent mail: parser extrai remetente, tipo e assunto de handoff, question e status', () => {
  const handoff = parseAgentMail(
    '──── From: Lead Bot on backend (handoff) ──── Subject: Team Flow Cockpit: 3 ajustes finos no card'
  )
  assert.ok(handoff)
  assert.equal(handoff.senderName, 'Lead Bot')
  assert.equal(handoff.senderKind, 'bot')
  assert.equal(handoff.senderBotId, undefined)
  assert.equal(handoff.mailType, 'handoff')
  assert.equal(handoff.subject, 'Team Flow Cockpit: 3 ajustes finos no card')

  const question = parseAgentMail(
    '──── From: Review Bot on remote (question) ────\nSubject: Pode revisar o PR #42?'
  )
  assert.ok(question)
  assert.equal(question.senderName, 'Review Bot')
  assert.equal(question.senderKind, 'bot')
  assert.equal(question.mailType, 'question')
  assert.equal(question.subject, 'Pode revisar o PR #42?')

  const status = parseAgentMail(
    '──── From: Frontend Bot (status) ──── Subject: Build verde no Windows'
  )
  assert.ok(status)
  assert.equal(status.senderName, 'Frontend Bot')
  assert.equal(status.senderKind, 'bot')
  assert.equal(status.mailType, 'status')
  assert.equal(status.subject, 'Build verde no Windows')
})

test('agent mail: tolera variações de travessões, espaços, quebras de linha e metadados ORCA', () => {
  const compact = parseAgentMail(
    '  ──   From:   Lead Bot on backend   (question)   ────   Subject:   Ajuste no card  '
  )
  assert.ok(compact)
  assert.equal(compact.senderName, 'Lead Bot')
  assert.equal(compact.mailType, 'question')
  assert.equal(compact.subject, 'Ajuste no card')

  const noTrailingDashes = parseAgentMail(
    '──── From: Repo Bot (status)\nSubject: Deploy concluído'
  )
  assert.ok(noTrailingDashes)
  assert.equal(noTrailingDashes.senderName, 'Repo Bot')
  assert.equal(noTrailingDashes.mailType, 'status')
  assert.equal(noTrailingDashes.subject, 'Deploy concluído')

  const bracketedHost = parseAgentMail(
    '─ From: Lead Bot [on backend] (handoff) ─ Subject: Ajuste fino'
  )
  assert.ok(bracketedHost)
  assert.equal(bracketedHost.senderName, 'Lead Bot')
  assert.equal(bracketedHost.mailType, 'handoff')
  assert.equal(bracketedHost.subject, 'Ajuste fino')

  const prefixed = parseAgentMail(
    'ORCA_SESSION_ID:orca_session_id:abc-123 ORCA:ITEMS ──── From: Lead Bot on backend (handoff) ──── Subject: Revisar diff final ──── ORCA:ITEMS'
  )
  assert.ok(prefixed)
  assert.equal(prefixed.senderName, 'Lead Bot')
  assert.equal(prefixed.mailType, 'handoff')
  assert.equal(prefixed.subject, 'Revisar diff final')

  const multiline = parseAgentMail(
    '──── From: Lead Bot (handoff) ────\nORCA_SESSION_ID:orca_session_id:xyz\n──── Subject: Assunto em linha separada ────\ncorpo'
  )
  assert.ok(multiline)
  assert.equal(multiline.mailType, 'handoff')
  assert.equal(multiline.subject, 'Assunto em linha separada')
})

test('agent mail: limpa parênteses de ID interno e usa texto seguinte quando não há Subject explícito', () => {
  const orcaItems = parseAgentMail(
    '──── From: ORCA:ITEMS (orca:items) (status) ──── Subject: Fila processada'
  )
  assert.ok(orcaItems)
  assert.equal(orcaItems.senderName, 'ORCA:ITEMS')
  assert.equal(orcaItems.senderKind, 'owner-item')
  assert.equal(orcaItems.mailType, 'item')
  assert.equal(orcaItems.subject, 'Fila processada')

  const inlineSubject = parseAgentMail(
    '──── From: Lead Bot on backend (handoff) ──── Team Flow Cockpit: 3 ajustes finos no card'
  )
  assert.ok(inlineSubject)
  assert.equal(inlineSubject.subject, 'Team Flow Cockpit: 3 ajustes finos no card')

  const nextLineSubject = parseAgentMail(
    '──── From: Lead Bot (handoff) ────\n── Team Flow Cockpit: 3 ajustes finos no card'
  )
  assert.ok(nextLineSubject)
  assert.equal(nextLineSubject.subject, 'Team Flow Cockpit: 3 ajustes finos no card')
})

test('agent mail: ORCA:ITEMS humaniza notificação do dono, prioriza comentário <<< >>> e traduz fallback pt-BR', () => {
  const withComment = parseAgentMail(
    [
      '──── From: ORCA:ITEMS (orca:items) (status) ────',
      'Your owner updated (item 43 "Ajustar overlay local")',
      'Your owner changed item 43 "Ajustar overlay local"',
      '<<<',
      'Pode revisar o comentário do dono antes de mergear.',
      '>>>',
      ''
    ].join('\n')
  )
  assert.ok(withComment)
  assert.equal(withComment.senderName, 'ORCA:ITEMS')
  assert.equal(withComment.senderKind, 'owner-item')
  assert.equal(withComment.mailType, 'item')
  assert.equal(withComment.itemNumber, 43)
  assert.equal(withComment.subject, '#43: Pode revisar o comentário do dono antes de mergear.')
  assert.equal(withComment.subject.includes('Your owner'), false)

  const withoutComment = parseAgentMail(
    '──── From: ORCA:ITEMS (orca:items) (status) ──── Your owner updated (item 43 "Ajustar overlay local") Your owner changed item 43 "Ajustar overlay local"'
  )
  assert.ok(withoutComment)
  assert.equal(withoutComment.senderKind, 'owner-item')
  assert.equal(withoutComment.mailType, 'item')
  assert.equal(withoutComment.itemNumber, 43)
  assert.equal(withoutComment.subject, 'Atualização no item #43')

  const created = parseAgentMail(
    '──── From: orca:items (orca:items) (status) ──── Your owner created (item 7 "Novo pedido")'
  )
  assert.ok(created)
  assert.equal(created.senderKind, 'owner-item')
  assert.equal(created.mailType, 'item')
  assert.equal(created.itemNumber, 7)
  assert.equal(created.subject, 'Novo item #7')

  const commented = parseAgentMail(
    '──── From: ORCA:ITEMS (orca:items) (status) ────\nYour owner commented on item 12: revisar o card'
  )
  assert.ok(commented)
  assert.equal(commented.senderKind, 'owner-item')
  assert.equal(commented.mailType, 'item')
  assert.equal(commented.itemNumber, 12)
  assert.equal(commented.subject, 'Comentário no item #12')
})

test('agent mail: resolve bot remetente conhecido por nome ou pasta case-insensitive e retorna undefined para desconhecido', () => {
  const bots = [
    { name: 'Review Bot', folder: 'review-bot' },
    { name: 'Lead Bot', folder: 'lead-bot' },
    { name: 'Orca Items', folder: 'orca-items' }
  ]
  assert.equal(findAgentMailSenderBot('Lead Bot', bots)?.folder, 'lead-bot')
  assert.equal(findAgentMailSenderBot('lead bot', bots)?.name, 'Lead Bot')
  assert.equal(findAgentMailSenderBot('LEAD-BOT', bots)?.name, 'Lead Bot')
  assert.equal(findAgentMailSenderBot('ORCA:ITEMS', bots)?.folder, 'orca-items')
  assert.equal(findAgentMailSenderBot('Bot desconhecido', bots), undefined)
  assert.equal(findAgentMailSenderBot('Lead Bot', []), undefined)
})

test('mensagem direta do Alice sem cabeçalho de mail não é detectada como agent mail', () => {
  assert.equal(parseAgentMail('Ajuste o subtítulo do card e rode os testes.'), null)
  assert.equal(parseAgentMail('Oi, veja o From: Lead Bot (handoff) no corpo'), null)
  assert.equal(parseAgentMail('From: apenas texto comum (sem mail)'), null)
  assert.equal(parseAgentMail('From: Lead Bot (question) sem cabeçalho de mail'), null)
  assert.equal(parseAgentMail('──── From: ( (question) ────'), null)
  assert.equal(parseAgentMail('   '), null)
  assert.equal(parseAgentMail(null), null)
})

test('agent mail: cabeçalho intra-host captura o tipo no último grupo e o senderBotId sem vazar parênteses', () => {
  const botMail = parseAgentMail(
    '──── From: Lead Bot (bot:00000000-0000-4000-8000-000000000001) (question) ────\nSubject: Revisar o card'
  )
  assert.ok(botMail)
  assert.equal(botMail.senderName, 'Lead Bot')
  assert.equal(botMail.senderBotId, '00000000-0000-4000-8000-000000000001')
  assert.equal(botMail.mailType, 'question')
  assert.equal(botMail.subject, 'Revisar o card')
  assert.equal(botMail.senderName.includes('('), false)

  const tagMail = parseAgentMail(
    '──── From: Lead Bot [HIGH] (bot:00000000-0000-4000-8000-000000000001) (escalation) ──── Subject: Bloqueio'
  )
  assert.ok(tagMail)
  assert.equal(tagMail.senderName, 'Lead Bot')
  assert.equal(tagMail.senderBotId, '00000000-0000-4000-8000-000000000001')
  assert.equal(tagMail.mailType, 'escalation')
  assert.equal(tagMail.subject, 'Bloqueio')
})

test('agent mail: ORCA_SESSION_ID intra-host usa fallback limpo e nunca inicial "("', () => {
  const sessionMail = parseAgentMail(
    '──── From: ORCA_SESSION_ID:00000000-0000-4000-8000-000000000002 (orca_session_id:00000000-0000-4000-8000-000000000002) (status) ──── Subject: Fila processada'
  )
  assert.ok(sessionMail)
  assert.equal(sessionMail.senderName, 'Agente Orca')
  assert.equal(sessionMail.senderKind, 'session')
  assert.equal(sessionMail.senderBotId, undefined)
  assert.equal(sessionMail.senderSessionId, '00000000-0000-4000-8000-000000000002')
  assert.equal(sessionMail.mailType, 'status')
  assert.equal(sessionMail.subject, 'Fila processada')
  assert.equal(/[()─-]/.test(sessionMail.senderName), false)
})

test('agent mail: ORCA_SESSION_ID no token principal ou no parêntese interno extrai o UUID lowercase', () => {
  const mainLower = parseAgentMail(
    '──── From: orca_session_id:00000000-0000-4000-8000-000000000003 (status) ──── Subject: Build verde no Windows'
  )
  assert.ok(mainLower)
  assert.equal(mainLower.senderName, 'Agente Orca')
  assert.equal(mainLower.senderSessionId, '00000000-0000-4000-8000-000000000003')
  assert.equal(mainLower.mailType, 'status')
  assert.equal(mainLower.subject, 'Build verde no Windows')

  const innerOnly = parseAgentMail(
    '──── From: (ORCA_SESSION_ID:00000000-0000-4000-8000-000000000004) (question) ──── Subject: Revisar card'
  )
  assert.ok(innerOnly)
  assert.equal(innerOnly.senderName, 'Agente Orca')
  assert.equal(innerOnly.senderSessionId, '00000000-0000-4000-8000-000000000004')
  assert.equal(innerOnly.mailType, 'question')
  assert.equal(innerOnly.subject, 'Revisar card')
})

test('agent mail: resolve ORCA_SESSION_ID para nome e avatar reais do bot dono da sessão', () => {
  const sessionId = '00000000-0000-4000-8000-000000000003'
  const mail = parseAgentMail(
    `──── From: ORCA_SESSION_ID:${sessionId.toUpperCase()} (orca_session_id:${sessionId}) (status) ──── Subject: Build verde no Windows`
  )
  assert.ok(mail)
  const bots = [
    { id: 'bot-fe', name: 'Frontend Bot', folder: 'frontend-bot' },
    { id: 'bot-lead', name: 'Lead Bot', folder: 'studio-bot' }
  ]
  const sessionBots = {
    [sessionId]: {
      botId: 'bot-fe',
      botName: 'Frontend Bot',
      avatar: { kind: 'data' as const, src: 'data:image/png;base64,REAL' },
      accentHex: '#0f766e'
    }
  }
  const resolved = resolveAgentMailSenderSession(mail.senderSessionId, sessionBots, bots)
  assert.ok(resolved)
  assert.equal(resolved.name, 'Frontend Bot')
  assert.equal(resolved.avatar?.kind, 'data')
  assert.equal(resolved.avatar?.src, 'data:image/png;base64,REAL')
  assert.equal(resolved.accentHex, '#0f766e')
  assert.equal(
    findAgentMailSenderBot(mail.senderName, bots, mail.senderBotId, mail.senderSessionId, sessionBots)?.name,
    'Frontend Bot'
  )
})

test('agent mail: UUID de sessão desconhecido mantém fallback Agente Orca (AO)', () => {
  const unknownId = '00000000-0000-4000-8000-000000000005'
  const mail = parseAgentMail(
    `──── From: ORCA_SESSION_ID:${unknownId} (orca_session_id:${unknownId}) (status) ──── Subject: Fila processada`
  )
  assert.ok(mail)
  assert.equal(mail.senderSessionId, unknownId)
  assert.equal(mail.senderName, 'Agente Orca')
  const bots = [
    { id: 'bot-fe', name: 'Frontend Bot', folder: 'frontend-bot' },
    { id: 'bot-lead', name: 'Lead Bot', folder: 'studio-bot' }
  ]
  const sessionBots = {
    '00000000-0000-4000-8000-000000000003': {
      botId: 'bot-fe',
      botName: 'Frontend Bot',
      avatar: { kind: 'data' as const, src: 'data:image/png;base64,REAL' },
      accentHex: '#0f766e'
    }
  }
  assert.equal(resolveAgentMailSenderSession(mail.senderSessionId, sessionBots, bots), undefined)
  assert.equal(
    findAgentMailSenderBot(mail.senderName, bots, mail.senderBotId, mail.senderSessionId, sessionBots),
    undefined
  )
})

test('agent mail: STRUCTWORKER_<UUID> humaniza remetente, registra senderWorkerId e não vaza handle técnico', () => {
  const workerId = '00000000-0000-4000-8000-0000000000a1'
  const workerMail = parseAgentMail(
    `──── From: STRUCTWORKER_${workerId.toUpperCase()} (structworker_${workerId}) (worker_done) ──── Subject: Subtarefa concluída`
  )
  assert.ok(workerMail)
  assert.equal(workerMail.senderName, 'Worker')
  assert.equal(workerMail.senderKind, 'worker')
  assert.equal(workerMail.senderWorkerId, workerId)
  assert.equal(workerMail.senderBotId, undefined)
  assert.equal(workerMail.senderSessionId, undefined)
  assert.equal(workerMail.mailType, 'worker_done')
  assert.equal(workerMail.subject, 'Subtarefa concluída')
  assert.equal(/structworker/i.test(workerMail.senderName), false)
  assert.equal(/[()─-]/.test(workerMail.senderName), false)

  const lowerHandle = parseAgentMail(
    `──── From: structworker_${workerId} (worker_done) ──── Subject: Retorno seco`
  )
  assert.ok(lowerHandle)
  assert.equal(lowerHandle.senderName, 'Worker')
  assert.equal(lowerHandle.senderKind, 'worker')
  assert.equal(lowerHandle.senderWorkerId, workerId)
  assert.equal(lowerHandle.mailType, 'worker_done')
  assert.equal(lowerHandle.subject, 'Retorno seco')

  const customNameMail = parseAgentMail(
    `──── From: Worker Revisor (STRUCTWORKER_${workerId}) (worker_done) ──── Subject: Revisão pronta`
  )
  assert.ok(customNameMail)
  assert.equal(customNameMail.senderName, 'Worker Revisor')
  assert.equal(customNameMail.senderKind, 'worker')
  assert.equal(customNameMail.senderWorkerId, workerId)
  assert.equal(customNameMail.mailType, 'worker_done')

  assert.equal(isStructWorkerHandle(`STRUCTWORKER_${workerId.toUpperCase()}`), true)
  assert.equal(isStructWorkerHandle('Worker'), false)
})

test('agent mail: resolve STRUCTWORKER_<UUID> para rótulo amigável do worker do snapshot ou fallback Worker', () => {
  const workerId = '00000000-0000-4000-8000-0000000000a1'
  const otherId = '00000000-0000-4000-8000-0000000000a2'
  const mail = parseAgentMail(
    `──── From: STRUCTWORKER_${workerId.toUpperCase()} (structworker_${workerId}) (worker_done) ──── Subject: Subtarefa concluída`
  )
  assert.ok(mail)

  const withTaskTitle = resolveAgentMailSenderWorker(mail.senderWorkerId, [
    {
      dispatchId: 'ctx_demo_a',
      terminal: `STRUCTWORKER_${workerId.toUpperCase()}`,
      taskTitle: 'Ajustar o card do pedido',
      agent: 'opencode'
    }
  ])
  assert.ok(withTaskTitle)
  assert.equal(withTaskTitle.name, 'Ajustar o card do pedido')
  assert.equal(withTaskTitle.workerId, workerId)
  assert.equal(withTaskTitle.dispatchId, 'ctx_demo_a')

  const withAgentFallback = resolveAgentMailSenderWorker(mail.senderWorkerId, [
    {
      dispatchId: 'ctx_demo_b',
      handle: `structworker_${otherId}`,
      agent: 'opencode'
    },
    {
      dispatchId: 'ctx_demo_c',
      handle: `structworker_${workerId}`,
      agent: 'antigravity'
    }
  ])
  assert.ok(withAgentFallback)
  assert.equal(withAgentFallback.name, 'Worker · Antigravity')
  assert.equal(withAgentFallback.dispatchId, 'ctx_demo_c')

  const unknownWorker = resolveAgentMailSenderWorker(mail.senderWorkerId, [
    { dispatchId: 'ctx_demo_b', handle: `structworker_${otherId}`, agent: 'opencode' }
  ])
  assert.equal(unknownWorker, undefined)
  assert.equal(resolveAgentMailSenderWorker(mail.senderWorkerId, []), undefined)
  assert.equal(resolveAgentMailSenderWorker(null, []), undefined)
})

test('agent mail: lookup por senderBotId ganha do nome e devolve o bot real do snapshot', () => {
  const bots = [
    { id: '00000000-0000-4000-8000-000000000001', name: 'Lead Bot', folder: 'lead-bot' },
    { id: 'outro-id', name: 'Review Bot', folder: 'review-bot' }
  ]
  assert.equal(
    findAgentMailSenderBot('Agente Orca', bots, '00000000-0000-4000-8000-000000000001')?.name,
    'Lead Bot'
  )
  assert.equal(
    findAgentMailSenderBot('Lead Bot', bots)?.id,
    '00000000-0000-4000-8000-000000000001'
  )
  assert.equal(
    findAgentMailSenderBot('Review Bot', bots, '00000000-0000-4000-8000-000000000001')?.name,
    'Lead Bot'
  )
  assert.equal(findAgentMailSenderBot('Agente Orca', bots, 'inexistente'), undefined)
})
