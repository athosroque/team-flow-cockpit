// Regressão da leitura local (SQLite somente leitura): tempo/tokens por janela real.

import { writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import { parseUtcTimestampMs, readLocalUsage } from './local-usage'
import {
  formatDispatchDuration,
  formatItemDuration,
  itemTelemetryState,
  summarizeDispatchDurations
} from './usage-format'
import { formatBrasiliaHourMinute } from './view-helpers'
import { createFixture, t } from './local-usage-test-helpers'

test('UTC heterogêneo vira ms UTC e exibe em BRT (GMT-3)', () => {
  assert.equal(parseUtcTimestampMs('2026-12-18 03:08:19'), t(3, 8, 19))
  assert.equal(parseUtcTimestampMs('2026-12-18T04:32:01.332Z'), t(4, 32, 1, 332))
  assert.equal(parseUtcTimestampMs('2026-12-18T04:32:01'), t(4, 32, 1))
  assert.equal(parseUtcTimestampMs(''), undefined)
  assert.equal(parseUtcTimestampMs('1970-01-01 00:00:00'), undefined)
  assert.equal(parseUtcTimestampMs('invalid'), undefined)
  assert.equal(formatBrasiliaHourMinute(parseUtcTimestampMs('2026-12-18 03:08:19')), '00:08 BRT')
  assert.equal(formatBrasiliaHourMinute(parseUtcTimestampMs('2026-12-18 04:32:01.332Z')), '01:32 BRT')
})

test('sessão reaproveitada: recorte por janela separa workers e nunca usa o total da sessão', async () => {
  const fx = createFixture()
  try {
    const created = t(1, 0)
    const closed = t(3, 0)
    fx.insertItem({
      uid: 'item-90',
      number: 90,
      ownerBotId: 'bot-a',
      chatId: 'chat-main',
      status: 'done',
      createdAt: created,
      closedAt: closed
    })
    fx.insertContext({
      id: 'ctx_w1',
      assignee: 'sess-worker',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T02:00:00.000Z',
      status: 'completed',
      originRef: 'bot-item:item-90',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_w2',
      assignee: 'sess-worker',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 02:10:00',
      completedAt: '2026-12-18T02:40:00.000Z',
      status: 'completed',
      originRef: 'bot-item:item-90',
      workerState: 'succeeded'
    })
    fx.insertDomainRecord('sess-worker', ['ses_worker'])
    fx.insertDomainRecord('chat-main', ['ses_main'])
    fx.insertSessionTotals('ses_worker', { input: 9999, output: 999 })
    fx.insertSessionTotals('ses_main', {
      input: 1000,
      output: 200,
      reasoning: 50,
      cacheRead: 5000
    })
    // Mensagens da sessão reaproveitada: cada worker só leva sua janela.
    fx.insertMessage('ses_worker', t(1, 9, 59), { input: 1, output: 1 })
    fx.insertMessage('ses_worker', t(1, 10), {
      input: 100,
      output: 10,
      reasoning: 7,
      cacheRead: 1000,
      cacheWrite: 5,
      cost: 0.01
    })
    fx.insertMessage('ses_worker', t(1, 30), { input: 50, output: 5 })
    fx.insertMessage('ses_worker', t(1, 59, 59), { input: 25, output: 2 })
    fx.insertMessage('ses_worker', t(2, 5), { input: 500, output: 50 })
    fx.insertMessage('ses_worker', t(2, 10), { input: 70, output: 7 })
    fx.insertMessage('ses_worker', t(2, 40), { input: 30, output: 3 })
    fx.insertMessage('ses_worker', t(2, 40, 1), { input: 999, output: 999 })
    // Mensagens do bot principal na janela do item (created_at..closed_at inclusivo).
    fx.insertMessage('ses_main', t(0, 59, 59), { input: 1, output: 1 })
    fx.insertMessage('ses_main', t(1, 0), {
      input: 200,
      output: 20,
      reasoning: 3,
      cacheRead: 2000
    })
    fx.insertMessage('ses_main', t(2, 0), { input: 100, output: 10 })
    fx.insertMessage('ses_main', t(3, 0), { input: 300, output: 30 })
    fx.insertMessage('ses_main', t(3, 0, 1), { input: 400, output: 40 })

    const usage = await readLocalUsage(fx.options(closed + 60_000))

    const w1 = usage.dispatches.ctx_w1
    const w2 = usage.dispatches.ctx_w2
    assert.equal(w1?.dispatchedAtMs, t(1, 10))
    assert.equal(w1?.completedAtMs, t(2, 0))
    assert.equal(w1?.timingStatus, 'completed')
    assert.equal(w1?.workerState, 'succeeded')
    assert.equal(w1?.dispatchStatus, 'completed')
    // Recorte `[dispatched_at, início do próximo despacho da mesma nativa)` ou até agora:
    // w1 vai até 02:10 (inclui a chamada de 02:05) e w2 segue até agora (inclui 02:40:01).
    assert.deepEqual(w1?.tokens, {
      input: 675,
      output: 67,
      reasoning: 7,
      cacheRead: 1000,
      cacheWrite: 5,
      cost: 0.01
    })
    assert.equal(w1?.tokensPartial, undefined)
    assert.equal(w1?.rounds?.total, 4)
    assert.equal(w1?.rounds?.medianContext, 275)
    assert.equal(w1?.rounds?.peakContext, 1105)
    assert.equal(w1?.rounds?.peakRound, 1)
    assert.equal(w1?.rounds?.lastContext, 500)
    // Mesmo com a sessão total 9999, o segundo despacho recebe apenas sua janela.
    assert.deepEqual(w2?.tokens, {
      input: 1099,
      output: 1009,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(w2?.rounds?.total, 3)
    assert.equal(w2?.rounds?.medianContext, 70)
    assert.equal(w2?.rounds?.peakContext, 999)
    assert.equal(w2?.rounds?.peakRound, 3)

    const item = usage.itemsByKey['bot-a#90']
    assert.ok(item)
    assert.equal(item?.uid, 'item-90')
    assert.equal(item?.timeStatus, 'closed')
    assert.equal(item?.createdAtMs, created)
    assert.equal(item?.closedAtMs, closed)
    assert.equal(item?.principal?.chatId, 'chat-main')
    assert.deepEqual(item?.principal?.tokens, {
      input: 600,
      output: 60,
      reasoning: 3,
      cacheRead: 2000,
      cacheWrite: 0
    })
    // Rodadas do bot principal recortadas pela janela do item (não a sessão inteira).
    assert.equal(item?.principal?.rounds?.total, 3)
    assert.deepEqual(
      item?.principal?.rounds?.rounds.map((round) => round.context),
      [2200, 100, 300]
    )
    assert.equal(item?.principal?.rounds?.medianContext, 300)
    assert.equal(item?.principal?.rounds?.peakContext, 2200)
    assert.equal(item?.principal?.rounds?.peakRound, 1)
    assert.equal(item?.principal?.rounds?.lastContext, 300)
    assert.deepEqual(item?.tokens, {
      input: 2374,
      output: 1136,
      reasoning: 10,
      cacheRead: 3000,
      cacheWrite: 5,
      cost: 0.01
    })
    assert.equal(item?.tokensPartial, undefined)
    assert.deepEqual(item?.dispatchIds, ['ctx_w1', 'ctx_w2'])
    assert.equal(usage.itemsByUid['item-90'], item)

    // Chip do card do bot = rodadas reais de `message` da sessão nativa atual
    // (inclui `message.data.cost`; totais defasados de `session` só são fallback).
    assert.deepEqual(usage.chatTokens['chat-main'], {
      input: 1001,
      output: 101,
      reasoning: 3,
      cacheRead: 2000,
      cacheWrite: 0
    })
    // Rodadas do card = mensagens assistant com tokens da sessão nativa atual do chat.
    assert.equal(usage.chatRounds['chat-main']?.total, 5)
    assert.equal(usage.chatRounds['chat-main']?.medianContext, 300)
    assert.equal(usage.chatRounds['chat-main']?.peakContext, 2200)
    assert.equal(usage.chatRounds['chat-main']?.peakRound, 2)
    assert.equal(usage.chatRounds['chat-main']?.lastContext, 400)
    assert.equal(formatItemDuration(item, closed + 60_000), '2h')
    assert.equal(formatDispatchDuration(w1, closed), '50m0s')
  } finally {
    fx.cleanup()
  }
})

test('stop_unknown não tem fim nem soma tempo; em andamento é parcial; tokens do trecho aparecem marcados', async () => {
  const fx = createFixture()
  try {
    const created = t(1, 0)
    const now = t(3, 0)
    fx.insertItem({
      uid: 'item-98',
      number: 98,
      ownerBotId: 'bot-a',
      chatId: 'chat-main',
      status: 'working',
      createdAt: created,
      closedAt: null
    })
    fx.insertContext({
      id: 'ctx_done',
      assignee: 'sess-done',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 01:05:00',
      completedAt: '2026-12-18T01:20:00.000Z',
      status: 'completed',
      originRef: 'bot-item:item-98',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_stop',
      assignee: 'sess-stop',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 01:30:00',
      completedAt: null,
      status: 'dispatched',
      originRef: 'bot-item:item-98',
      workerState: 'stop_unknown'
    })
    fx.insertContext({
      id: 'ctx_later',
      assignee: 'sess-stop',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 02:30:00',
      completedAt: null,
      status: 'dispatched',
      originRef: 'bot-item:item-98',
      workerState: 'ready'
    })
    fx.insertContext({
      id: 'ctx_run',
      assignee: 'sess-run',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 02:00:00',
      completedAt: null,
      status: 'dispatched',
      originRef: 'bot-item:item-98',
      workerState: 'ready'
    })
    fx.insertDomainRecord('sess-done', ['ses_done'])
    fx.insertDomainRecord('sess-stop', ['ses_stop'])
    fx.insertDomainRecord('sess-run', ['ses_run'])
    fx.insertDomainRecord('chat-main', ['ses_main'])
    fx.insertMessage('ses_done', t(1, 10), { input: 100, output: 10 })
    fx.insertMessage('ses_stop', t(1, 40), { input: 400, output: 40 })
    // Mensagem depois do próximo despacho na mesma sessão: o trecho aberto de ctx_stop para em 02:30.
    fx.insertMessage('ses_stop', t(2, 35), { input: 50, output: 5 })
    fx.insertMessage('ses_run', t(2, 5), { input: 70, output: 7 })
    fx.insertMessage('ses_run', t(2, 55), { input: 20, output: 2 })
    fx.insertMessage('ses_main', t(1, 30), { input: 10, output: 1 })
    fx.insertMessage('ses_main', t(2, 59), { input: 5, output: 1 })

    const usage = await readLocalUsage(fx.options(now))
    const done = usage.dispatches.ctx_done
    const stop = usage.dispatches.ctx_stop
    const later = usage.dispatches.ctx_later
    const run = usage.dispatches.ctx_run

    assert.equal(done?.timingStatus, 'completed')
    assert.deepEqual(done?.tokens, {
      input: 100,
      output: 10,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(formatDispatchDuration(done, now), '15m0s')

    assert.equal(stop?.timingStatus, 'no-end')
    assert.equal(stop?.dispatchedAtMs, t(1, 30))
    assert.equal(stop?.completedAtMs, undefined)
    assert.equal(stop?.workerState, 'stop_unknown')
    assert.deepEqual(stop?.tokens, {
      input: 400,
      output: 40,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(stop?.rounds?.total, 1)
    assert.equal(stop?.rounds?.lastContext, 400)
    assert.equal(stop?.tokensPartial, true)
    assert.equal(formatDispatchDuration(stop, now), '—')

    assert.equal(later?.timingStatus, 'running')
    assert.deepEqual(later?.tokens, {
      input: 50,
      output: 5,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(later?.tokensPartial, true)
    assert.equal(formatDispatchDuration(later, now), '30m')

    assert.equal(run?.timingStatus, 'running')
    assert.deepEqual(run?.tokens, {
      input: 90,
      output: 9,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })

    const item = usage.itemsByKey['bot-a#98']
    assert.equal(item?.timeStatus, 'running')
    assert.equal(item?.createdAtMs, created)
    assert.equal(item?.closedAtMs, undefined)
    assert.equal(formatItemDuration(item, now), '2h')
    // Total inclui o trecho parcial de stop_unknown, mas o tempo somado dos workers não.
    assert.deepEqual(item?.tokens, {
      input: 655,
      output: 66,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(item?.tokensPartial, true)
    assert.equal(item?.principal?.chatId, 'chat-main')
    assert.deepEqual(item?.principal?.tokens, {
      input: 15,
      output: 2,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(item?.principal?.rounds?.total, 2)
    assert.equal(item?.principal?.rounds?.medianContext, 7.5)
    assert.equal(item?.principal?.rounds?.peakContext, 10)
    assert.equal(item?.principal?.rounds?.lastContext, 5)
    const itemUsages = (item?.dispatchIds ?? []).map((id) => usage.dispatches[id])
    const summary = summarizeDispatchDurations(itemUsages, now)
    assert.equal(summary.completedCount, 1)
    assert.equal(summary.runningCount, 2)
    assert.equal(summary.noEndCount, 1)
    assert.equal(summary.completedMs, 15 * 60_000)
  } finally {
    fx.cleanup()
  }
})

test('despacho ligado por item_links (kind=dispatch) soma worker + principal sem duplicar origin_ref', async () => {
  const fx = createFixture()
  try {
    const created = t(1, 0)
    const now = t(3, 0)
    for (const [uid, number] of [
      ['item-98', 98],
      ['item-100', 100]
    ] as const) {
      fx.insertItem({
        uid,
        number,
        ownerBotId: 'bot-a',
        chatId: 'chat-main',
        status: 'working',
        createdAt: created,
        closedAt: null
      })
    }
    fx.insertItem({
      uid: 'item-101',
      number: 101,
      ownerBotId: 'bot-a',
      chatId: 'chat-main',
      status: 'working',
      createdAt: created,
      closedAt: null
    })
    fx.insertItem({
      uid: 'item-102',
      number: 102,
      ownerBotId: 'bot-a',
      chatId: 'chat-main',
      status: 'done',
      createdAt: created,
      closedAt: t(2, 0)
    })
    // Despacho em andamento com origin_ref no item 98 e vínculo explícito no item 100.
    fx.insertContext({
      id: 'ctx_e0a8',
      assignee: 'sess-worker',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: null,
      status: 'dispatched',
      originRef: 'bot-item:item-98',
      workerState: 'ready'
    })
    fx.insertItemLink('item-98', 'dispatch', 'ctx_e0a8')
    fx.insertItemLink('item-100', 'dispatch', 'ctx_e0a8')
    // Vínculo que aponta para despacho inexistente em dispatch_contexts é ignorado.
    fx.insertItemLink('item-100', 'dispatch', 'ctx_inexistente')
    // Despacho concluído sem origin_ref, ligado só por item_links ao item 102.
    fx.insertContext({
      id: 'ctx_done2',
      assignee: 'sess-done',
      creator: 'chat-done',
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:40:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertItemLink('item-102', 'dispatch', 'ctx_done2')
    // Despacho que só aparece em vínculos de outros kinds não deve entrar no item 101.
    fx.insertContext({
      id: 'ctx_pr',
      assignee: 'sess-pr',
      creator: 'chat-pr',
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:20:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertItemLink('item-101', 'pr', 'ctx_pr')
    fx.insertItemLink('item-101', 'url', 'ctx_pr')
    fx.insertItemLink('item-101', 'file', 'ctx_pr')
    fx.insertItemLink('item-101', 'automation', 'ctx_pr')

    fx.insertDomainRecord('sess-worker', ['ses_worker'])
    fx.insertDomainRecord('chat-main', ['ses_main'])
    fx.insertDomainRecord('sess-done', ['ses_done'])
    fx.insertDomainRecord('chat-done', ['ses_chat_done'])
    fx.insertDomainRecord('sess-pr', ['ses_pr'])
    fx.insertMessage('ses_worker', t(0, 50), { input: 7, output: 7 })
    fx.insertMessage('ses_worker', t(1, 20), { input: 100, output: 20 })
    fx.insertMessage('ses_main', t(0, 59, 59), { input: 1, output: 1 })
    fx.insertMessage('ses_main', t(1, 30), { input: 30, output: 3 })
    fx.insertMessage('ses_main', t(2, 59), { input: 5, output: 1 })
    fx.insertMessage('ses_done', t(1, 20), { input: 50, output: 5 })
    fx.insertMessage('ses_done', t(2, 10), { input: 999, output: 999 })
    fx.insertMessage('ses_chat_done', t(1, 5), { input: 10, output: 1 })
    fx.insertMessage('ses_chat_done', t(2, 0), { input: 20, output: 2 })
    fx.insertMessage('ses_pr', t(1, 15), { input: 777, output: 77 })

    const usage = await readLocalUsage(fx.options(now))

    const worker = usage.dispatches.ctx_e0a8
    assert.deepEqual(worker?.tokens, {
      input: 100,
      output: 20,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(worker?.tokensPartial, true)
    assert.equal(worker?.itemUid, 'item-98')

    // `chat-main` é compartilhado por 2+ itens deste fixture (multi-assunto): o principal
    // compartilhado é excluído da soma de cada item sem marcar tokensPartial falso.
    const expectedRunning = {
      input: 100,
      output: 20,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    }
    const origin = usage.itemsByKey['bot-a#98']
    const linked = usage.itemsByKey['bot-a#100']
    assert.ok(origin)
    assert.ok(linked)
    assert.deepEqual(linked?.tokens, expectedRunning)
    // Item ao vivo com telemetria conhecida dos participantes não vira "parcial" falso.
    assert.equal(linked?.tokensPartial, undefined)
    assert.equal(itemTelemetryState(linked), 'live')
    assert.equal(linked?.principal?.chatId, 'chat-main')
    assert.equal(linked?.principal?.excludedSharedHome, true)
    assert.equal(linked?.principal?.tokens, undefined)
    assert.equal(linked?.principal?.rounds, undefined)
    assert.equal(linked?.costBreakdown?.sharedHomeExcluded, true)
    assert.equal(linked?.costBreakdown?.excludedHomeCount, 1)
    assert.deepEqual(linked?.dispatchIds, ['ctx_e0a8'])
    // Item com origin_ref + item_links do mesmo despacho não duplica worker nem principal.
    assert.deepEqual(origin?.tokens, expectedRunning)
    assert.equal(origin?.tokensPartial, undefined)
    assert.equal(itemTelemetryState(origin), 'live')
    assert.equal(origin?.principal?.chatId, 'chat-main')
    assert.equal(origin?.principal?.excludedSharedHome, true)
    assert.equal(origin?.principal?.tokens, undefined)
    assert.equal(origin?.principal?.rounds, undefined)
    assert.deepEqual(origin?.dispatchIds, ['ctx_e0a8'])

    const closedLinked = usage.itemsByKey['bot-a#102']
    // Sem próximo despacho na mesma nativa, o recorte vai até agora (inclui a chamada 30 min depois).
    assert.deepEqual(closedLinked?.tokens, {
      input: 1079,
      output: 1007,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(usage.dispatches.ctx_done2?.rounds?.total, 2)
    assert.equal(closedLinked?.tokensPartial, undefined)
    assert.equal(closedLinked?.principal?.chatId, 'chat-done')
    assert.deepEqual(closedLinked?.principal?.tokens, {
      input: 30,
      output: 3,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(closedLinked?.principal?.rounds?.total, 2)
    assert.equal(closedLinked?.principal?.rounds?.peakContext, 20)
    assert.equal(closedLinked?.principal?.rounds?.peakRound, 2)
    assert.deepEqual(closedLinked?.dispatchIds, ['ctx_done2'])

    const otherKinds = usage.itemsByKey['bot-a#101']
    assert.ok(otherKinds)
    assert.equal(otherKinds?.tokens, undefined)
    assert.equal(otherKinds?.principal, undefined)
    assert.equal(otherKinds?.dispatchIds, undefined)

    // Schema sem item_links degrada para "sem vínculos": origin_ref continua igual.
    fx.dropItemLinks()
    const withoutLinks = await readLocalUsage(fx.options(now))
    const linkedAfterDrop = withoutLinks.itemsByKey['bot-a#100']
    assert.ok(linkedAfterDrop)
    assert.equal(linkedAfterDrop?.tokens, undefined)
    assert.equal(linkedAfterDrop?.principal, undefined)
    assert.equal(linkedAfterDrop?.dispatchIds, undefined)
    assert.deepEqual(withoutLinks.itemsByKey['bot-a#98']?.tokens, expectedRunning)
    assert.deepEqual(withoutLinks.itemsByKey['bot-a#98']?.dispatchIds, ['ctx_e0a8'])
    assert.equal(withoutLinks.itemsByKey['bot-a#102']?.tokens, undefined)
  } finally {
    fx.cleanup()
  }
})

test('sem nativo no handle chain e sessão sem uso ficam ocultos (sem inventar zero); banco ausente degrada para sem dado', async () => {
  const fx = createFixture()
  try {
    const created = t(1, 0)
    const closed = t(2, 0)
    fx.insertItem({
      uid: 'item-87',
      number: 87,
      ownerBotId: 'bot-b',
      chatId: 'chat-old',
      status: 'done',
      createdAt: created,
      closedAt: closed
    })
    fx.insertContext({
      id: 'ctx_old',
      assignee: 'sess-unknown',
      creator: 'chat-old',
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:30:00.000Z',
      status: 'completed',
      originRef: 'bot-item:item-87',
      workerState: 'succeeded'
    })
    // Chat antigo: a cadeia atual só tem uma sessão nativa criada depois da janela do item.
    fx.insertDomainRecord('chat-old', ['ses_new'])
    fx.insertDomainRecord('chat-zero', ['ses_zero'])
    fx.insertSessionTotals('ses_new', { input: 500, output: 50 })
    fx.insertSessionTotals('ses_zero', { input: 0, output: 0 })
    fx.insertMessage('ses_new', t(5, 0), { input: 500, output: 50 })

    const usage = await readLocalUsage(fx.options(t(6, 0)))
    const item = usage.itemsByKey['bot-b#87']
    assert.ok(item)
    assert.equal(item?.timeStatus, 'closed')
    assert.equal(item?.tokens, undefined)
    assert.deepEqual(item?.principal, { chatId: 'chat-old' })
    const dispatch = usage.dispatches.ctx_old
    // Tempo real existe mesmo sem sessão nativa; tokens do worker ficam ocultos.
    assert.equal(dispatch?.timingStatus, 'completed')
    assert.deepEqual(dispatch?.tokens, undefined)
    assert.equal(formatDispatchDuration(dispatch, t(6, 0)), '20m0s')
    // Acumulado do chat usa a sessão atual; sessão sem uso não gera chip.
    assert.deepEqual(usage.chatTokens['chat-old'], {
      input: 500,
      output: 50,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(usage.chatRounds['chat-old']?.total, 1)
    assert.equal(usage.chatRounds['chat-old']?.lastContext, 500)
    assert.equal(usage.chatTokens['chat-zero'], undefined)
    assert.equal(usage.chatRounds['chat-zero'], undefined)

    // Sem o opencode.db: tempo continua vindo de bot-items/orchestration; tokens ficam ocultos.
    const noOpencode = await readLocalUsage({
      now: t(6, 0),
      paths: { ...fx.paths, opencodeDb: path.join(fx.dir, 'nao-existe.db') }
    })
    assert.equal(noOpencode.itemsByKey['bot-b#87']?.timeStatus, 'closed')
    assert.equal(noOpencode.itemsByKey['bot-b#87']?.tokens, undefined)
    assert.equal(noOpencode.dispatches.ctx_old?.tokens, undefined)
    assert.deepEqual(noOpencode.chatTokens, {})
    assert.deepEqual(noOpencode.chatRounds, {})

    // Arquivo inválido/schema quebrado nunca lança: devolve snapshot vazio.
    const invalidFile = path.join(fx.dir, 'broken.sqlite')
    writeFileSync(invalidFile, 'not a sqlite database')
    const broken = await readLocalUsage({
      now: t(6, 0),
      paths: {
        orchestrationDb: invalidFile,
        botItemsDb: invalidFile,
        agentSessionDomainDb: invalidFile,
        opencodeDb: path.join(fx.dir, 'missing.db')
      }
    })
    assert.deepEqual(broken, {
      sessionModels: {},
      chatTokens: {},
      chatRounds: {},
      dispatches: {},
      itemsByUid: {},
      itemsByKey: {}
    })
  } finally {
    fx.cleanup()
  }
})

test('sessões: modelo/provedor vivo vem de agent-session-domain.db e cai para session.model do OpenCode sem sobrescrever o registro', async () => {
  const fx = createFixture()
  try {
    const now = t(6, 0)
    fx.insertDomainRecord('chat-live', ['ses_live'], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      lastTurn: { state: 'settled', at: t(4, 0) }
    })
    fx.insertSessionTotals('ses_live', { input: 100, output: 10, cacheRead: 50 })
    fx.enableSessionModelColumn()
    fx.setSessionModel('ses_live', JSON.stringify({ id: 'outro/modelo', providerID: 'x' }))

    fx.insertDomainRecord('chat-antigravity', ['ses_ag'], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' }
    })

    fx.insertDomainRecord('chat-fallback', ['ses_fallback'], {
      provider: 'opencode',
      lastTurn: { state: 'settled', at: t(5, 0) }
    })
    fx.insertSessionTotals('ses_fallback', { input: 20, output: 5, cacheRead: 10 })
    fx.setSessionModel(
      'ses_fallback',
      JSON.stringify({ id: 'deepseek-v4.1-flash', providerID: 'opencode-go', variant: 'max' })
    )

    fx.insertDomainRecord('chat-sem-modelo', ['ses_sem'])

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.sessionModels?.['chat-live'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high',
      lastTurnAtMs: t(4, 0)
    })
    assert.deepEqual(usage.sessionModels?.['chat-antigravity'], {
      provider: 'antigravity',
      model: 'gemini-4-neon'
    })
    assert.deepEqual(usage.sessionModels?.['chat-fallback'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'max',
      effortSource: 'saved',
      lastTurnAtMs: t(5, 0)
    })
    assert.equal(usage.sessionModels?.['chat-sem-modelo'], undefined)
  } finally {
    fx.cleanup()
  }
})

test('cache miss: marca só rodadas > 1 com perda real de cache (inclusive além das 32 do payload) e nunca a 1ª rodada', async () => {
  const fx = createFixture()
  try {
    const now = t(6, 0)
    fx.insertDomainRecord('chat-miss', ['ses_miss'])
    fx.insertSessionTotals('ses_miss', { input: 500_000, output: 3_000, cacheRead: 500_000 })
    fx.insertMessage('ses_miss', t(1, 0), { input: 35_608, cacheRead: 1_792, output: 24 })
    fx.insertMessage('ses_miss', t(1, 1), { input: 35_372, cacheRead: 10_240, output: 212 })
    fx.insertMessage('ses_miss', t(1, 2), { input: 509, cacheRead: 46_592, output: 100 })
    fx.insertMessage('ses_miss', t(1, 3), { input: 101_552, cacheRead: 1_792, output: 97 })
    fx.insertMessage('ses_miss', t(1, 4), { input: 800, cacheRead: 101_000, output: 50 })
    fx.insertMessage('ses_miss', t(1, 5), { input: 106_000, cacheRead: 1_792, output: 60 })
    fx.insertMessage('ses_miss', t(1, 6), { input: 109_000, cacheRead: 12_288, output: 70 })

    fx.insertDomainRecord('chat-long', ['ses_long'])
    fx.insertSessionTotals('ses_long', { input: 900_000, output: 3_000, cacheRead: 900_000 })
    fx.insertMessage('ses_long', t(2, 0), { input: 30_000, cacheRead: 5_000, output: 20 })
    fx.insertMessage('ses_long', t(2, 1), { input: 50_000, cacheRead: 1_000, output: 30 })
    for (let index = 2; index < 35; index += 1) {
      fx.insertMessage('ses_long', t(2, 2 + index), {
        input: 500,
        cacheRead: 40_000 + index * 100,
        output: 10
      })
    }

    const usage = await readLocalUsage(fx.options(now))
    const series = usage.chatRounds['chat-miss']
    assert.ok(series)
    assert.equal(series.missCount, 3)
    assert.equal(series.total, 7)
    assert.equal(series.rounds[0]?.cacheMiss, undefined)
    assert.equal(series.rounds[1]?.cacheMiss, undefined)
    assert.equal(series.rounds[2]?.cacheMiss, undefined)
    assert.equal(series.rounds[3]?.cacheMiss, true)
    assert.equal(series.rounds[4]?.cacheMiss, undefined)
    assert.equal(series.rounds[5]?.cacheMiss, true)
    assert.equal(series.rounds[6]?.cacheMiss, true)

    const longSeries = usage.chatRounds['chat-long']
    assert.ok(longSeries)
    assert.equal(longSeries.total, 35)
    assert.equal(longSeries.rounds.length, 32)
    assert.equal(longSeries.missCount, 1)
    assert.equal(longSeries.rounds[0]?.cacheMiss, undefined)
  } finally {
    fx.cleanup()
  }
})

test('rodadas: assistant com tokens, contexto soma cache.write, reasoning fora de output e payload limitado', async () => {
  const fx = createFixture()
  try {
    const now = t(4, 0)
    fx.insertDomainRecord('chat-r', ['ses_rounds'])
    fx.insertSessionTotals('ses_rounds', { input: 130, output: 16, cacheRead: 1090, cacheWrite: 50 })
    // User com tokens e assistant sem tokens não viram rodada.
    fx.insertMessage(
      'ses_rounds',
      t(1, 0),
      { input: 999, output: 999 },
      { role: 'user', total: 1998 }
    )
    fx.insertMessage('ses_rounds', t(1, 1), { input: 0, output: 0 }, { total: 0 })
    // Contexto = input 100 + cache.read 1000 + cache.write 50 = 1150; reasoning 7 fica fora de output.
    fx.insertMessage(
      'ses_rounds',
      t(1, 2),
      { input: 100, output: 10, reasoning: 7, cacheRead: 1000, cacheWrite: 50, cost: 0.02 },
      { total: 1167 }
    )
    fx.insertMessage(
      'ses_rounds',
      t(1, 3),
      { input: 20, output: 4, cacheRead: 90 },
      { total: 114 }
    )
    fx.insertMessage(
      'ses_rounds',
      t(1, 4),
      { input: 10, output: 2, cacheRead: 0, cacheWrite: 0 },
      { total: 12 }
    )
    fx.insertDomainRecord('chat-many', ['ses_many'])
    fx.insertSessionTotals('ses_many', { input: 820, output: 40 })
    for (let index = 1; index <= 40; index += 1) {
      fx.insertMessage(
        'ses_many',
        t(2, 0, index),
        { input: index, output: 1 },
        { total: index + 1 }
      )
    }

    const usage = await readLocalUsage(fx.options(now))

    assert.deepEqual(usage.chatTokens['chat-r'], {
      input: 130,
      output: 16,
      reasoning: 7,
      cacheRead: 1090,
      cacheWrite: 50,
      cost: 0.02
    })
    const series = usage.chatRounds['chat-r']
    assert.ok(series)
    assert.equal(series?.total, 3)
    assert.deepEqual(
      series?.rounds.map((round) => round.context),
      [1150, 110, 10]
    )
    assert.equal(series?.rounds[0]?.cacheWrite, 50)
    assert.equal(series?.rounds[0]?.output, 10)
    assert.equal(series?.medianContext, 110)
    assert.equal(series?.peakContext, 1150)
    assert.equal(series?.peakRound, 1)
    assert.equal(series?.lastContext, 10)

    // Payload guarda as últimas 32 rodadas, mas o total/resumo cobrem as 40.
    const many = usage.chatRounds['chat-many']
    assert.ok(many)
    assert.equal(many?.total, 40)
    assert.equal(many?.rounds.length, 32)
    assert.equal(many?.rounds[0]?.input, 9)
    assert.equal(many?.rounds[31]?.input, 40)
    assert.equal(many?.lastContext, 40)
  } finally {
    fx.cleanup()
  }
})
