import { assert, test } from 'orca/testing'
import { findAgentMailSenderBot, parseAgentMail } from './agent-mail'

test('agent mail: parser extrai remetente, tipo e assunto de handoff, question e status', () => {
  const handoff = parseAgentMail(
    '──── From: Team lead-3D on backend (handoff) ──── Subject: Team Flow Cockpit: 3 ajustes finos no card'
  )
  assert.ok(handoff)
  assert.equal(handoff.senderName, 'Team lead-3D')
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
  assert.equal(parseAgentMail('   '), null)
  assert.equal(parseAgentMail(null), null)
})
