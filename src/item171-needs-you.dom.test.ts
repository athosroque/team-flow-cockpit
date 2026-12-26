import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildPrCiContext } from './data/pr-ci-filters'
import { translateUiTextToEnglish } from './data/i18n'
import type { BotNode, TaskFlowItem, TelemetrySnapshot } from './types'
import { botCard, botCompactCard } from './panel/bot-card'
import { kanbanCard, pipelineRow } from './panel/board-views'
import { initPanelState, panelState } from './panel/state'
import { itemOpenKey, needsYouGlyphHtml } from './panel/shared'
import { syncTopBarNeedsChipDom, topBar, topBarNeedsCount } from './panel/top-bar'

function makeBot(overrides: Partial<BotNode> & { id: string; name: string }): BotNode {
  return {
    folder: overrides.id,
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode',
    rawAgent: 'opencode',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' },
    accentHex: '#1f6feb',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: overrides.needsYouCount ?? 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local',
    ...overrides
  }
}

function makeItem(overrides: Partial<TaskFlowItem> & { number: number; ownerBotId: string }): TaskFlowItem {
  return {
    title: `Item ${overrides.number}`,
    ownerBotName: 'Bot Alvo',
    currentStage: 'human-gate',
    nextStepLabel: 'Aguardar decisão humana',
    status: 'needs-you',
    progressPct: 60,
    linkedDispatches: [],
    updatedAtMs: 1_800_000_000_000,
    createdAtMs: 1_800_000_000_000,
    ...overrides
  }
}

function makeSnapshot(overrides: Partial<TelemetrySnapshot> = {}): TelemetrySnapshot {
  return {
    generatedAtMs: 1_800_000_000_000,
    revision: 1,
    language: 'pt-BR',
    ownerName: 'Operador',
    bots: [],
    sessionBots: {},
    items: [],
    edges: [],
    summary: { needsYou: 0, inProgress: 0, waiting: 0, activeWorkersLocal: 0, activeWorkersSsh: 0 },
    warnings: [],
    ...overrides
  }
}

function setupState(snap: TelemetrySnapshot): void {
  const stub = { innerHTML: '', hidden: true, dataset: {}, addEventListener: () => undefined, querySelector: () => null, querySelectorAll: () => [] }
  ;(globalThis as Record<string, unknown>).document = {
    hidden: true,
    getElementById: () => stub,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    querySelector: () => null,
    querySelectorAll: () => []
  }
  initPanelState()
  panelState.snapshot = snap
}

function needsChipHtml(html: string): string {
  const match = /<button[^>]*data-quick="needs"[^>]*>[\s\S]*?<\/button>/.exec(html)
  assert.ok(match, 'chip needs ausente na topbar')
  return match![0]
}

test('Item 171 topbar: ? N Você âmbar clicável quando N > 0 e neutro em N = 0', () => {
  const botA = makeBot({ id: 'bot-a', name: 'Bot Alvo', needsYouCount: 1 })
  const botB = makeBot({ id: 'bot-b', name: 'Bot Zero', needsYouCount: 0 })
  const item = makeItem({ number: 171, ownerBotId: 'bot-a', ownerBotName: 'Bot Alvo' })
  const snap = makeSnapshot({ bots: [botA, botB], items: [item] })
  setupState(snap)
  assert.equal(topBarNeedsCount(snap), 1)
  const html = topBar(snap)
  const chip = needsChipHtml(html)
  assert.ok(chip.includes('data-quick="needs"'))
  assert.ok(chip.includes('data-needs-count="1"'))
  assert.ok(chip.includes('has-count'))
  assert.ok(chip.includes('tf-needs-q'))
  assert.ok(chip.includes(' 1 Você'))
  assert.ok(chip.includes('title="Itens que dependem de Operador · clique para filtrar/focar Needs you"'))
  assert.ok(chip.includes('data-header-needs="1"'))
  assert.equal(topBar({ ...snap, items: [] }).includes('data-needs-count="0"'), false)
  panelState.filtersDrawerOpen = true
  assert.ok(topBar({ ...snap, items: [] }).includes('data-needs-count="0"'))
  const emptyChip = needsChipHtml(topBar({ ...snap, bots: [botB], items: [] }))
  assert.ok(emptyChip.includes('is-zero'))
  assert.equal(emptyChip.includes('has-count'), false)
  assert.equal(emptyChip.includes('tf-needs-q'), false)
  assert.ok(emptyChip.includes('>0 Você'))
  assert.equal(topBar({ ...snap, bots: [botB], items: [] }).includes('data-header-needs="1"'), false)

  panelState.quickFilter = 'needs'
  const activeChip = needsChipHtml(topBar(snap))
  assert.ok(activeChip.includes('active'))
  assert.equal(translateUiTextToEnglish('? 1 Você'), '? 1 You')
  assert.equal(translateUiTextToEnglish('Precisa de você'), 'Needs you')
})

test('Item 171 patch in-place: syncTopBarNeedsChipDom atualiza contagem, ícone e estado neutro', () => {
  const button = {
    className: '',
    innerHTML: '',
    title: '',
    dataset: {} as Record<string, string>,
    attrs: {} as Record<string, string>,
    setAttribute(name: string, value: string) {
      this.attrs[name] = value
    }
  }
  const root = {
    querySelector: (selector: string) => (selector === '[data-quick="needs"]' ? button : null),
    querySelectorAll: () => []
  }
  ;(globalThis as Record<string, unknown>).document = {
    hidden: true,
    getElementById: () => root,
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }
  initPanelState()
  const botA = makeBot({ id: 'bot-a', name: 'Bot Alvo', needsYouCount: 1 })
  const botB = makeBot({ id: 'bot-b', name: 'Bot Zero', needsYouCount: 0 })
  const withNeeds = makeSnapshot({
    bots: [botA, botB],
    items: [makeItem({ number: 176, ownerBotId: 'bot-a', ownerBotName: 'Bot Alvo' })]
  })
  panelState.snapshot = withNeeds
  syncTopBarNeedsChipDom(withNeeds)
  assert.ok(button.className.includes('has-count'))
  assert.ok(button.innerHTML.includes('tf-needs-q'))
  assert.ok(button.innerHTML.includes(' 1 Você'))
  assert.equal(button.attrs['data-needs-count'], '1')
  assert.ok(button.title.includes('clique para filtrar/focar Needs you'))

  const zero = makeSnapshot({ bots: [botB], items: [] })
  panelState.snapshot = zero
  syncTopBarNeedsChipDom(zero)
  assert.ok(button.className.includes('is-zero'))
  assert.equal(button.className.includes('has-count'), false)
  assert.equal(button.innerHTML.includes('tf-needs-q'), false)
  assert.ok(button.innerHTML.includes('0 Você'))
  assert.equal(button.attrs['data-needs-count'], '0')
})

test('Item 171 card Kanban: borda/tint âmbar, badge ? Precisa de você, prévia 1 linha e XSS/truncamento seguros', () => {
  const bot = makeBot({ id: 'bot-a', name: 'Bot Alvo', needsYouCount: 1 })
  const longQuestion = `Aprovar <script>alert("x")</script> & ${'detalhe '.repeat(30)}?`
  const item = makeItem({
    number: 172,
    ownerBotId: 'bot-a',
    ownerBotName: 'Bot Alvo',
    question: longQuestion,
    questionPreview: longQuestion
  })
  const noQuestion = makeItem({ number: 173, ownerBotId: 'bot-a', ownerBotName: 'Bot Alvo' })
  const inProgress = makeItem({
    number: 174,
    ownerBotId: 'bot-a',
    ownerBotName: 'Bot Alvo',
    status: 'in-progress',
    question: 'Texto qualquer em andamento?'
  })
  const snap = makeSnapshot({ bots: [bot], items: [item, noQuestion, inProgress] })
  setupState(snap)
  const prCi = buildPrCiContext(snap.bots, snap.items)
  const now = snap.generatedAtMs
  const html = kanbanCard(item, snap, bot, now, prCi)
  assert.ok(html.includes('kb-card kb-card-needs'))
  assert.ok(html.includes('data-kb-needs="1"'))
  assert.ok(html.includes('data-kb-status="needs-you"'))
  assert.ok(html.includes('kb-card-needs-badge'))
  assert.ok(html.includes('tf-needs-q'))
  assert.ok(html.includes('Precisa de você'))
  assert.equal(html.includes('● Ativo'), false)
  const preview = /<div class="kb-card-question"[^>]*>[\s\S]*?<span class="kb-card-question-text">([\s\S]*?)<\/span>/.exec(html)
  assert.ok(preview, 'prévia da pergunta ausente')
  const previewText = preview![1]
  assert.ok(previewText.endsWith('…'))
  assert.ok(previewText.length <= 180)
  assert.ok(previewText.includes('&lt;script&gt;'))
  assert.equal(previewText.includes('<script>'), false)
  assert.equal(html.includes('<script>'), false)

  const noQuestionHtml = kanbanCard(noQuestion, snap, bot, now, prCi)
  assert.ok(noQuestionHtml.includes('Precisa de você'))
  assert.equal(noQuestionHtml.includes('kb-card-question'), false)
  assert.equal(noQuestionHtml.includes('data-kb-question-preview'), false)

  const inProgressHtml = kanbanCard(inProgress, snap, bot, now, prCi)
  assert.equal(inProgressHtml.includes('kb-card-needs'), false)
  assert.equal(inProgressHtml.includes('kb-card-question'), false)
  assert.ok(inProgressHtml.includes('● Ativo'))

  const row = pipelineRow(item, snap, [])
  assert.ok(row.includes('pipe-row needs'))
  assert.ok(row.includes('tf-needs-q'))
  assert.ok(row.includes('Precisa de você'))
})

test('Item 171 bot dono: anel âmbar + selo ? + badge ? N clicável sem altura extra; 0 itens mantém visual atual', () => {
  const botNeeds = makeBot({ id: 'bot-a', name: 'Bot Alvo', needsYouCount: 1, openItemsCount: 1, liveState: 'working' })
  const botZero = makeBot({ id: 'bot-b', name: 'Bot Zero', needsYouCount: 0, openItemsCount: 2, liveState: 'working' })
  const item = makeItem({ number: 175, ownerBotId: 'bot-a', ownerBotName: 'Bot Alvo' })
  const snap = makeSnapshot({ bots: [botNeeds, botZero], items: [item] })
  setupState(snap)
  const key = itemOpenKey(item, snap)
  const full = botCard(botNeeds, false, false, 'você')
  assert.ok(full.includes('bot-avatar-hit'))
  assert.ok(full.includes('bot-avatar-needs'))
  assert.ok(full.includes('data-bot-needs-selo="bot-a"'))
  assert.ok(full.includes('data-bot-needs-badge="bot-a"'))
  assert.ok(full.includes(`data-open-item="${key}"`))
  assert.ok(full.includes('tf-needs-q'))
  assert.ok(full.includes('>? 1</button>') || /\?<\/span>\s*1<\/button>/.test(full))
  assert.ok(full.includes('pa-items-tag'))
  assert.ok(full.indexOf('pa-items-tag') < full.indexOf('data-bot-needs-badge="bot-a"'))
  assert.ok(full.includes('title="Precisa de você: 1 item · clique para abrir o item em Needs you"'))

  const zero = botCard(botZero, false, false, 'você')
  assert.equal(zero.includes('bot-avatar-needs'), false)
  assert.equal(zero.includes('data-bot-needs-selo'), false)
  assert.equal(zero.includes('data-bot-needs-badge'), false)
  assert.equal(zero.includes('? 0'), false)

  const compactNeeds = botCompactCard(botNeeds, false, false, 'você')
  assert.ok(compactNeeds.includes('bot-avatar-needs'))
  assert.ok(compactNeeds.includes('data-bot-needs-selo="bot-a"'))
  assert.ok(compactNeeds.includes('data-bot-needs-badge="bot-a"'))
  assert.ok(compactNeeds.includes(`data-open-item="${key}"`))
  const compactZero = botCompactCard(botZero, false, false, 'você')
  assert.equal(compactZero.includes('bot-avatar-needs'), false)
  assert.equal(compactZero.includes('data-bot-needs-badge'), false)
  assert.equal(compactZero.includes('data-bot-needs-selo'), false)

  assert.ok(needsYouGlyphHtml().includes('tf-needs-q'))
  const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
  assert.match(css, /\.bot-needs-selo\s*\{[^}]*position:\s*absolute;/s)
  assert.match(css, /\.bot-card \.bot-avatar-hit\.bot-avatar-needs \.avatar,[^{]*\{[^}]*box-shadow:[^}]*var\(--tf-needs\)/s)
  assert.match(css, /\.kb-card\.kb-card-needs\s*\{[^}]*border-left-color:\s*var\(--tf-needs\);[^}]*background:/s)
  assert.match(css, /\.kb-card-question\s*\{[^}]*white-space:\s*nowrap;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/s)
  assert.match(css, /\.kb-card\.kb-card-needs \.kb-card-time[\s\S]*?color:\s*var\(--tf-needs-ink\)/s)
})

test('Item 171 anel âmbar do bot dono vence anéis de atividade chat/worker/handoff', () => {
  const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
  const activityRule = /\.bot-card:not\(\[data-activity-tone="idle"\]\) \.bot-avatar-hit \.avatar\s*\{[^}]*box-shadow:[^}]*var\(--bot-activity-color\)/s
  const needsRule = /\.bot-card \.bot-avatar-hit\.bot-avatar-needs \.avatar,\s*\.bot-card:not\(\[data-activity-tone="idle"\]\) \.bot-avatar-hit\.bot-avatar-needs \.avatar\s*\{[^}]*box-shadow:\s*0 0 0 2px var\(--tf-needs\)[^}]*animation:\s*none;/s
  const activityMatch = activityRule.exec(css)
  const needsMatch = needsRule.exec(css)
  assert.ok(activityMatch, 'regra de atividade do avatar ausente')
  assert.ok(needsMatch, 'regra âmbar do avatar needs ausente')
  assert.ok(needsMatch!.index > activityMatch!.index, 'regra âmbar deve vir depois da regra de atividade')
  assert.equal(
    (css.match(/box-shadow:\s*0 0 0 2px var\(--tf-needs\), 0 0 0 4px/g) ?? []).length,
    1,
    'regra âmbar do avatar não pode ficar duplicada'
  )
  const specificity = (selector: string): number =>
    (selector.match(/\.[A-Za-z0-9_-]+/g) ?? []).length + (selector.match(/\[[^\]]+\]/g) ?? []).length
  const needsSelector = '.bot-card:not([data-activity-tone="idle"]) .bot-avatar-hit.bot-avatar-needs .avatar'
  const activitySelector = '.bot-card:not([data-activity-tone="idle"]) .bot-avatar-hit .avatar'
  assert.ok(needsMatch![0].includes(needsSelector))
  assert.ok(specificity(needsSelector) > specificity(activitySelector))
  for (const tone of ['chat', 'worker', 'handoff']) {
    assert.match(needsSelector, /:not\(\[data-activity-tone="idle"\]\)/, `tone ${tone} deve casar via :not(idle)`)
  }
})
