import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { TokenRound, TokenRoundSeries } from '../types'
import { botChartHtml } from './charts'

const NOW = Date.UTC(2026, 11, 25, 15, 0, 0)

function roundSeries(contexts: number[], cacheMissIndexes: number[] = []): TokenRoundSeries {
  const misses = new Set(cacheMissIndexes)
  const rounds: TokenRound[] = contexts.map((context, index) => {
    const cacheRead = misses.has(index) ? 0 : Math.round(context * 0.95)
    return {
      atMs: NOW - (contexts.length - index) * 60_000,
      input: Math.max(0, context - cacheRead),
      cacheRead,
      cacheWrite: 0,
      context,
      output: 100,
      ...(misses.has(index) ? { cacheMiss: true } : {})
    }
  })
  const sorted = contexts.slice().sort((a, b) => a - b)
  return {
    rounds,
    total: rounds.length,
    medianContext: sorted[Math.floor(sorted.length / 2)] ?? 0,
    peakContext: sorted[sorted.length - 1] ?? 0,
    peakRound: contexts.length,
    lastContext: contexts[contexts.length - 1] ?? 0,
    missCount: misses.size
  }
}

function barChunks(html: string): string[] {
  return [...html.matchAll(/<div class="bot-bar-col[^"]*"[^>]*>/g)].map((match) => match[0])
}

test('Mini-gráfico Base + Δ: 167 rodadas viram <=16 faixas de R1 a R167, alerta só >=50% ou cache miss e zero NaN', () => {
  const contexts: number[] = []
  for (let index = 0; index < 167; index += 1) {
    contexts.push(Math.round(48_000 + ((518_000 - 48_000) * index) / 166))
  }
  const series = roundSeries(contexts, [150])
  const html = botChartHtml({ name: 'Worker #1', chatScopeLabel: 'Home' }, series, 1_000_000, false)
  const chunks = barChunks(html)
  assert.ok(chunks.length <= 16)
  assert.ok(chunks.length >= 12)
  assert.equal(chunks[0].includes('data-round-start="1"'), true)
  assert.equal(chunks[0].includes('data-alert="0"'), true)
  assert.equal(/(^|\s)warn(\s|$)/.test(chunks[0]), false)
  assert.equal(chunks[chunks.length - 1].includes('data-round-end="167"'), true)
  assert.equal(chunks[chunks.length - 1].includes('data-alert="1"'), true)
  assert.equal(chunks[chunks.length - 1].includes(' warn'), true)
  assert.ok(html.includes('R1–R'))
  assert.ok(html.includes('R157–R167'))
  assert.ok(html.includes('16 faixas'))
  assert.equal(/NaN|Infinity|undefined/.test(html), false)
  assert.equal(html.includes('bot-seg-base'), true)
  assert.equal(html.includes('bot-seg-delta'), true)
})

test('Mini-gráfico Base + Δ: série curta preserva 1 barra por rodada e queda pós-/clear não gera NaN', () => {
  const short = roundSeries([48_000, 60_000, 72_000])
  const shortHtml = botChartHtml({ name: 'Worker #1', chatScopeLabel: 'Home' }, short, 1_000_000, false)
  const shortChunks = barChunks(shortHtml)
  assert.equal(shortChunks.length, 3)
  assert.ok(shortChunks[0].includes('data-round-start="1"'))
  assert.ok(shortChunks[2].includes('data-round-end="3"'))
  assert.equal(shortHtml.includes('faixas'), false)

  const contexts = Array.from({ length: 42 }, (_, index) =>
    index < 38 ? 50_000 + index * 12_000 : 20_000 + (index - 38) * 5_000
  )
  const dropped = roundSeries(contexts)
  const html = botChartHtml({ name: 'Worker #1', chatScopeLabel: 'Home' }, dropped, 1_000_000, false)
  const chunks = barChunks(html)
  assert.ok(chunks.length <= 16)
  assert.equal(/NaN|Infinity|undefined/.test(html), false)
  assert.equal(html.includes('is-drop'), true)
})

test('CSS do mini-gráfico Base + Δ: base neutra + topo verde, alerta âmbar e zero roxo lavanda nas barras', () => {
  const css = readFileSync(resolve(import.meta.dirname, '..', 'panel.css'), 'utf8')
  const rule = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 's').exec(css)?.[1] ?? ''
  }
  const base = rule('.bot-seg-base')
  const delta = rule('.bot-seg-delta')
  const warnBase = rule('.bot-bar-col.warn .bot-seg-base')
  const warnDelta = rule('.bot-bar-col.warn .bot-seg-delta')
  const rrBase = rule('.rr-bar')
  const rrNew = rule('.rr-bar-new')
  assert.ok(base.length > 0 && base.includes('var(--tf-fg)') && base.includes('var(--tf-bg)'))
  assert.equal(base.includes('--tf-token-cache'), false)
  assert.ok(delta.includes('var(--tf-bot-green)'))
  assert.ok(warnBase.includes('var(--tf-needs)'))
  assert.ok(warnDelta.includes('var(--tf-needs)'))
  assert.ok(rrBase.includes('var(--tf-fg)'))
  assert.equal(rrBase.includes('--tf-token-cache'), false)
  assert.ok(rrNew.includes('var(--tf-bot-green)'))
  for (const selector of ['.bot-seg-base', '.bot-seg-delta', '.bot-seg-miss', '.rr-bar', '.rr-bar-new', '.bot-swatch.base', '.bot-swatch.new', '.bot-swatch.miss']) {
    const body = rule(selector)
    assert.equal(body.includes('#b39bfa'), false, `${selector} não pode usar lavanda`)
    assert.equal(body.includes('--tf-token-cache'), false, `${selector} não pode usar cache lavanda`)
  }
})
