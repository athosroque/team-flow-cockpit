import { BATTERY_IDS, BATTERY_LABELS } from './ui-audit-checks.mjs'

function statusLabel(ok) {
  return ok ? 'PASS' : 'FAIL'
}

function batteryIssueLines(scenario) {
  const lines = []
  for (const batteryId of BATTERY_IDS) {
    const battery = scenario.batteries?.[batteryId]
    if (!battery || battery.ok) continue
    for (const issue of battery.issues ?? []) {
      const text = typeof issue === 'string' ? issue : issue.message ?? JSON.stringify(issue)
      lines.push(`- \`${scenario.id}\` · \`${batteryId}\`: ${text}`)
    }
  }
  return lines
}

export function buildMarkdownReport(report) {
  const scenarios = report.scenarios ?? []
  const lines = []
  lines.push('# UI Audit — Estágio 2/2 (item 153)')
  lines.push('')
  lines.push(`- Status geral: **${statusLabel(report.ok)}** (${report.totals?.ok ?? 0}/${report.totals?.scenarios ?? scenarios.length} cenários PASS)`)
  lines.push(`- Execução: ${report.durationMs ?? 0} ms`)
  lines.push(`- Data/hora (BRT): ${report.generatedAtBrt ?? ''}`)
  lines.push(`- Bundle do painel: ${report.bundle?.bytes ?? 0} B (esbuild ${report.bundle?.compileMs ?? 0} ms)`)
  lines.push(`- Chromium: ${report.browser?.version ?? '?'} (${report.browser?.source ?? '?'})`)
  lines.push(`- Limite de payload: ${report.snapshotByteLimit ?? 262144} B (256 KiB)`)
  lines.push(`- Warnings: ${report.warnings?.length ?? 0}`)
  lines.push('')
  lines.push('## Baterias')
  lines.push('')
  lines.push('| Bateria | Status | Aprovados |')
  lines.push('| --- | --- | --- |')
  for (const batteryId of BATTERY_IDS) {
    const summary = report.batteries?.[batteryId] ?? { ok: false, passed: 0, total: scenarios.length }
    lines.push(
      `| ${BATTERY_LABELS[batteryId] ?? batteryId} (\`${batteryId}\`) | **${statusLabel(summary.ok)}** | ${summary.passed}/${summary.total} |`
    )
  }
  lines.push('')
  lines.push('## Cenários')
  lines.push('')
  lines.push('| # | Cenário | Viewport | Tema/Idioma | Snapshot | anti-duplication | click-contract | css-geometry | i18n-payload | Tempo | Screenshot |')
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  scenarios.forEach((scenario, index) => {
    const batteries = BATTERY_IDS.map((batteryId) => statusLabel(scenario.batteries?.[batteryId]?.ok))
    lines.push(
      `| ${index + 1} | \`${scenario.id}\` | ${scenario.width}×${scenario.height} | ${scenario.theme}/${scenario.lang} | ${scenario.snapshotBytes} B | ${batteries.join(' | ')} | ${scenario.durationMs} ms (ready ${scenario.readyMs} ms) | \`${scenario.screenshot}\` |`
    )
  })
  lines.push('')
  lines.push('## Tempos por cenário')
  lines.push('')
  for (const scenario of scenarios) {
    lines.push(`- \`${scenario.id}\`: ${scenario.durationMs} ms (render+setup ${scenario.readyMs} ms, screenshot ${scenario.screenshotBytes} B, ${scenario.screenshotWidth}×${scenario.screenshotHeight})`)
  }
  lines.push('')
  lines.push('## Warnings (não bloqueantes)')
  lines.push('')
  const warnings = report.warnings ?? []
  if (warnings.length === 0) {
    lines.push('- Nenhum warning registrado.')
  } else {
    for (const warning of warnings) {
      lines.push(
        `- \`${warning.scenarioId ?? '?'}\` · \`${warning.code ?? '?'}\`${warning.term ? ` (${warning.term} ×${warning.count})` : ''}${warning.probeId ? ` [${warning.probeId}]` : ''}: ${warning.message ?? ''}`
      )
    }
  }
  const issueLines = scenarios.flatMap(batteryIssueLines)
  if (issueLines.length > 0) {
    lines.push('')
    lines.push('## Falhas obrigatórias')
    lines.push('')
    lines.push(...issueLines)
  }
  lines.push('')
  lines.push('## Artefatos')
  lines.push('')
  if (report.mosaic) {
    lines.push(`- \`${report.artifacts?.mosaic ?? 'ui-audit-mosaic.png'}\` (${report.mosaic.width}×${report.mosaic.height}, ${report.mosaic.bytes} B)`)
  } else {
    lines.push('- Mosaico não gerado (execução focada com `--scenario`)')
  }
  lines.push(`- \`${report.artifacts?.reportJson ?? 'ui-audit-report.json'}\``)
  lines.push(`- \`${report.artifacts?.reportMd ?? 'ui-audit-report.md'}\``)
  for (const scenario of scenarios) {
    lines.push(`- \`${scenario.screenshot}\` (${scenario.screenshotBytes} B)`)
  }
  lines.push('')
  return `${lines.join('\n')}\n`
}
