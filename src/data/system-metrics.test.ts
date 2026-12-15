import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { assert, test } from 'orca/testing'
import {
  buildMemoryDiagnosticsResult,
  computeHostCpuPercent,
  computeHostMemory,
  computeProcessCpuPercent,
  createSystemMetricsCollector,
  memoryDiagnosticsFailureSide,
  memoryDiagnosticsSide,
  parseDiagnosticsMemory,
  type HostCpuCoreSample
} from './system-metrics'

function core(
  user: number,
  nice: number,
  sys: number,
  idle: number,
  irq = 0
): HostCpuCoreSample {
  return { times: { user, nice, sys, idle, irq } }
}

test('primeiro snapshot sem baseline: CPU null limpo, RAM do host e RSS do worker corretos', () => {
  const collector = createSystemMetricsCollector({
    now: () => 1_000,
    memoryUsage: () => ({ rss: 250 * 1024 * 1024 }),
    cpuUsage: () => ({ user: 1_000, system: 500 }),
    cpus: () => [core(100, 0, 100, 800), core(200, 0, 100, 700)],
    totalmem: () => 16 * 1024 ** 3,
    freemem: () => 10 * 1024 ** 3
  })
  const first = collector.sample()
  assert.equal(first.atMs, 1_000)
  assert.equal(first.worker.rssBytes, 250 * 1024 * 1024)
  assert.equal(first.worker.cpuPercent, null)
  assert.equal(first.host.cpuPercent, null)
  assert.equal(first.host.totalMemBytes, 16 * 1024 ** 3)
  assert.equal(first.host.freeMemBytes, 10 * 1024 ** 3)
  assert.equal(first.host.usedMemBytes, 6 * 1024 ** 3)
  assert.equal(first.host.memoryUsagePercent, 37.5)
  assert.equal(first.host.cpuCount, 2)
  assert.equal(Number.isFinite(first.host.memoryUsagePercent), true)
})

test('delta de process.cpuUsage() e os.cpus() entre dois snapshots calcula CPU do worker e do host', () => {
  let nowMs = 1_000
  let cpu = { user: 0, system: 0 }
  let cpus = [core(100, 0, 100, 800)]
  const collector = createSystemMetricsCollector({
    now: () => nowMs,
    memoryUsage: () => ({ rss: 64 * 1024 * 1024 }),
    cpuUsage: () => cpu,
    cpus: () => cpus,
    totalmem: () => 8 * 1024 ** 3,
    freemem: () => 4 * 1024 ** 3
  })
  const first = collector.sample()
  assert.equal(first.worker.cpuPercent, null)
  assert.equal(first.host.cpuPercent, null)

  nowMs = 3_000
  cpu = { user: 300_000, system: 200_000 }
  cpus = [core(300, 0, 200, 1_500)]
  const second = collector.sample()
  assert.equal(second.worker.cpuPercent, 25)
  assert.equal(second.host.cpuPercent, 30)
  assert.equal(second.atMs, 3_000)
})

test('cálculos puros protegem sem baseline, elapsed zero e totais inválidos sem NaN/Infinity', () => {
  assert.equal(computeProcessCpuPercent(null, null, { user: 10, system: 5 }, 100), null)
  assert.equal(
    computeProcessCpuPercent({ user: 0, system: 0 }, 100, { user: 100, system: 0 }, 100),
    null
  )
  assert.equal(computeHostCpuPercent(null, { idle: 10, total: 100 }), null)
  assert.equal(computeHostCpuPercent({ idle: 10, total: 100 }, { idle: 20, total: 20 }), null)
  assert.deepEqual(computeHostMemory(0, 100), {
    totalMemBytes: 0,
    freeMemBytes: 0,
    usedMemBytes: 0,
    memoryUsagePercent: 0
  })
  assert.equal(Number.isFinite(computeHostMemory(Number.NaN, 10).memoryUsagePercent), true)
  assert.equal(Number.isFinite(computeHostMemory(1024, Number.POSITIVE_INFINITY).memoryUsagePercent), true)
})

test('parseDiagnosticsMemory extrai campos locais e do Xeon com timestamp em BRT (GMT-3)', () => {
  const collectedAt = Date.UTC(2026, 11, 15, 14, 25, 10)
  const result = {
    app: { memory: 1_948_323_840, privateMemory: 2_264_276_992, cpu: 0.764 },
    totalMemory: 3_904_958_464,
    totalPrivateMemory: 4_725_051_392,
    totalCpu: 0.764,
    host: {
      totalMemory: 34_049_220_608,
      freeMemory: 16_165_498_880,
      availableMemory: 16_165_498_880,
      usedMemory: 17_883_721_728,
      memoryUsagePercent: 52.52,
      cpuCoreCount: 12,
      loadAverage1m: 0
    },
    worktrees: [{}, {}, {}],
    collectedAt
  }
  const parsed = parseDiagnosticsMemory({ ok: true, result })
  assert.equal(parsed.appMemoryBytes, 1_948_323_840)
  assert.equal(parsed.appPrivateMemoryBytes, 2_264_276_992)
  assert.equal(parsed.appCpu, 0.764)
  assert.equal(parsed.totalMemoryBytes, 3_904_958_464)
  assert.equal(parsed.totalPrivateMemoryBytes, 4_725_051_392)
  assert.equal(parsed.totalCpu, 0.764)
  assert.equal(parsed.host?.totalMemoryBytes, 34_049_220_608)
  assert.equal(parsed.host?.freeMemoryBytes, 16_165_498_880)
  assert.equal(parsed.host?.availableMemoryBytes, 16_165_498_880)
  assert.equal(parsed.host?.usedMemoryBytes, 17_883_721_728)
  assert.equal(parsed.host?.memoryUsagePercent, 52.52)
  assert.equal(parsed.host?.cpuCoreCount, 12)
  assert.equal(parsed.host?.loadAverage1m, 0)
  assert.equal(parsed.worktreesCount, 3)
  assert.equal(parsed.collectedAtMs, collectedAt)
  assert.equal(parsed.collectedAtBrt, '11:25:10 BRT')

  const direct = parseDiagnosticsMemory(result)
  assert.equal(direct.totalMemoryBytes, 3_904_958_464)
  assert.equal(direct.collectedAtBrt, '11:25:10 BRT')
  assert.equal(parseDiagnosticsMemory(null).totalMemoryBytes, null)
})

test('fallback quando o Xeon falha ou dá timeout mantém o local e devolve motivo curto', () => {
  const measuredAt = Date.UTC(2026, 11, 15, 14, 25, 10)
  const local = memoryDiagnosticsSide(
    parseDiagnosticsMemory({
      totalMemory: 3_904_958_464,
      totalPrivateMemory: 4_725_051_392,
      totalCpu: 0.764,
      host: { memoryUsagePercent: 52.5, loadAverage1m: 0 },
      collectedAt: measuredAt
    })
  )
  const timeoutSide = memoryDiagnosticsFailureSide(new Error('ETIMEDOUT: timed out'), 'Xeon')
  assert.equal(local.ok, true)
  assert.equal(local.totalMemoryBytes, 3_904_958_464)
  assert.equal(timeoutSide.ok, false)
  assert.equal(timeoutSide.error, 'Xeon indisponível (tempo esgotado)')
  assert.equal(timeoutSide.totalMemoryBytes, null)
  assert.equal(timeoutSide.host, null)
  assert.equal(memoryDiagnosticsFailureSide({ code: 'ETIMEDOUT' }, 'Xeon').ok, false)
  assert.match(memoryDiagnosticsFailureSide({ code: 'ETIMEDOUT' }, 'Xeon').error ?? '', /Xeon indisponível/)

  const result = buildMemoryDiagnosticsResult({
    local,
    xeon: timeoutSide,
    xeonEnvironment: 'homelab-backend-tailscale',
    measuredAtMs: measuredAt
  })
  assert.equal(result.local.ok, true)
  assert.equal(result.local.totalMemoryBytes, 3_904_958_464)
  assert.equal(result.xeon.ok, false)
  assert.match(result.xeon.error ?? '', /Xeon indisponível/)
  assert.equal(result.measuredAtBrt, '11:25:10 BRT')
  assert.equal(result.xeonEnvironment, 'homelab-backend-tailscale')
})

test('Windows: CPU do host vem de ticks de os.cpus(), sem os.loadavg()', () => {
  const source = readFileSync(resolve(import.meta.dirname, 'system-metrics.ts'), 'utf8')
  assert.equal(/loadavg\s*\(/i.test(source), false)
  assert.equal(source.includes('os.loadavg'), false)

  let nowMs = 100
  let cpus = [core(0, 0, 0, 1_000)]
  const collector = createSystemMetricsCollector({
    now: () => nowMs,
    memoryUsage: () => ({ rss: 1024 }),
    cpuUsage: () => ({ user: 0, system: 0 }),
    cpus: () => cpus,
    totalmem: () => 100,
    freemem: () => 50
  })
  assert.equal(collector.sample().host.cpuPercent, null)
  nowMs = 1_100
  cpus = [core(250, 0, 0, 1_750)]
  assert.equal(collector.sample().host.cpuPercent, 25)
})
