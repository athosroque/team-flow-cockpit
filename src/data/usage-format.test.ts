// Regressão do cálculo/formatacão de tempo e tokens (item 98/100).
import { assert, test } from 'orca/testing'
import type { DispatchUsage, ItemUsage, TokenUsageSummary } from '../types'
import {
  dispatchDurationMs,
  formatDispatchDuration,
  formatDurationCoarse,
  formatDurationPrecise,
  formatCostUsdApprox,
  formatCostUsdExact,
  formatItemCacheHitLabel,
  formatItemDuration,
  formatTokenCount,
  formatTokenUsageBreakdown,
  formatTokenUsageInline,
  hasTokenUsage,
  itemCacheHitSummary,
  itemCostUsd,
  itemDurationMs,
  itemExecutionElapsedMs,
  itemExecutionStartedAtMs,
  itemQueueWaitMs,
  itemTelemetryState,
  summarizeDispatchDurations
} from './usage-format'
import { formatCacheHitPercent } from './usage-rounds'

function tokens(partial: Partial<TokenUsageSummary> = {}): TokenUsageSummary {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    reasoning: 0,
    ...partial
  }
}

const T0 = Date.UTC(2026, 11, 18, 3, 0, 0)

test('tokens: formatação compacta e linha ↑/↓ como na prévia', () => {
  assert.equal(formatTokenCount(3_310_000), '3,31M')
  assert.equal(formatTokenCount(93_300), '93,3k')
  assert.equal(formatTokenCount(157_700), '157,7k')
  assert.equal(formatTokenCount(21_600), '21,6k')
  assert.equal(formatTokenCount(116_500_000), '116,5M')
  assert.equal(formatTokenCount(224_000), '224,0k')
  assert.equal(formatTokenCount(999), '999')
  assert.equal(formatTokenCount(0), '0')
  assert.equal(formatTokenCount(undefined), '—')
  assert.equal(formatTokenCount(-1), '—')

  const usage = tokens({ input: 3_310_000, output: 93_300, cacheRead: 53_723_604, reasoning: 124_483 })
  assert.equal(formatTokenUsageInline(usage), '↑3,31M ↓93,3k')
  assert.match(formatTokenUsageBreakdown(usage), /Entrada nova: 3\.310\.000/)
  assert.match(formatTokenUsageBreakdown(usage), /Cache lido: 53\.723\.604/)
  assert.match(formatTokenUsageBreakdown(usage), /Raciocínio: 124\.483/)
  assert.equal(hasTokenUsage(usage), true)
  assert.equal(hasTokenUsage(tokens()), false)
  assert.equal(hasTokenUsage(undefined), false)
  assert.equal(hasTokenUsage(tokens({ cacheRead: 10 })), true)
})

test('duração: precisão de segundos arredonda como na prévia; compacta usa minutos', () => {
  assert.equal(formatDurationPrecise(5022.332 * 1000), '1h23m42s')
  assert.equal(formatDurationPrecise(2145.925 * 1000), '35m46s')
  assert.equal(formatDurationPrecise(1409.769 * 1000), '23m30s')
  assert.equal(formatDurationPrecise(265.332 * 1000), '4m25s')
  assert.equal(formatDurationPrecise(1160.217 * 1000), '19m20s')
  assert.equal(formatDurationPrecise(undefined), '—')
  assert.equal(formatDurationCoarse(4413.656 * 1000), '1h13m')
  assert.equal(formatDurationCoarse(112 * 60 * 1000 + 20_800), '1h52m')
  assert.equal(formatDurationCoarse(45_000), '45s')
  assert.equal(formatDurationCoarse(-5), '—')
})

test('worker concluído com sucesso mostra segundos; stopped/falha usa minutos; em andamento é parcial; sem fim = —', () => {
  const now = T0 + 5 * 3_600_000
  const succeeded: DispatchUsage = {
    dispatchedAtMs: T0,
    completedAtMs: T0 + 5022.332 * 1000,
    timingStatus: 'completed',
    workerState: 'succeeded',
    dispatchStatus: 'completed'
  }
  assert.equal(dispatchDurationMs(succeeded, now), 5022.332 * 1000)
  assert.equal(formatDispatchDuration(succeeded, now), '1h23m42s')

  const stopped: DispatchUsage = {
    dispatchedAtMs: T0,
    completedAtMs: T0 + 4413.656 * 1000,
    timingStatus: 'completed',
    workerState: 'stopped',
    dispatchStatus: 'failed'
  }
  assert.equal(formatDispatchDuration(stopped, now), '1h13m')

  const running: DispatchUsage = {
    dispatchedAtMs: T0,
    timingStatus: 'running',
    workerState: 'ready',
    dispatchStatus: 'dispatched'
  }
  assert.equal(dispatchDurationMs(running, T0 + 2 * 3_600_000 + 46 * 60_000 + 59_000), 2 * 3_600_000 + 46 * 60_000 + 59_000)
  assert.equal(formatDispatchDuration(running, T0 + 2 * 3_600_000 + 46 * 60_000 + 59_000), '2h46m')

  const noEnd: DispatchUsage = {
    dispatchedAtMs: T0,
    timingStatus: 'no-end',
    workerState: 'stop_unknown',
    dispatchStatus: 'dispatched',
    tokens: tokens({ input: 946_000, output: 19_000 }),
    tokensPartial: true
  }
  assert.equal(dispatchDurationMs(noEnd, now), undefined)
  assert.equal(formatDispatchDuration(noEnd, now), '—')
  assert.equal(formatDispatchDuration(undefined, now), '—')
  assert.equal(formatDispatchDuration({ timingStatus: 'no-end' }, now), '—')
})

test('item em andamento usa agora − created_at; finalizado usa closed_at − created_at; sem dado = —', () => {
  const created = Date.UTC(2026, 11, 17, 0, 42, 57, 769)
  const closed = Date.UTC(2026, 11, 17, 2, 35, 18, 601)
  const finalized: ItemUsage = {
    createdAtMs: created,
    closedAtMs: closed,
    timeStatus: 'closed'
  }
  assert.equal(itemDurationMs(finalized, closed + 999_999), closed - created)
  assert.equal(formatItemDuration(finalized, closed + 999_999), '1h52m')

  const running: ItemUsage = {
    createdAtMs: created,
    timeStatus: 'running'
  }
  const at = created + 10 * 3_600_000 + 58 * 60_000 + 12_000
  assert.equal(itemDurationMs(running, at), at - created)
  assert.equal(formatItemDuration(running, at), '10h58m')

  assert.equal(formatItemDuration(undefined, at), '—')
  assert.equal(formatItemDuration({ createdAtMs: created, timeStatus: 'unknown' }, at), '—')
  assert.equal(
    formatItemDuration({ createdAtMs: created, closedAtMs: closed, timeStatus: 'closed' }, created - 1),
    '1h52m'
  )
})

test('soma dos workers: exemplos #95 (3 concluídos = 2h18m) e #90 (1h41m); parciais/sem fim ficam fora', () => {
  const completed = (ms: number): DispatchUsage => ({
    dispatchedAtMs: T0,
    completedAtMs: T0 + ms,
    timingStatus: 'completed',
    workerState: 'succeeded',
    dispatchStatus: 'completed'
  })
  const item90 = [
    completed((1 * 3600 + 13 * 60 + 33.656) * 1000),
    completed((23 * 60 + 29.769) * 1000),
    completed((4 * 60 + 25.332) * 1000)
  ]
  const summary90 = summarizeDispatchDurations(item90)
  assert.equal(summary90.completedCount, 3)
  assert.equal(summary90.runningCount, 0)
  assert.equal(summary90.noEndCount, 0)
  assert.equal(formatDurationCoarse(summary90.completedMs), '1h41m')

  const item95 = [
    completed((1 * 3600 + 23 * 60 + 42.332) * 1000),
    completed((35 * 60 + 45.925) * 1000),
    {
      dispatchedAtMs: T0,
      timingStatus: 'no-end',
      workerState: 'stop_unknown',
      tokens: tokens({ input: 946_000, output: 19_000 }),
      tokensPartial: true
    } satisfies DispatchUsage,
    completed((19 * 60 + 20.217) * 1000),
    {
      dispatchedAtMs: T0,
      timingStatus: 'running',
      workerState: 'ready',
      tokens: tokens({ input: 320_500, output: 34_800 }),
      tokensPartial: true
    } satisfies DispatchUsage
  ]
  const summary95 = summarizeDispatchDurations(item95, T0 + 3 * 3_600_000)
  assert.equal(summary95.completedCount, 3)
  assert.equal(summary95.runningCount, 1)
  assert.equal(summary95.noEndCount, 1)
  assert.equal(formatDurationCoarse(summary95.completedMs), '2h18m')
})

test('cache hit consolidado do item: fórmula única, divisor zero/cacheRead 0 omitem e rótulo limpo', () => {
  assert.equal(itemCacheHitSummary(null), null)
  assert.equal(itemCacheHitSummary(undefined), null)
  assert.equal(itemCacheHitSummary(tokens({ input: 0, cacheRead: 0 })), null)
  assert.equal(itemCacheHitSummary(tokens({ input: 100, cacheRead: 0 })), null)
  assert.equal(itemCacheHitSummary(tokens({ input: 0, cacheRead: -1 })), null)
  assert.equal(itemCacheHitSummary(tokens({ input: Number.NaN, cacheRead: 100 })), null)
  assert.equal(formatItemCacheHitLabel(null), '')

  const cacheOnly = itemCacheHitSummary(tokens({ input: 0, cacheRead: 10 }))
  assert.equal(cacheOnly?.percent, 100)
  assert.equal(cacheOnly?.percentText, '100%')

  const highCache = itemCacheHitSummary(
    tokens({
      input: 590_000,
      cacheRead: 17_900_000,
      cacheWrite: 99_000_000,
      output: 5_000,
      reasoning: 1_000
    })
  )
  assert.ok(highCache)
  assert.equal(highCache?.percentText, '96,8%')
  assert.equal(highCache?.cacheReadText, '17,9M')
  assert.equal(highCache?.tone, 'ok')
  assert.equal(
    formatItemCacheHitLabel(highCache),
    'cache hit ~96,8% · 17,9M lidos'
  )
  assert.equal(
    formatItemCacheHitLabel(highCache, 'en'),
    'cache hit ~96.8% · 17.9M read'
  )
})

test('Item 178: fila, execução, live/partial e custo derivam sem inflar payload', () => {
  const created = T0
  const running: ItemUsage = {
    createdAtMs: created,
    executionStartedAtMs: created + 10_000,
    timeStatus: 'running',
    tokens: { ...tokens({ input: 10, output: 2 }), cost: 0.34 }
  }
  assert.equal(itemExecutionStartedAtMs(running), created + 10_000)
  assert.equal(itemQueueWaitMs(running), 0)
  assert.equal(itemQueueWaitMs(running, 0), 10_000)
  assert.equal(itemExecutionElapsedMs(running, created + 70_000), 60_000)
  assert.equal(itemCostUsd(running), 0.34)
  assert.equal(formatCostUsdApprox(running.tokens?.cost), '~$0,34')
  assert.equal(formatCostUsdApprox(0), undefined)
  assert.equal(itemTelemetryState(running), 'live')

  const queued: ItemUsage = {
    createdAtMs: created,
    executionStartedAtMs: created + 5 * 60_000,
    timeStatus: 'running',
    tokens: tokens({ input: 1, output: 1 })
  }
  assert.equal(itemQueueWaitMs(queued), 5 * 60_000)
  assert.equal(itemQueueWaitMs({ ...queued, executionStartedAtMs: created - 10_000 }, 0), 0)

  const partial: ItemUsage = {
    ...running,
    tokensPartial: true
  }
  assert.equal(itemTelemetryState(partial), 'partial')
  assert.equal(itemTelemetryState({ timeStatus: 'running' }), 'partial')
  assert.equal(itemTelemetryState({ timeStatus: 'closed', tokens: tokens({ input: 1 }) }), 'complete')
  assert.equal(itemTelemetryState(undefined), undefined)
})

test('Item 189: micro-custos (< $0,01) nunca viram ~$0,00 e formatCostUsdExact usa 4 casas', () => {
  assert.equal(formatCostUsdApprox(0.002), '< $0,01')
  assert.equal(formatCostUsdApprox(0.002, 'en'), '< $0.01')
  assert.equal(formatCostUsdApprox(0.00499), '< $0,01')
  assert.equal(formatCostUsdApprox(0.005), '~$0,01')
  assert.equal(formatCostUsdApprox(0.34), '~$0,34')
  assert.equal(formatCostUsdApprox(0.34, 'en'), '~$0.34')
  assert.equal(formatCostUsdApprox(0), undefined)
  assert.equal(formatCostUsdApprox(-1), undefined)
  assert.equal(formatCostUsdApprox(Number.NaN), undefined)
  assert.equal(formatCostUsdApprox(undefined), undefined)
  assert.equal(formatCostUsdExact(0.0023), 'US$ 0,0023')
  assert.equal(formatCostUsdExact(0.0023, 'en'), '$0.0023')
  assert.equal(formatCostUsdExact(0.34), 'US$ 0,34')
  assert.equal(formatCostUsdExact(0.34, 'en'), '$0.34')
  assert.equal(formatCostUsdExact(0), undefined)
  assert.equal(formatCostUsdExact(Number.NaN), undefined)
})

test('Item 189: formatCacheHitPercent unificada entre usage-rounds e usage-format', () => {
  assert.equal(formatCacheHitPercent(96.8), '96,8%')
  assert.equal(formatCacheHitPercent(96.8, 'en'), '96.8%')
  assert.equal(formatCacheHitPercent(50.04), '50%')
  assert.equal(formatCacheHitPercent(75.4), '75,4%')
  assert.equal(formatCacheHitPercent(9.7), '9,7%')
  assert.equal(formatCacheHitPercent(0), '0%')
  assert.equal(formatCacheHitPercent(100.3), '100%')
  assert.equal(formatCacheHitPercent(-1), '—')
  assert.equal(formatCacheHitPercent(Number.NaN), '—')
  assert.equal(formatCacheHitPercent(Number.POSITIVE_INFINITY), '—')
  const summary = itemCacheHitSummary(tokens({ input: 590_000, cacheRead: 17_900_000 }))
  assert.ok(summary)
  assert.equal(summary?.percentText, formatCacheHitPercent(summary?.percent ?? -1))
})
