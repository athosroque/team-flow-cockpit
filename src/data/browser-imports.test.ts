// Regressão browser-safe do painel: o iframe `panel.html` roda no
// renderer do Orca Desktop, onde `node:*` não existe (bug: painel preso em "Carregando…").
// Percorre o grafo de imports de runtime a partir de `panel-frame.ts` e falha se
// qualquer módulo alcançado puxar Node, `bot-fs-reader`, `graph-builder`, `orca-cli-bridge` ou `png`.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assert, test } from 'orca/testing'

const SRC_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ENTRY_POINTS = ['panel-frame.ts']

/** Módulos Node-only que jamais podem ser alcançados em runtime pelos painéis. */
const FORBIDDEN_MODULES = new Set([
  'bot-fs-reader',
  'graph-builder',
  'orca-cli-bridge',
  'png',
  'terminal-peek'
])

/** Builtins Node aceitos sem o prefixo `node:` (ex.: `fs` e `fs/promises`). */
const NODE_BUILTINS = new Set([
  'assert',
  'buffer',
  'child_process',
  'crypto',
  'dns',
  'events',
  'fs',
  'http',
  'https',
  'module',
  'net',
  'os',
  'path',
  'process',
  'punycode',
  'querystring',
  'readline',
  'stream',
  'string_decoder',
  'tls',
  'tty',
  'url',
  'util',
  'v8',
  'vm',
  'worker_threads',
  'zlib'
])

interface ImportEdge {
  specifier: string
  typeOnly: boolean
}

interface Violation {
  specifier: string
  importedBy: string
}

interface WalkResult {
  reached: string[]
  violations: Violation[]
  unresolved: Violation[]
}

/** Remove comentários preservando strings, templates e regex (só o código importa). */
function stripComments(source: string): string {
  let out = ''
  let index = 0
  let mode: 'code' | 'line' | 'block' | 'single' | 'double' | 'template' = 'code'
  while (index < source.length) {
    const char = source[index]
    const next = source[index + 1]
    if (mode === 'code') {
      if (char === '/' && next === '/') {
        mode = 'line'
        index += 2
        continue
      }
      if (char === '/' && next === '*') {
        mode = 'block'
        index += 2
        continue
      }
      if (char === "'") mode = 'single'
      else if (char === '"') mode = 'double'
      else if (char === '`') mode = 'template'
      out += char
      index += 1
      continue
    }
    if (mode === 'line') {
      if (char === '\n') {
        mode = 'code'
        out += char
      }
      index += 1
      continue
    }
    if (mode === 'block') {
      if (char === '*' && next === '/') {
        mode = 'code'
        index += 2
      } else {
        index += 1
      }
      continue
    }
    if (char === '\\') {
      out += char + (next ?? '')
      index += 2
      continue
    }
    if (
      (mode === 'single' && char === "'") ||
      (mode === 'double' && char === '"') ||
      (mode === 'template' && char === '`')
    ) {
      mode = 'code'
    }
    out += char
    index += 1
  }
  return out
}

/** `import { type A, type B } from` sem nenhum binding de runtime conta como type-only. */
function isTypeOnlyClause(clause: string): boolean {
  const trimmed = clause.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return false
  const inner = trimmed.slice(1, -1).trim()
  if (!inner) return true
  return inner
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .every((entry) => /^type\s/.test(entry))
}

/** Specifiers de runtime de um módulo (ignora `import type` e blocos puramente `type`). */
function parseRuntimeImports(source: string): ImportEdge[] {
  const code = stripComments(source)
  const edges: ImportEdge[] = []

  const fromPattern = /\b(?:import|export)\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g
  for (const match of code.matchAll(fromPattern)) {
    const typeKeyword = Boolean(match[1])
    edges.push({ specifier: match[3], typeOnly: typeKeyword || isTypeOnlyClause(match[2]) })
  }

  const sideEffectPattern = /\bimport\s+['"]([^'"]+)['"]/g
  for (const match of code.matchAll(sideEffectPattern)) {
    edges.push({ specifier: match[1], typeOnly: false })
  }

  const dynamicPattern = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g
  for (const match of code.matchAll(dynamicPattern)) {
    edges.push({ specifier: match[1], typeOnly: false })
  }

  return edges
}

function looksLikeNodeBuiltin(specifier: string): boolean {
  if (specifier.startsWith('node:')) return true
  return NODE_BUILTINS.has(specifier.split('/')[0])
}

function forbiddenName(resolvedPath: string): string | null {
  const withoutExtension = resolvedPath.replace(/\.(?:[cm]?tsx?|[cm]?jsx?)$/, '')
  const name = withoutExtension.split(/[\\/]/).pop() ?? ''
  return FORBIDDEN_MODULES.has(name) ? name : null
}

function resolveModule(fromFile: string, specifier: string): string | null {
  const base = resolve(dirname(fromFile), specifier)
  const candidates = extname(base)
    ? [base]
    : [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  return null
}

function walkFrom(entry: string): WalkResult {
  const reached: string[] = []
  const violations: Violation[] = []
  const unresolved: Violation[] = []
  const visited = new Set<string>([entry])
  const queue = [entry]

  while (queue.length > 0) {
    const file = queue.shift() as string
    reached.push(file)
    const source = readFileSync(file, 'utf8')
    for (const edge of parseRuntimeImports(source)) {
      if (edge.typeOnly) continue
      if (looksLikeNodeBuiltin(edge.specifier)) {
        violations.push({ specifier: edge.specifier, importedBy: file })
        continue
      }
      // Pacotes externos ('orca') não têm grafo local; o renderer os fornece.
      if (!edge.specifier.startsWith('.')) continue
      const resolvedPath = resolveModule(file, edge.specifier)
      if (!resolvedPath) {
        unresolved.push({ specifier: edge.specifier, importedBy: file })
        continue
      }
      if (forbiddenName(resolvedPath)) {
        violations.push({ specifier: edge.specifier, importedBy: file })
        continue
      }
      if (!visited.has(resolvedPath)) {
        visited.add(resolvedPath)
        queue.push(resolvedPath)
      }
    }
  }

  return { reached, violations, unresolved }
}

function describeViolations(violations: Violation[]): string {
  return violations
    .map((violation) => `\`${violation.specifier}\` em ${relative(SRC_DIR, violation.importedBy)}`)
    .join('; ')
}

for (const entryPoint of ENTRY_POINTS) {
  test(`${entryPoint}: grafo de imports de runtime é 100% browser-safe`, () => {
    const entry = join(SRC_DIR, entryPoint)
    assert.ok(existsSync(entry), `${entryPoint} deveria existir em src/`)

    const { reached, violations, unresolved } = walkFrom(entry)

    assert.deepEqual(
      unresolved.map((item) => `${item.specifier} (${relative(SRC_DIR, item.importedBy)})`),
      [],
      'todo import relativo deveria resolver para um arquivo real'
    )
    assert.equal(
      violations.length,
      0,
      `${entryPoint} alcança módulo Node-only em runtime: ${describeViolations(violations)}`
    )

    const reachedNames = reached.map((file) =>
      relative(SRC_DIR, file).split(sep).join('/')
    )
    assert.ok(
      reachedNames.includes('data/view-helpers.ts'),
      `${entryPoint} deveria usar os helpers puros de data/view-helpers.ts`
    )
    for (const browserSafeModule of [
      'data/terminal-peek-view.ts',
      'data/cockpit-search.ts',
      'data/handoff-view.ts',
      'data/done-history.ts',
      'data/pr-ci-filters.ts',
      'data/task-checklist-view.ts'
    ]) {
      assert.ok(
        reachedNames.includes(browserSafeModule),
        `${entryPoint} deveria alcançar ${browserSafeModule} em runtime browser-safe`
      )
    }
    assert.equal(
      reachedNames.includes('data/diagnostics-export.ts'),
      false,
      'diagnostics-export.ts (popover Diagnóstico) não deve mais entrar no grafo do painel'
    )
    assert.equal(
      reachedNames.includes('data/session-tasks.ts'),
      false,
      'session-tasks.ts é Node-only e não pode entrar no grafo do painel'
    )
    assert.ok(
      reachedNames.every((name) => forbiddenName(name) === null),
      `nenhum módulo Node-only deveria ser alcançado: ${reachedNames.join(', ')}`
    )
  })
}

for (const browserSafeModule of [
  'data/bot-card-activity.ts',
  'data/bot-card-delegation.ts',
  'data/done-history.ts',
  'data/pr-ci-filters.ts',
  'data/worker-alerts.ts',
  'data/task-checklist-view.ts',
  'data/snapshot-codec.ts',
  'types.ts',
  'protocol.ts'
]) {
  test(`${browserSafeModule}: módulo puro é 100% browser-safe (sem node:* nem módulos proibidos)`, () => {
    const entry = join(SRC_DIR, browserSafeModule)
    assert.ok(existsSync(entry), `${browserSafeModule} deveria existir em src/`)

    const source = readFileSync(entry, 'utf8')
    assert.equal(/\bfrom\s+['"]node:/.test(source), false, 'não pode importar node:*')
    assert.equal(/\bimport\s+['"]node:/.test(source), false, 'não pode importar node:*')

    const { reached, violations, unresolved } = walkFrom(entry)
    assert.deepEqual(
      unresolved.map((item) => `${item.specifier} (${relative(SRC_DIR, item.importedBy)})`),
      [],
      'todo import relativo deveria resolver para um arquivo real'
    )
    assert.equal(
      violations.length,
      0,
      `${browserSafeModule} alcança módulo Node-only em runtime: ${describeViolations(violations)}`
    )
    const reachedNames = reached.map((file) =>
      relative(SRC_DIR, file).split(sep).join('/')
    )
    assert.ok(
      reachedNames.every((name) => forbiddenName(name) === null),
      `nenhum módulo Node-only deveria ser alcançado: ${reachedNames.join(', ')}`
    )
    for (const forbidden of [
      'data/orca-cli-bridge.ts',
      'data/graph-builder.ts',
      'data/bot-fs-reader.ts',
      'data/terminal-peek.ts',
      'data/session-tasks.ts'
    ]) {
      assert.equal(reachedNames.includes(forbidden), false, `${browserSafeModule} não pode alcançar ${forbidden}`)
    }
  })
}

test('data/session-tasks.ts é Node-only (importa node:*) e não é alcançável pelo painel', () => {
  const entry = join(SRC_DIR, 'data/session-tasks.ts')
  assert.ok(existsSync(entry), 'data/session-tasks.ts deveria existir em src/')
  const source = readFileSync(entry, 'utf8')
  assert.equal(/\bfrom\s+['"]node:/.test(source), true, 'session-tasks deve importar node:*')
  const { reached } = walkFrom(join(SRC_DIR, 'panel-frame.ts'))
  const reachedNames = reached.map((file) => relative(SRC_DIR, file).split(sep).join('/'))
  assert.equal(reachedNames.includes('data/session-tasks.ts'), false)
})

interface EsbuildLike {
  build(options: Record<string, unknown>): Promise<{ outputFiles?: { contents: Uint8Array }[] }>
}

/** esbuild é opcional: se não estiver instalado no ambiente, a checagem extra é pulada. */
async function loadEsbuild(): Promise<EsbuildLike | null> {
  const name = 'esbuild'
  try {
    const module = (await import(name)) as unknown as EsbuildLike
    if (typeof module.build === 'function') return module
  } catch {
    /* esbuild ausente neste ambiente */
  }
  try {
    const { createRequire } = await import('node:module')
    const module = createRequire(import.meta.url)(name) as EsbuildLike
    if (typeof module.build === 'function') return module
  } catch {
    /* esbuild ausente neste ambiente */
  }
  return null
}

test('esbuild (quando disponível): bundle browser de panel-frame.ts sem builtins Node', async () => {
  const esbuild = await loadEsbuild()
  if (!esbuild) {
    console.log('# esbuild indisponível: checagem opcional de bundle browser ignorada')
    return
  }
  const result = await esbuild.build({
    entryPoints: [join(SRC_DIR, 'panel-frame.ts')],
    absWorkingDir: SRC_DIR,
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    logLevel: 'silent'
  })
  assert.ok((result.outputFiles ?? []).length > 0, 'bundle browser deveria gerar saída')
  const code = (result.outputFiles ?? [])
    .map((file) => new TextDecoder().decode(file.contents))
    .join('\n')
  assert.ok(!/require\(["']node:/.test(code), 'bundle não pode conter require de builtin Node')
})
