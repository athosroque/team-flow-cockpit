import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import type { LocalUsageDbPaths } from './local-runtime'
import {
  buildSkillsComparison,
  classifyOpencodeReadPart,
  cleanItemInsightTaskTitle,
  computeItemTimeBreakdown,
  consolidateLongReads,
  countDetectedStages,
  extractPrescribedSkillsFromText,
  extractStageLabel,
  mergeTimeIntervals,
  normalizeLongReadPathKey,
  parseManifestoFromEvents,
  subtractTimeIntervals
} from './item-insights-parser'
import { readItemInsights } from './item-insights-reader'
import { roundPct } from './item-insights-reader-test-helpers'

test('item-insights-parser: manifesto em bullets com atualização e em lista numerada', () => {
  const bullets = `## Manifesto de Divisão — Perfil M (2 estágios sequenciais na mesma worktree, sem Scout)

- **Mapa Vivo consultado:** \`docs/CODEBASE_MAP.md\` (Scout dispensado).
- **Estratégia:** 1 PR consolidado com 2 estágios sequenciais.

### Estágio 1 — Dados, desfecho e helpers (\`🔄\` em andamento)
- **Modelo:** \`opencode\` / \`opencode-go/deepseek-v4.1-flash\` (\`#max\` padrão)
- **Skills:** \`clean-code\`, \`testing-patterns\`
- **Status:** Em andamento

### Estágio 2 — UI e testes
- **Modelo:** \`opencode\` / \`opencode-go/deepseek-v4.1-flash\` (\`#high\`)
- **Skills obrigatórias:**
  - \`C:\\Users\\athos\\.agents\\skills\\clean-code\\SKILL.md\`
  - \`C:\\Users\\athos\\.agents\\skills\\testing-patterns\\SKILL.md\``
  const parsed = parseManifestoFromEvents([
    { id: 1, kind: 'commented', data: { text: bullets }, createdAtMs: 1000 },
    {
      id: 2,
      kind: 'commented',
      data: {
        text: 'Atualização do Manifesto (Item #142):\n- Estágio 1 — Dados: ✅ concluído.\n- Estágio 2 — UI: 🔄 em andamento.'
      },
      createdAtMs: 2000
    }
  ])
  assert.equal(parsed.found, true)
  assert.equal(parsed.profile, 'M')
  assert.equal(parsed.scout, 'skipped')
  assert.equal(parsed.strategy, '1 PR consolidado com 2 estágios sequenciais.')
  assert.deepEqual(parsed.sourceEventIds, [1, 2])
  assert.equal(parsed.stages.length, 2)
  assert.equal(parsed.stages[0].title, 'Estágio 1 — Dados, desfecho e helpers')
  assert.equal(parsed.stages[0].model, 'opencode-go/deepseek-v4.1-flash')
  assert.equal(parsed.stages[0].effort, 'max')
  assert.deepEqual(parsed.stages[0].skillsPrescribed, ['clean-code', 'testing-patterns'])
  assert.equal(parsed.stages[0].status, 'concluído')
  assert.equal(parsed.stages[1].effort, 'high')
  assert.deepEqual(parsed.stages[1].skillsPrescribed, ['clean-code', 'testing-patterns'])
  assert.equal(parsed.stages[1].status, 'em andamento')

  const numbered = parseManifestoFromEvents([
    {
      id: 10,
      kind: 'commented',
      data: {
        text: `24/12/2026 13:12 BRT — Manifesto de Divisão e Frentes Paralelas disparadas:

1. **Mapa Vivo \`homelab/docs/CODEBASE_MAP.md\` (Perfil P — Docs, 1 worker OpenCode \`#high\`):**
   - Worktree descartável: \`docs-codebase-map-homelab\`
   - Skill indicada: \`clean-code/SKILL.md\` (opcional, <= 20 KB)
2. **Propagação anti-item-espelho (\`--type question --chat new\`):**
   - \`Frontend-3D\` ... \`msg_653e4555157f\`
   - Skill indicada: \`testing-patterns/SKILL.md\``
      },
      createdAtMs: 10
    }
  ])
  assert.equal(numbered.found, true)
  assert.equal(numbered.profile, 'P')
  assert.equal(numbered.scout, 'unknown')
  assert.equal(numbered.stages.length, 2)
  assert.equal(numbered.stages[0].index, 1)
  assert.equal(numbered.stages[0].title.includes('Mapa Vivo'), true)
  assert.equal(numbered.stages[0].effort, 'high')
  assert.deepEqual(numbered.stages[0].skillsPrescribed, ['clean-code'])
  assert.equal(numbered.stages[1].index, 2)
  assert.deepEqual(numbered.stages[1].skillsPrescribed, ['testing-patterns'])
})

test('item-insights-parser: ignora falsos positivos de Manifesto (made e comentário solto)', () => {
  const parsed = parseManifestoFromEvents([
    { id: 1, kind: 'made', data: { doneMeans: 'Manifesto de Divisão do item' }, createdAtMs: 1 },
    {
      id: 2,
      kind: 'commented',
      data: {
        text: 'Anotação em memória: lembrar que o Manifesto de Divisão do item foi revisado antes do merge.'
      },
      createdAtMs: 2
    },
    {
      id: 3,
      kind: 'commented',
      data: { text: 'Manifesto de Divisão não será usado neste item.' },
      createdAtMs: 3
    },
    {
      id: 4,
      kind: 'commented',
      data: { text: 'Discussão sobre Perfil P sem estrutura de manifesto.' },
      createdAtMs: 4
    }
  ])
  assert.equal(parsed.found, false)
  assert.deepEqual(parsed.sourceEventIds, [])
  assert.deepEqual(parsed.stages, [])
  assert.equal(parsed.scout, 'unknown')
  assert.equal(parsed.profile, undefined)
})

test('item-insights-parser: citações negativas de skills não entram como prescritas', () => {
  const spec = `- **Skills obrigatórias a ler antes de editar:** apenas as liberadas.
  - \`C:\\Users\\athos\\.agents\\skills\\clean-code\\SKILL.md\`
  - \`C:\\Users\\athos\\.agents\\skills\\testing-patterns\\SKILL.md\`
- **NÃO leia \`frontend-design/SKILL.md\`.**
- **NÃO usar a skill \`web-design-guidelines\` nesta etapa.**
- Skill **NÃO** usar \`i18n-localization\`.
- **NÃO ler:**
  - \`C:\\Users\\athos\\.agents\\skills\\seo-fundamentals\\SKILL.md\`
- Skills indicadas: clean-code, verify-changes`
  const entries = extractPrescribedSkillsFromText(spec, 'task-spec')
  const names = entries.map((entry) => entry.name).sort()
  assert.deepEqual(names, ['clean-code', 'testing-patterns', 'verify-changes'])
  const cleanCode = entries.find((entry) => entry.name === 'clean-code')
  assert.ok(cleanCode?.path?.endsWith('clean-code\\SKILL.md'))
  const negatives = extractPrescribedSkillsFromText(
    'NÃO leia frontend-design/SKILL.md. NÃO usar a skill `web-design-guidelines`. Nunca prescrever `i18n-localization`.',
    'task-spec'
  )
  assert.deepEqual(negatives, [])
})

test('item-insights-parser: classifyOpencodeReadPart distingue cap 50 KB, parcial e leitura longa', () => {
  const full = classifyOpencodeReadPart(
    {
      type: 'tool',
      tool: 'read',
      state: {
        input: { filePath: 'C:\\Users\\athos\\.agents\\skills\\clean-code\\SKILL.md' },
        output: 'x'.repeat(15_000),
        metadata: { truncated: false }
      }
    },
    'ses_1',
    'ctx_1',
    1000
  )
  assert.equal(full?.readSkill?.name, 'clean-code')
  assert.equal(full?.readSkill?.sourceTool, 'read')
  assert.equal(full?.readSkill?.outputBytes, 15_000)
  assert.equal(full?.readSkill?.truncated50k, false)
  assert.equal(full?.readSkill?.partial, false)
  assert.equal(full?.longRead, undefined)

  const partial = classifyOpencodeReadPart(
    JSON.stringify({
      type: 'tool',
      tool: 'read',
      state: {
        input: { filepath: 'C:\\x\\clean-code\\SKILL.md', offset: 10, limit: 20 },
        output: 'partial content',
        metadata: { truncated: true }
      }
    }),
    'ses_1',
    undefined,
    2000
  )
  assert.equal(partial?.readSkill?.partial, true)
  assert.equal(partial?.readSkill?.truncated50k, false)
  assert.equal(partial?.longRead, undefined)

  const cappedOutput = `${'y'.repeat(52_000)}\n(Output capped at 50 KB. Showing lines 1-605. Use offset=606 to continue.)`
  const capped = classifyOpencodeReadPart(
    {
      type: 'tool',
      tool: 'read',
      state: {
        input: { filePath: '/home/a/.agents/skills/frontend-design/SKILL.md' },
        output: cappedOutput,
        metadata: { truncated: true }
      }
    },
    'ses_1',
    'ctx_1',
    3000
  )
  assert.equal(capped?.readSkill?.truncated50k, true)
  assert.equal(capped?.readSkill?.partial, false)
  assert.equal(capped?.longRead?.truncated50k, true)
  assert.equal((capped?.longRead?.outputBytes ?? 0) >= 32 * 1024, true)

  const longDoc = classifyOpencodeReadPart(
    {
      type: 'tool',
      tool: 'read',
      state: {
        input: { path: 'C:\\repo\\docs\\CODEBASE_MAP.md' },
        output: 'z'.repeat(33 * 1024),
        metadata: { truncated: false }
      }
    },
    'ses_2',
    'ctx_2',
    4000
  )
  assert.equal(longDoc?.readSkill, undefined)
  assert.equal(longDoc?.longRead?.path, 'C:\\repo\\docs\\CODEBASE_MAP.md')
  assert.equal(longDoc?.longRead?.truncated50k, false)
  assert.equal((longDoc?.longRead?.outputBytes ?? 0) >= 32 * 1024, true)

  const skillTool = classifyOpencodeReadPart(
    {
      type: 'tool',
      tool: 'skill',
      state: { input: { name: 'orca-cli' }, output: '<skill_content name="orca-cli">' }
    },
    'ses_1',
    'ctx_1',
    5000
  )
  assert.equal(skillTool?.readSkill?.name, 'orca-cli')
  assert.equal(skillTool?.readSkill?.sourceTool, 'skill')
  assert.equal(skillTool?.readSkill?.path, 'skill:orca-cli')
  assert.equal(skillTool?.readSkill?.truncated50k, false)
  assert.equal(skillTool?.longRead, undefined)

  const ignored = classifyOpencodeReadPart(
    { type: 'tool', tool: 'bash', state: { input: { command: 'ls' }, output: 'x' } },
    'ses_1',
    'ctx_1',
    6000
  )
  assert.equal(ignored, null)
  assert.equal(classifyOpencodeReadPart('not-json', 'ses_1'), null)
})

test('item-insights-parser: buildSkillsComparison cruza prescritas e lidas por nome normalizado', () => {
  const comparison = buildSkillsComparison(
    [
      { name: 'Clean-Code', source: 'task-spec' },
      { name: 'clean-code', source: 'manifesto' },
      { name: 'verify-changes', source: 'task-spec' }
    ],
    [
      {
        sessionId: 's1',
        name: 'clean-code',
        path: '/a/clean-code/SKILL.md',
        outputBytes: 1000,
        truncated50k: true,
        partial: false,
        sourceTool: 'read'
      },
      {
        sessionId: 's2',
        name: 'clean-code',
        path: 'skill:clean-code',
        outputBytes: 200,
        truncated50k: false,
        partial: true,
        sourceTool: 'skill'
      },
      {
        sessionId: 's2',
        name: 'verify-changes',
        path: 'skill:verify-changes',
        outputBytes: 500,
        truncated50k: false,
        partial: false,
        sourceTool: 'skill'
      },
      {
        sessionId: 's1',
        name: 'orca-cli',
        path: 'skill:orca-cli',
        outputBytes: 300,
        truncated50k: false,
        partial: false,
        sourceTool: 'skill'
      }
    ]
  )
  const cleanCode = comparison.find((entry) => entry.name === 'Clean-Code')
  assert.ok(cleanCode)
  assert.equal(cleanCode?.status, 'read')
  assert.deepEqual(cleanCode?.prescribedBy, ['task-spec', 'manifesto'])
  assert.equal(cleanCode?.readCount, 2)
  assert.equal(cleanCode?.truncated50k, true)
  assert.equal(cleanCode?.partial, true)
  assert.equal(cleanCode?.maxOutputBytes, 1000)
  assert.deepEqual(cleanCode?.sourceTools, ['read', 'skill'])
  const verify = comparison.find((entry) => entry.name === 'verify-changes')
  assert.equal(verify?.status, 'read')
  assert.equal(verify?.readCount, 1)
  const extra = comparison.find((entry) => entry.name === 'orca-cli')
  assert.equal(extra?.status, 'extra')
  assert.deepEqual(extra?.prescribedBy, [])
  assert.deepEqual(extra?.sourceTools, ['skill'])
})

test('item-insights-parser: mergeTimeIntervals e computeItemTimeBreakdown com união e degradação', () => {
  const intervals = [
    { startMs: 0, endMs: 10 },
    { startMs: 5, endMs: 15 },
    { startMs: 20, endMs: 25 },
    { startMs: 25, endMs: 30 },
    { startMs: 5, endMs: 3 },
    { startMs: Number.NaN, endMs: 10 }
  ]
  const snapshot = JSON.parse(JSON.stringify(intervals))
  const merged = mergeTimeIntervals(intervals)
  assert.deepEqual(merged, [
    { startMs: 0, endMs: 15 },
    { startMs: 20, endMs: 30 }
  ])
  assert.deepEqual(JSON.parse(JSON.stringify(intervals)), snapshot)
  assert.deepEqual(mergeTimeIntervals([]), [])
  assert.deepEqual(mergeTimeIntervals(null), [])

  const breakdown = computeItemTimeBreakdown({
    windowStartMs: 0,
    windowEndMs: 100,
    workerIntervals: [
      { startMs: 0, endMs: 40 },
      { startMs: 30, endMs: 50 }
    ],
    validatorIntervals: [{ startMs: 40, endMs: 60 }],
    ciIntervals: [{ startMs: 70, endMs: 80 }]
  })
  const buckets = (key: string) => breakdown.buckets.find((entry) => entry.key === key)
  assert.equal(breakdown.totalMs, 100)
  assert.equal(breakdown.overlapsResolvedByUnion, true)
  assert.equal(buckets('workers')?.ms, 50)
  assert.equal(buckets('workers')?.pct, 50)
  assert.equal(buckets('workers')?.intervalCount, 2)
  assert.equal(buckets('validator')?.ms, 10)
  assert.equal(buckets('validator')?.unavailable, undefined)
  assert.equal(buckets('ci')?.ms, 10)
  assert.equal(buckets('coordination')?.ms, 30)
  assert.equal(buckets('coordination')?.pct, 30)

  const missingSources = computeItemTimeBreakdown({
    windowStartMs: 0,
    windowEndMs: 100,
    workerIntervals: [],
    validatorIntervals: [],
    ciIntervals: []
  })
  for (const key of ['workers', 'validator', 'ci']) {
    const bucket = missingSources.buckets.find((entry) => entry.key === key)
    assert.equal(bucket?.unavailable, true)
    assert.equal(bucket?.intervalCount, 0)
    assert.equal('ms' in (bucket ?? {}), false)
    assert.equal('pct' in (bucket ?? {}), false)
  }
  assert.equal(missingSources.overlapsResolvedByUnion, false)

  const invalidWindow = computeItemTimeBreakdown({
    windowStartMs: 100,
    windowEndMs: 50,
    workerIntervals: [{ startMs: 60, endMs: 70 }],
    validatorIntervals: [{ startMs: 60, endMs: 70 }],
    ciIntervals: [{ startMs: 60, endMs: 70 }]
  })
  assert.equal(invalidWindow.totalMs, undefined)
  for (const bucket of invalidWindow.buckets) {
    assert.equal(bucket.unavailable, true)
    assert.equal(bucket.intervalCount, 0)
    assert.equal('ms' in bucket, false)
    assert.equal('pct' in bucket, false)
  }
  assert.equal(invalidWindow.overlapsResolvedByUnion, false)
})

test('item-insights-parser: extractStageLabel extrai rótulos reais sem inventar', () => {
  assert.equal(extractStageLabel('Estagio 1/3: Markup e estado', ''), 'Estágio 1/3')
  assert.equal(extractStageLabel('Estágio 2 — UI', undefined), 'Estágio 2')
  assert.equal(extractStageLabel('Scout do Item #143: insights do Drawer', ''), 'Scout')
  assert.equal(extractStageLabel('Micro-fix pós-Validador', ''), 'Micro-fix')
  assert.equal(extractStageLabel('Frente Paralela A: docs', ''), 'Paralelo A')
  assert.equal(extractStageLabel('Tarefa comum', '## Estágio 2 — UI\nconteúdo'), 'Estágio 2')
  assert.equal(extractStageLabel('Tarefa comum', 'Prompt sem cabeçalho de estágio'), undefined)
  assert.equal(extractStageLabel('Documentação paralela', ''), undefined)
  assert.equal(extractStageLabel(null, null), undefined)
})

test('item-insights-parser: deduplica leituras longas por caminho normalizado e consolida contagem/origens', () => {
  const reads = [
    {
      sessionId: 's1',
      dispatchId: 'ctx_a1',
      path: 'C:\\Repo\\Docs\\CODEBASE_MAP.md',
      outputBytes: 34_000,
      truncated50k: false,
      readAtMs: 1
    },
    {
      sessionId: 's2',
      dispatchId: 'ctx_b2',
      path: 'c:/repo/docs/codebase_map.md',
      outputBytes: 52_000,
      truncated50k: true,
      readAtMs: 2
    },
    {
      sessionId: 's1',
      dispatchId: 'ctx_a1',
      path: 'C:\\Repo\\Docs\\CODEBASE_MAP.md',
      outputBytes: 40_000,
      truncated50k: false,
      readAtMs: 3
    },
    {
      sessionId: 's3',
      dispatchId: 'ctx_c3',
      path: 'C:\\Repo\\Docs\\other.md',
      outputBytes: 33_000,
      truncated50k: false
    },
    {
      sessionId: 's4',
      dispatchId: 'ctx_d4',
      path: '/srv/repo/Docs/OTHER.md',
      outputBytes: 34_000,
      truncated50k: false
    }
  ]
  const sourcesByDispatch: Record<string, string> = {
    ctx_a1: 'W#1',
    ctx_b2: 'W#2',
    ctx_c3: 'W#2',
    ctx_d4: 'W#1'
  }
  const consolidated = consolidateLongReads(reads, {
    sourceOf: (entry) => sourcesByDispatch[entry.dispatchId ?? '']
  })
  assert.equal(consolidated.length, 3)
  const mapEntry = consolidated.find((entry) => entry.path.includes('CODEBASE_MAP.md'))
  assert.ok(mapEntry)
  assert.equal(mapEntry?.path, 'C:\\Repo\\Docs\\CODEBASE_MAP.md')
  assert.equal(mapEntry?.count, 3)
  assert.equal(mapEntry?.outputBytes, 52_000)
  assert.equal(mapEntry?.truncated50k, true)
  assert.deepEqual(mapEntry?.sources, ['W#1', 'W#2'])
  const windowsOther = consolidated.find((entry) => entry.path.includes('other.md'))
  assert.equal(windowsOther?.count, 1)
  assert.deepEqual(windowsOther?.sources, ['W#2'])
  const posixOther = consolidated.find((entry) => entry.path === '/srv/repo/Docs/OTHER.md')
  assert.equal(posixOther?.count, 1)
  assert.deepEqual(posixOther?.sources, ['W#1'])
  assert.equal(
    normalizeLongReadPathKey('C:\\Repo\\Docs\\CODEBASE_MAP.md'),
    normalizeLongReadPathKey('c:/repo/docs/codebase_map.md')
  )
  assert.notEqual(
    normalizeLongReadPathKey('/srv/repo/Docs/OTHER.md'),
    normalizeLongReadPathKey('/srv/repo/docs/other.md')
  )

  const sameWorker = consolidateLongReads(
    [
      {
        sessionId: 's1',
        dispatchId: 'ctx_a1',
        path: 'C:\\Repo\\Docs\\same.md',
        outputBytes: 33_000,
        truncated50k: false,
        readAtMs: 1
      },
      {
        sessionId: 's1',
        dispatchId: 'ctx_a1',
        path: 'c:/repo/docs/same.md',
        outputBytes: 35_000,
        truncated50k: false,
        readAtMs: 2
      }
    ],
    { sourceOf: () => 'W#1' }
  )
  assert.equal(sameWorker.length, 1)
  assert.equal(sameWorker[0].count, 2)
  assert.equal(sameWorker[0].outputBytes, 35_000)
  assert.deepEqual(sameWorker[0].sources, ['W#1'])
})

test('item-insights-parser: estágios detectados sem manifesto e título limpo do worker', () => {
  assert.equal(countDetectedStages([]), 0)
  assert.equal(countDetectedStages([null, undefined, '']), 0)
  assert.equal(countDetectedStages(['Estágio 1/3', 'Estágio 2/3']), 3)
  assert.equal(countDetectedStages(['Estágio 1/2: Dados', 'Estágio 2/2: UI']), 2)
  assert.equal(countDetectedStages(['Estágio 1', 'Estágio 2', 'Estágio 3']), 3)
  assert.equal(countDetectedStages(['Paralelo A']), 1)
  assert.equal(
    cleanItemInsightTaskTitle('Estagio 1/3: Markup, estado e interação', 'Estágio 1/3'),
    'Markup, estado e interação'
  )
  assert.equal(cleanItemInsightTaskTitle('**Estágio 2 — Estilos**', 'Estágio 2'), 'Estilos')
  assert.equal(cleanItemInsightTaskTitle('Paralelo A: documentação', 'Paralelo A'), 'documentação')
  assert.equal(
    cleanItemInsightTaskTitle('Micro-fix pós-Validador', 'Micro-fix'),
    'Micro-fix pós-Validador'
  )
  assert.equal(cleanItemInsightTaskTitle(undefined, undefined), undefined)
})

test('item-insights-parser: tempo separa concluídos, em curso e coordenação sem vazar worker ativo', () => {
  const breakdown = computeItemTimeBreakdown({
    windowStartMs: 0,
    windowEndMs: 100,
    workerIntervals: [{ startMs: 0, endMs: 40 }],
    workerInProgressIntervals: [{ startMs: 30, endMs: 70 }],
    validatorIntervals: [],
    ciIntervals: []
  })
  assert.equal(breakdown.totalMs, 100)
  assert.equal(breakdown.workersCompletedMs, 40)
  assert.equal(breakdown.inProgressMs, 30)
  assert.equal(breakdown.coordinationMs, 30)
  assert.deepEqual(breakdown.pendingPhases, ['validator', 'ci'])
  const inProgressBucket = breakdown.buckets.find((entry) => entry.key === 'inProgress')
  assert.equal(inProgressBucket?.ms, 30)
  assert.equal(inProgressBucket?.pct, 30)
  assert.equal(
    breakdown.buckets.every(
      (entry) =>
        entry.ms === undefined || (Number.isFinite(entry.ms) && entry.ms >= 0)
    ),
    true
  )
  assert.equal(
    breakdown.buckets.every(
      (entry) =>
        entry.pct === undefined || (Number.isFinite(entry.pct) && entry.pct >= 0)
    ),
    true
  )

  const overlapped = computeItemTimeBreakdown({
    windowStartMs: 0,
    windowEndMs: 100,
    workerIntervals: [{ startMs: 0, endMs: 50 }],
    workerInProgressIntervals: [{ startMs: 10, endMs: 40 }]
  })
  assert.equal(overlapped.workersCompletedMs, 50)
  assert.equal(overlapped.inProgressMs, 0)
  assert.equal(overlapped.coordinationMs, 50)

  const empty = computeItemTimeBreakdown({ windowStartMs: 0, windowEndMs: 1000 })
  assert.equal(empty.workersCompletedMs, 0)
  assert.equal(empty.inProgressMs, 0)
  assert.equal(empty.coordinationMs, 1000)
  assert.deepEqual(empty.pendingPhases, ['workers', 'validator', 'ci'])

  const invalid = computeItemTimeBreakdown({
    windowStartMs: 10,
    windowEndMs: 5,
    workerIntervals: [{ startMs: 0, endMs: 20 }]
  })
  assert.equal(invalid.workersCompletedMs, undefined)
  assert.equal(invalid.inProgressMs, undefined)
  assert.equal(invalid.coordinationMs, undefined)
  assert.deepEqual(invalid.pendingPhases, ['workers', 'validator', 'ci'])

  assert.deepEqual(
    subtractTimeIntervals(
      [{ startMs: 0, endMs: 100 }],
      [
        { startMs: 20, endMs: 30 },
        { startMs: 90, endMs: 120 }
      ]
    ),
    [
      { startMs: 0, endMs: 20 },
      { startMs: 30, endMs: 90 }
    ]
  )
})

test('item-insights-parser: skills ignora comandos CLI em backticks e aceita skills reais por caminho', () => {
  const spec = `Usar a tool nativa \`grep\` (já que \`rg\` não existe no Windows) com as skills reais:
- \`clean-code/SKILL.md\`
- \`web-design-guidelines/SKILL.md\`
- \`verify-changes/SKILL.md\`
- usar a tool nativa \`grep\` (já que \`rg\` não existe no Windows)`
  const names = extractPrescribedSkillsFromText(spec, 'task-spec')
    .map((entry) => entry.name)
    .sort()
  assert.deepEqual(names, ['clean-code', 'verify-changes', 'web-design-guidelines'])
  const cliSpec = `Skills: \`git\`, \`gh\`, \`orca\`, \`node\`, \`npm\`, \`npx\`, \`pnpm\`, \`yarn\`, \`vitest\`, \`pwsh\`, \`powershell\`, \`cmd\`, \`sed\`, \`awk\`, \`bash\`, \`sh\`, \`curl\`, \`python\`, \`python3\`, \`pip\`, \`pytest\`, \`tsc\`, \`eslint\`, \`oxlint\`, \`oxfmt\`, \`ls\`, \`cat\`, \`head\`, \`tail\`, \`find\`, \`jq\`, \`ssh\`, \`scp\`, \`docker\`, \`playwright\`, \`code\`, \`rg.exe\`, \`git.exe\`
Use a tool nativa \`grep\` (já que \`rg\` não existe no Windows).`
  assert.deepEqual(extractPrescribedSkillsFromText(cliSpec, 'task-spec'), [])
  const singles = extractPrescribedSkillsFromText(
    'Skills:\n- `skills/debug/SKILL.md`\n- `skills/plan/SKILL.md`',
    'manifesto'
  ).map((entry) => entry.name)
  assert.deepEqual(singles.sort(), ['debug', 'plan'])
})

test('Item 185: skills prescritas só entram em contexto explícito e CI nunca é skill', () => {
  const namesOf = (text: string): string[] =>
    extractPrescribedSkillsFromText(text, 'task-spec')
      .map((entry) => entry.name)
      .sort()
  const handoff = `Handoff Item #185 — revisão
- CI verde no GitHub Actions
- debug do problema
- plan de testes
- status do PR
- test unitário
- verify no final
- skills/clean-code/SKILL.md
Skills: tdd-workflow, web-design-guidelines, verify-changes`
  assert.deepEqual(namesOf(handoff), [
    'clean-code',
    'tdd-workflow',
    'verify-changes',
    'web-design-guidelines'
  ])
  assert.deepEqual(namesOf('Skills: debug, plan'), ['debug', 'plan'])
  assert.deepEqual(namesOf('skills/systematic-debugging/SKILL.md'), ['systematic-debugging'])
  assert.deepEqual(namesOf('Skills: CI, debug, plan'), ['debug', 'plan'])
  assert.deepEqual(namesOf('Riscos e skills: CI, debug, plan, status, test, verify.'), [])
  assert.deepEqual(namesOf('debug do problema; plan de testes; CI verde no GitHub Actions'), [])
  assert.deepEqual(namesOf('Use a skill `debug` para investigar; carregar skill plan.'), [
    'debug',
    'plan'
  ])
  assert.deepEqual(namesOf('Prescribed skills: tdd-workflow, verify-changes'), [
    'tdd-workflow',
    'verify-changes'
  ])
})

test('Item 185: exemplos de edge case com caminhos SKILL.md em prosa não viram skills prescritas', () => {
  const spec = `# Item 999 — Onda 1
- **Leitura inicial obrigatória (1ª chamada):** leia \`docs/CODEBASE_MAP.md\` e as skills:
  - \`C:\\Users\\dev\\.agents\\skills\\clean-code\\SKILL.md\`
  - \`C:\\Users\\dev\\.agents\\skills\\tdd-workflow\\SKILL.md\`
1. **Eliminar falsos positivos de skills:**
   - **Edge cases obrigatórios nos testes:**
     - Spec mencionando \`clean-code/SKILL.md\`, \`web-design-guidelines/SKILL.md\` e \`verify-changes/SKILL.md\` → retorna exatamente 3 skills.
     - Skill real de 1 palavra referenciada por caminho explícito \`skills/debug/SKILL.md\` ou \`skills/plan/SKILL.md\` → capturada corretamente.`
  const names = extractPrescribedSkillsFromText(spec, 'task-spec')
    .map((entry) => entry.name)
    .sort()
  assert.deepEqual(names, ['clean-code', 'tdd-workflow'])
  assert.deepEqual(
    extractPrescribedSkillsFromText(
      'Skills:\n- `skills/debug/SKILL.md`\n- `skills/plan/SKILL.md`',
      'task-spec'
    ).map((entry) => entry.name),
    ['debug', 'plan']
  )
  assert.deepEqual(
    extractPrescribedSkillsFromText('- Skill indicada: `clean-code/SKILL.md` (opcional)', 'task-spec').map(
      (entry) => entry.name
    ),
    ['clean-code']
  )
})

test('item-insights-parser: distribuição de tempo usa união de intervalos e nunca excede o tempo efetivo', () => {
  const MIN = 60_000
  const parallel = computeItemTimeBreakdown({
    windowStartMs: 0,
    windowEndMs: 50 * MIN,
    workerIntervals: [
      { startMs: 0, endMs: 30 * MIN },
      { startMs: 10 * MIN, endMs: 40 * MIN }
    ]
  })
  assert.equal(parallel.workersCompletedMs, 40 * MIN)
  assert.equal(parallel.coordinationMs, 10 * MIN)
  const parallelWorkers = parallel.buckets.find((entry) => entry.key === 'workers')
  const parallelCoord = parallel.buckets.find((entry) => entry.key === 'coordination')
  assert.equal(parallelWorkers?.ms, 40 * MIN)
  assert.equal(parallelWorkers?.pct, 80)
  assert.equal(parallelCoord?.ms, 10 * MIN)
  assert.equal(parallelCoord?.pct, 20)
  assert.equal(
    parallel.buckets.reduce((total, entry) => total + (entry.ms ?? 0), 0),
    50 * MIN
  )

  const withValidator = computeItemTimeBreakdown({
    windowStartMs: 0,
    windowEndMs: 56 * MIN,
    workerIntervals: [{ startMs: 2 * MIN, endMs: 44 * MIN }],
    validatorIntervals: [{ startMs: 45 * MIN, endMs: 48 * MIN }]
  })
  assert.equal(withValidator.workersCompletedMs, 42 * MIN)
  assert.equal(withValidator.coordinationMs, 11 * MIN)
  const validatorBucket = withValidator.buckets.find((entry) => entry.key === 'validator')
  assert.equal(validatorBucket?.ms, 3 * MIN)
  assert.equal(validatorBucket?.pct, roundPct(3 * MIN, 56 * MIN))
  const coordBucket = withValidator.buckets.find((entry) => entry.key === 'coordination')
  assert.equal(coordBucket?.ms, 11 * MIN)
  assert.equal(coordBucket?.pct, roundPct(11 * MIN, 56 * MIN))
  assert.equal(
    withValidator.buckets.reduce((total, entry) => total + (entry.ms ?? 0), 0),
    56 * MIN
  )
  assert.ok(
    withValidator.buckets.reduce((total, entry) => total + (entry.pct ?? 0), 0) <= 100.001
  )

  const skewed = computeItemTimeBreakdown({
    windowStartMs: 1_000,
    windowEndMs: 1_000 + 50 * MIN,
    workerIntervals: [{ startMs: 0, endMs: 1_000 + 60 * MIN }],
    validatorIntervals: [{ startMs: 1_000 + 45 * MIN, endMs: 1_000 + 90 * MIN }],
    ciIntervals: [{ startMs: 1_000 + 50 * MIN, endMs: 1_000 + 70 * MIN }]
  })
  const skewedWorkers = skewed.buckets.find((entry) => entry.key === 'workers')
  assert.equal(skewedWorkers?.ms, 50 * MIN)
  assert.equal(skewed.coordinationMs, 0)
  assert.equal(
    skewed.buckets.reduce((total, entry) => total + (entry.ms ?? 0), 0),
    50 * MIN
  )
  for (const bucket of skewed.buckets) {
    if (bucket.ms !== undefined) {
      assert.ok(bucket.ms >= 0 && bucket.ms <= 50 * MIN)
    }
  }
})

test('Item 185: Validador curto (45s) entra na distribuição de tempo com união preservada e soma 100%', () => {
  const breakdown = computeItemTimeBreakdown({
    windowStartMs: 0,
    windowEndMs: 600_000,
    workerIntervals: [{ startMs: 0, endMs: 300_000 }],
    validatorIntervals: [{ startMs: 300_000, endMs: 345_000 }],
    initialStatus: 'working'
  })
  const bucket = (key: string) => breakdown.buckets.find((entry) => entry.key === key)
  const validator = bucket('validator')
  assert.equal(validator?.ms, 45_000)
  assert.equal(validator?.pct, 7.5)
  assert.equal(validator?.intervalCount, 1)
  assert.equal(validator?.unavailable, undefined)
  assert.equal(breakdown.pendingPhases?.includes('validator'), false)
  assert.equal(bucket('coordination')?.ms, 255_000)
  assert.equal(
    breakdown.buckets.reduce((sum, entry) => sum + (entry.ms ?? 0), 0),
    600_000
  )
  const pctSum = breakdown.buckets.reduce((sum, entry) => sum + (entry.pct ?? 0), 0)
  assert.ok(pctSum >= 99.999 && pctSum <= 100.001, `soma de pct inesperada: ${pctSum}`)
})
