import { assert, test } from 'orca/testing'
import {
  CHAT_ORIGIN_FALLBACK_SUBJECT,
  normalizeChatOriginText,
  resolveChatOrigin
} from './chat-origin'

const bots = [
  {
    id: 'bot-team-lead',
    folder: 'team-lead',
    name: 'Team Lead',
    avatar: { kind: 'data' as const, src: 'data:image/png;base64,AAAA' },
    accentHex: '#6d28d9'
  },
  {
    id: 'bot-dev',
    folder: 'dev',
    name: 'Dev',
    avatar: { kind: 'asset' as const, src: 'assets/bot-mascots/D1.svg' },
    accentHex: '#0284c7'
  },
  {
    id: 'bot-lia',
    folder: 'lia-qa',
    name: 'Lia QA',
    accentHex: '#0f766e'
  }
]

test('chat-origin: resolve remetente pelo titulo exato/normalizado e limpa o prefixo', () => {
  const exact = resolveChatOrigin({ title: 'Team Lead: Revisar PR #55' }, bots)
  assert.equal(exact.matched, true)
  assert.equal(exact.subject, 'Revisar PR #55')
  assert.equal(exact.sentByLabel, 'Passado por Team Lead')
  assert.equal(exact.sender?.id, 'bot-team-lead')
  assert.equal(exact.sender?.avatarSrc, 'data:image/png;base64,AAAA')
  assert.equal(exact.sender?.accentHex, '#6d28d9')

  const normalized = resolveChatOrigin({ title: '  team   LEAD :  Deploy  ' }, bots)
  assert.equal(normalized.matched, true)
  assert.equal(normalized.subject, 'Deploy')
  assert.equal(normalized.sender?.name, 'Team Lead')

  const accentless = resolveChatOrigin({ title: 'LIA QA: Conferir release' }, bots)
  assert.equal(accentless.matched, true)
  assert.equal(accentless.subject, 'Conferir release')

  const english = resolveChatOrigin({ title: 'Dev: Fix layout' }, bots, 'en')
  assert.equal(english.matched, true)
  assert.equal(english.subject, 'Fix layout')
  assert.equal(english.sentByLabel, 'Sent by Dev')
})

test('chat-origin: fallback deterministico de mascote e cor quando o bot nao tem avatar', () => {
  const resolved = resolveChatOrigin({ title: 'Lia QA: assunto' }, bots)
  assert.equal(resolved.sender?.avatarSrc, 'assets/bot-mascots/O1.svg')
  assert.equal(resolved.sender?.accentHex, '#0f766e')
})

test('chat-origin: prefixos genericos e substring de outra palavra nao dao falso positivo', () => {
  for (const title of ['CI: falha no build', 'Fix: layout', 'PR: revisão']) {
    const resolved = resolveChatOrigin({ title }, bots)
    assert.equal(resolved.matched, false, title)
    assert.equal(resolved.sender, undefined, title)
    assert.equal(resolved.subject, title)
    assert.equal(resolved.sentByLabel, '')
  }
  const devops = resolveChatOrigin({ title: 'DevOps: deploy' }, bots)
  assert.equal(devops.matched, false)
  assert.equal(devops.subject, 'DevOps: deploy')
  assert.equal(devops.sender, undefined)
  assert.equal(devops.sentByLabel, '')
})

test('chat-origin: titulo so com "<Bot>:" degrada para assunto seguro sem titulo vazio', () => {
  const resolved = resolveChatOrigin({ title: 'Team Lead:' }, bots)
  assert.equal(resolved.matched, true)
  assert.equal(resolved.subject, CHAT_ORIGIN_FALLBACK_SUBJECT)
  assert.equal(resolved.sentByLabel, 'Passado por Team Lead')

  const empty = resolveChatOrigin({ title: '   ' }, bots)
  assert.equal(empty.matched, false)
  assert.equal(empty.subject, CHAT_ORIGIN_FALLBACK_SUBJECT)
})

test('chat-origin: usa metadados de remetente do snapshot quando presentes', () => {
  const byId = resolveChatOrigin(
    { title: 'Assunto sem prefixo', senderBotId: 'BOT-LIA' },
    bots
  )
  assert.equal(byId.matched, true)
  assert.equal(byId.subject, 'Assunto sem prefixo')
  assert.equal(byId.sender?.name, 'Lia QA')

  const byName = resolveChatOrigin({ title: 'Dev: Assunto', fromBotName: 'dev' }, bots)
  assert.equal(byName.matched, true)
  assert.equal(byName.subject, 'Assunto')
  assert.equal(byName.sender?.id, 'bot-dev')
})

test('chat-origin: normalizacao remove acentos, espacos extras e caixa', () => {
  assert.equal(normalizeChatOriginText('  João   DA  Silva '), 'joao da silva')
})
