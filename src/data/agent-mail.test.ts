import { assert, test } from 'orca/testing'
import {
  findAgentMailSenderBot,
  parseAgentMail,
  resolveAgentMailSenderSession
} from './agent-mail'

test('agent mail: parser extrai remetente, tipo e assunto de handoff, question e status', () => {
  const handoff = parseAgentMail(
    '──── From: Team lead-3D on backend (handoff) ──── Subject: Team Flow Cockpit: 3 ajustes finos no card'
  )
  assert.ok(handoff)
  assert.equal(handoff.senderName, 'Team lead-3D')
  assert.equal(handoff.senderBotId, undefined)
  assert.equal(handoff.mailType, 'handoff')
  assert.equal(handoff.subject, 'Team Flow Cockpit: 3 ajustes finos no card')

  const question = parseAgentMail(
    '──── From: Auditor-3D on xeon (question) ────\nSubject: Pode revisar o PR #42?'
  )
  assert.ok(question)
  assert.equal(question.senderName, 'Auditor-3D')
  assert.equal(question.mailType, 'question')
  assert.equal(question.subject, 'Pode revisar o PR #42?')

  const status = parseAgentMail(
    '──── From: Frontend-3D (status) ──── Subject: Build verde no Windows'
  )
  assert.ok(status)
  assert.equal(status.senderName, 'Frontend-3D')
  assert.equal(status.mailType, 'status')
  assert.equal(status.subject, 'Build verde no Windows')
})

test('agent mail: tolera variações de travessões, espaços, quebras de linha e metadados ORCA', () => {
  const compact = parseAgentMail(
    '  ──   From:   Team lead-3D on backend   (question)   ────   Subject:   Ajuste no card  '
  )
  assert.ok(compact)
  assert.equal(compact.senderName, 'Team lead-3D')
  assert.equal(compact.mailType, 'question')
  assert.equal(compact.subject, 'Ajuste no card')

  const noTrailingDashes = parseAgentMail(
    '──── From: Repo-Xeon (status)\nSubject: Deploy concluído'
  )
  assert.ok(noTrailingDashes)
  assert.equal(noTrailingDashes.senderName, 'Repo-Xeon')
  assert.equal(noTrailingDashes.mailType, 'status')
  assert.equal(noTrailingDashes.subject, 'Deploy concluído')

  const bracketedHost = parseAgentMail(
    '─ From: Team lead-3D [on backend] (handoff) ─ Subject: Ajuste fino'
  )
  assert.ok(bracketedHost)
  assert.equal(bracketedHost.senderName, 'Team lead-3D')
  assert.equal(bracketedHost.mailType, 'handoff')
  assert.equal(bracketedHost.subject, 'Ajuste fino')

  const prefixed = parseAgentMail(
    'ORCA_SESSION_ID:orca_session_id:abc-123 ORCA:ITEMS ──── From: Team lead-3D on backend (handoff) ──── Subject: Revisar diff final ──── ORCA:ITEMS'
  )
  assert.ok(prefixed)
  assert.equal(prefixed.senderName, 'Team lead-3D')
  assert.equal(prefixed.mailType, 'handoff')
  assert.equal(prefixed.subject, 'Revisar diff final')

  const multiline = parseAgentMail(
    '──── From: Team lead-3D (handoff) ────\nORCA_SESSION_ID:orca_session_id:xyz\n──── Subject: Assunto em linha separada ────\ncorpo'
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
  assert.equal(orcaItems.mailType, 'status')
  assert.equal(orcaItems.subject, 'Fila processada')

  const inlineSubject = parseAgentMail(
    '──── From: Team lead-3D on backend (handoff) ──── Team Flow Cockpit: 3 ajustes finos no card'
  )
  assert.ok(inlineSubject)
  assert.equal(inlineSubject.subject, 'Team Flow Cockpit: 3 ajustes finos no card')

  const nextLineSubject = parseAgentMail(
    '──── From: Team lead-3D (handoff) ────\n── Team Flow Cockpit: 3 ajustes finos no card'
  )
  assert.ok(nextLineSubject)
  assert.equal(nextLineSubject.subject, 'Team Flow Cockpit: 3 ajustes finos no card')
})

test('agent mail: resolve bot remetente conhecido por nome ou pasta case-insensitive e retorna undefined para desconhecido', () => {
  const bots = [
    { name: 'Auditor-3D', folder: 'auditor-3d' },
    { name: 'Team lead-3D', folder: 'team-lead-3d' },
    { name: 'Orca Items', folder: 'orca-items' }
  ]
  assert.equal(findAgentMailSenderBot('Team lead-3D', bots)?.folder, 'team-lead-3d')
  assert.equal(findAgentMailSenderBot('team lead-3d', bots)?.name, 'Team lead-3D')
  assert.equal(findAgentMailSenderBot('TEAM-LEAD-3D', bots)?.name, 'Team lead-3D')
  assert.equal(findAgentMailSenderBot('ORCA:ITEMS', bots)?.folder, 'orca-items')
  assert.equal(findAgentMailSenderBot('Bot desconhecido', bots), undefined)
  assert.equal(findAgentMailSenderBot('Team lead-3D', []), undefined)
})

test('mensagem direta do Athos sem cabeçalho de mail não é detectada como agent mail', () => {
  assert.equal(parseAgentMail('Ajuste o subtítulo do card e rode os testes.'), null)
  assert.equal(parseAgentMail('Oi, veja o From: Team lead-3D (handoff) no corpo'), null)
  assert.equal(parseAgentMail('From: apenas texto comum (sem mail)'), null)
  assert.equal(parseAgentMail('From: Team lead-3D (question) sem cabeçalho de mail'), null)
  assert.equal(parseAgentMail('──── From: ( (question) ────'), null)
  assert.equal(parseAgentMail('   '), null)
  assert.equal(parseAgentMail(null), null)
})

test('agent mail: cabeçalho intra-host captura o tipo no último grupo e o senderBotId sem vazar parênteses', () => {
  const botMail = parseAgentMail(
    '──── From: Team lead-3D (bot:3e1b14e4-2112-420d-b412-08aaca447e19) (question) ────\nSubject: Revisar o card'
  )
  assert.ok(botMail)
  assert.equal(botMail.senderName, 'Team lead-3D')
  assert.equal(botMail.senderBotId, '3e1b14e4-2112-420d-b412-08aaca447e19')
  assert.equal(botMail.mailType, 'question')
  assert.equal(botMail.subject, 'Revisar o card')
  assert.equal(botMail.senderName.includes('('), false)

  const tagMail = parseAgentMail(
    '──── From: Team lead-3D [HIGH] (bot:3e1b14e4-2112-420d-b412-08aaca447e19) (escalation) ──── Subject: Bloqueio'
  )
  assert.ok(tagMail)
  assert.equal(tagMail.senderName, 'Team lead-3D')
  assert.equal(tagMail.senderBotId, '3e1b14e4-2112-420d-b412-08aaca447e19')
  assert.equal(tagMail.mailType, 'escalation')
  assert.equal(tagMail.subject, 'Bloqueio')
})

test('agent mail: ORCA_SESSION_ID intra-host usa fallback limpo e nunca inicial "("', () => {
  const sessionMail = parseAgentMail(
    '──── From: ORCA_SESSION_ID:AB775E0E-CC72-44CF-A47A-69B82735FD63 (orca_session_id:ab775e0e-cc72-44cf-a47a-69b82735fd63) (status) ──── Subject: Fila processada'
  )
  assert.ok(sessionMail)
  assert.equal(sessionMail.senderName, 'Agente Orca')
  assert.equal(sessionMail.senderBotId, undefined)
  assert.equal(sessionMail.senderSessionId, 'ab775e0e-cc72-44cf-a47a-69b82735fd63')
  assert.equal(sessionMail.mailType, 'status')
  assert.equal(sessionMail.subject, 'Fila processada')
  assert.equal(/[()─-]/.test(sessionMail.senderName), false)
})

test('agent mail: ORCA_SESSION_ID no token principal ou no parêntese interno extrai o UUID lowercase', () => {
  const mainLower = parseAgentMail(
    '──── From: orca_session_id:44724900-DC48-4B24-B54F-EB417319F50A (status) ──── Subject: Build verde no Windows'
  )
  assert.ok(mainLower)
  assert.equal(mainLower.senderName, 'Agente Orca')
  assert.equal(mainLower.senderSessionId, '44724900-dc48-4b24-b54f-eb417319f50a')
  assert.equal(mainLower.mailType, 'status')
  assert.equal(mainLower.subject, 'Build verde no Windows')

  const innerOnly = parseAgentMail(
    '──── From: (ORCA_SESSION_ID:11223344-AABB-4CCD-8EEF-FF0011223344) (question) ──── Subject: Revisar card'
  )
  assert.ok(innerOnly)
  assert.equal(innerOnly.senderName, 'Agente Orca')
  assert.equal(innerOnly.senderSessionId, '11223344-aabb-4ccd-8eef-ff0011223344')
  assert.equal(innerOnly.mailType, 'question')
  assert.equal(innerOnly.subject, 'Revisar card')
})

test('agent mail: resolve ORCA_SESSION_ID para nome e avatar reais do bot dono da sessão', () => {
  const sessionId = '44724900-dc48-4b24-b54f-eb417319f50a'
  const mail = parseAgentMail(
    `──── From: ORCA_SESSION_ID:${sessionId.toUpperCase()} (orca_session_id:${sessionId}) (status) ──── Subject: Build verde no Windows`
  )
  assert.ok(mail)
  const bots = [
    { id: 'bot-fe', name: 'Frontend-3D', folder: 'frontend-3d' },
    { id: 'bot-lead', name: 'Team lead-3D', folder: 'fabrica3d' }
  ]
  const sessionBots = {
    [sessionId]: {
      botId: 'bot-fe',
      botName: 'Frontend-3D',
      avatar: { kind: 'data' as const, src: 'data:image/png;base64,REAL' },
      accentHex: '#0f766e'
    }
  }
  const resolved = resolveAgentMailSenderSession(mail.senderSessionId, sessionBots, bots)
  assert.ok(resolved)
  assert.equal(resolved.name, 'Frontend-3D')
  assert.equal(resolved.avatar?.kind, 'data')
  assert.equal(resolved.avatar?.src, 'data:image/png;base64,REAL')
  assert.equal(resolved.accentHex, '#0f766e')
  assert.equal(
    findAgentMailSenderBot(mail.senderName, bots, mail.senderBotId, mail.senderSessionId, sessionBots)?.name,
    'Frontend-3D'
  )
})

test('agent mail: UUID de sessão desconhecido mantém fallback Agente Orca (AO)', () => {
  const unknownId = '00000000-1111-4222-8333-444444444444'
  const mail = parseAgentMail(
    `──── From: ORCA_SESSION_ID:${unknownId} (orca_session_id:${unknownId}) (status) ──── Subject: Fila processada`
  )
  assert.ok(mail)
  assert.equal(mail.senderSessionId, unknownId)
  assert.equal(mail.senderName, 'Agente Orca')
  const bots = [
    { id: 'bot-fe', name: 'Frontend-3D', folder: 'frontend-3d' },
    { id: 'bot-lead', name: 'Team lead-3D', folder: 'fabrica3d' }
  ]
  const sessionBots = {
    '44724900-dc48-4b24-b54f-eb417319f50a': {
      botId: 'bot-fe',
      botName: 'Frontend-3D',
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

test('agent mail: lookup por senderBotId ganha do nome e devolve o bot real do snapshot', () => {
  const bots = [
    { id: '3e1b14e4-2112-420d-b412-08aaca447e19', name: 'Team lead-3D', folder: 'team-lead-3d' },
    { id: 'outro-id', name: 'Auditor-3D', folder: 'auditor-3d' }
  ]
  assert.equal(
    findAgentMailSenderBot('Agente Orca', bots, '3E1B14E4-2112-420D-B412-08AACA447E19')?.name,
    'Team lead-3D'
  )
  assert.equal(
    findAgentMailSenderBot('Team lead-3D', bots)?.id,
    '3e1b14e4-2112-420d-b412-08aaca447e19'
  )
  assert.equal(
    findAgentMailSenderBot('Auditor-3D', bots, '3e1b14e4-2112-420d-b412-08aaca447e19')?.name,
    'Team lead-3D'
  )
  assert.equal(findAgentMailSenderBot('Agente Orca', bots, 'inexistente'), undefined)
})
