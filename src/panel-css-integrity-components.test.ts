import { assert, test } from 'orca/testing'
import { readPanelCss } from './panel-css-helper'

const css = readPanelCss()

interface CssRule {
  selector: string
  body: string
  container: string
}

function parseRules(text: string): CssRule[] {
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: CssRule[] = []
  let i = 0

  const skipBody = (): string => {
    let depth = 1
    const start = i
    while (i < clean.length && depth > 0) {
      if (clean[i] === '{') depth++
      else if (clean[i] === '}') depth--
      i++
    }
    return clean.slice(start, i - 1).trim()
  }

  const parseBlock = (endChar: string | null, container: string): void => {
    let start = i
    while (i < clean.length) {
      const ch = clean[i]
      if (endChar && ch === endChar) {
        i++
        return
      }
      if (ch === '{') {
        const header = clean.slice(start, i).trim().replace(/\s+/g, ' ')
        i++
        if (/^@(container|media)\b/.test(header)) {
          parseBlock('}', header)
        } else if (header.startsWith('@keyframes')) {
          rules.push({ selector: header, body: skipBody(), container })
        } else if (header.startsWith('@')) {
          skipBody()
        } else {
          rules.push({ selector: header, body: skipBody(), container })
        }
        start = i
      } else if (ch === ';') {
        i++
        start = i
      } else {
        i++
      }
    }
  }

  parseBlock(null, '')
  return rules
}

function splitTopLevel(text: string, separator: string): string[] {
  const out: string[] = []
  let depth = 0
  let current = ''
  for (const ch of text) {
    if (ch === '(') depth++
    else if (ch === ')') depth--
    if (ch === separator && depth === 0) {
      out.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  if (current.trim()) out.push(current.trim())
  return out
}

function splitSelectors(selector: string): string[] {
  return splitTopLevel(selector, ',').map((item) => item.replace(/\s+/g, ' ').trim())
}

function parseDeclarations(body: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  for (const chunk of splitTopLevel(body, ';')) {
    const colon = chunk.indexOf(':')
    if (colon <= 0) continue
    out.push([chunk.slice(0, colon).trim(), chunk.slice(colon + 1).replace(/\s+/g, ' ').trim()])
  }
  return out
}

function isCockpitWidthActive(container: string, width: number): boolean {
  if (!container) return true
  const name = /^@container\s+([a-zA-Z0-9_-]+)\b/.exec(container)
  if (!name || name[1] !== 'cockpit') return false
  const conditions = [...container.matchAll(/\((min|max)-width:\s*(\d+(?:\.\d+)?)px\)/g)]
  if (conditions.length === 0) return false
  return conditions.every(([, kind, value]) =>
    kind === 'min' ? width >= Number(value) : width <= Number(value)
  )
}

function declarationsFor(rules: CssRule[], selector: string, width: number): Map<string, string> {
  const out = new Map<string, string>()
  for (const rule of rules) {
    if (!isCockpitWidthActive(rule.container, width)) continue
    if (!splitSelectors(rule.selector).includes(selector)) continue
    for (const [name, value] of parseDeclarations(rule.body)) out.set(name, value)
  }
  return out
}

function hasRule(rules: CssRule[], selector: string): boolean {
  return rules.some((rule) => splitSelectors(rule.selector).includes(selector))
}

function declarationsText(rules: CssRule[], selector: string, width = 920): string {
  return [...declarationsFor(rules, selector, width).entries()]
    .map(([name, value]) => `${name}: ${value}`)
    .join('; ')
}

test('Item 172: Drawer em grid compacto 2 colunas, stepper 4 estágios e Finalizados com anéis semânticos', () => {
  const rules = parseRules(css)
  for (const obsolete of ['.prop-table', '.prop-row', '.prop-icon', '.prop-label', '.prop-value', '.flow-stepper', '.flow-step']) {
    assert.equal(hasRule(rules, obsolete), false, `seletor obsoleto do Drawer: ${obsolete}`)
  }
  for (const selector of [
    '.drawer-meta',
    '.drawer-stage-stepper',
    '.drawer-stage-step',
    '.drawer-stage-step.is-done',
    '.drawer-stage-step.is-current',
    '.drawer-stage-step.is-pending',
    '.drawer-meta-grid',
    '.drawer-meta-participants',
    '.drawer-meta-cell',
    '.drawer-meta-head',
    '.drawer-kpi-main',
    '.drawer-kpi-sub',
    '.drawer-next-banner',
    '.drawer-live-chip',
    '.drawer-telemetry-badge',
    '.drawer-status-running',
    '.drawer-done-preview',
    '.done-numbered-list',
    '.done-num',
    '.owner-engine',
    '.drawer-participant-step',
    '.drawer-participants-compact',
    '.drawer-meta-label',
    '.drawer-meta-value',
    '.drawer-participant-link',
    '.ci-pill.is-passing',
    '.ci-pill.is-failing',
    '.ci-pill.is-pending',
    '.done-participant-stack',
    '.done-participant-avatar',
    '.done-row-duration'
  ]) {
    assert.ok(hasRule(rules, selector), `regra nova do Drawer/Finalizados ausente: ${selector}`)
  }
  const grid = declarationsFor(rules, '.drawer-meta-grid', 420)
  assert.equal(grid.get('grid-template-columns'), 'repeat(2, minmax(0, 1fr))')
  assert.equal(grid.get('min-width'), '0')
  const cell = declarationsFor(rules, '.drawer-meta-cell', 420)
  assert.equal(cell.get('min-width'), '0')
  assert.equal(cell.get('overflow-wrap'), 'anywhere')
  const value = declarationsFor(rules, '.drawer-meta-value', 420)
  assert.equal(value.get('min-width'), '0')
  assert.equal(value.get('flex-wrap'), 'wrap')
  const participantsCell = declarationsFor(rules, '.drawer-meta-participants', 420)
  assert.equal(participantsCell.get('grid-column'), undefined)
  assert.equal(participantsCell.get('min-width'), '0')
  const nextBanner = declarationsFor(rules, '.drawer-next-banner', 420)
  assert.equal(nextBanner.get('min-width'), '0')
  assert.equal(nextBanner.get('overflow-wrap'), 'anywhere')
  const doneNum = declarationsFor(rules, '.done-num', 420)
  assert.equal(doneNum.get('flex'), '0 0 auto')
  const ownerEngine = declarationsFor(rules, '.owner-engine', 420)
  assert.equal(ownerEngine.get('white-space'), 'nowrap')
  assert.equal(ownerEngine.get('flex-shrink'), '0')
  assert.equal(ownerEngine.get('overflow-wrap'), 'normal')
  assert.equal(ownerEngine.get('word-break'), 'normal')
  const participantStep = declarationsFor(rules, '.drawer-participant-step', 420)
  assert.equal(participantStep.get('display'), 'inline-flex')
  assert.equal(participantStep.get('flex-wrap'), undefined)
  assert.equal(participantStep.get('min-width'), '0')
  assert.equal(hasRule(rules, '.drawer-participants-session'), false, 'seletor obsoleto de participantes')
  const participantsCompact = declarationsFor(rules, '.drawer-participants-compact', 420)
  assert.equal(participantsCompact.get('display'), 'flex')
  assert.equal(participantsCompact.get('flex-wrap'), 'wrap')
  assert.equal(participantsCompact.get('min-width'), '0')
  assert.equal(participantsCompact.get('max-width'), '100%')
  const toneTokens: Array<[string, string]> = [
    ['.done-participant-avatar.tone-blue .avatar', 'var(--tf-bot-chat)'],
    ['.done-participant-avatar.tone-green .avatar', 'var(--tf-bot-green)'],
    ['.done-participant-avatar.tone-purple .avatar', 'var(--tf-bot-handoff)'],
    ['.done-participant-avatar.tone-amber .avatar', 'var(--tf-needs)'],
    ['.done-participant-avatar.tone-idle .avatar', 'var(--tf-bot-idle)'],
    ['.drawer-participant[data-participant-tone="blue"] .avatar', 'var(--tf-bot-chat)'],
    ['.drawer-participant[data-participant-tone="green"] .avatar', 'var(--tf-bot-green)'],
    ['.drawer-participant[data-participant-tone="purple"] .avatar', 'var(--tf-bot-handoff)'],
    ['.drawer-participant[data-participant-tone="amber"] .avatar', 'var(--tf-needs)'],
    ['.drawer-participant[data-participant-tone="idle"] .avatar', 'var(--tf-bot-idle)']
  ]
  for (const [selector, token] of toneTokens) {
    assert.ok(
      (declarationsFor(rules, selector, 420).get('box-shadow') ?? '').includes(token),
      `${selector} deve usar ${token}`
    )
  }
})

test('Item 173: árvore limpa com fio 1.5px, ramo 16px, dot verde/âmbar e subcards 1px sem borda grossa', () => {
  const rules = parseRules(css)
  const tokens = declarationsFor(rules, ':root', 920)
  assert.equal(tokens.get('--tf-tree-wire-x'), '18px')
  assert.equal(tokens.get('--tf-tree-dot-healthy'), '#34d399')
  assert.equal(tokens.get('--tf-tree-dot-alert'), '#f59e0b')

  for (const [selector, color] of [
    ['.bot-secondary-chat-row.bot-chat-parent-handoff', 'var(--tf-bot-handoff)'],
    ['.bot-secondary-chat-row.bot-chat-parent-chat', 'var(--tf-bot-chat)']
  ] as const) {
    const declarations = declarationsFor(rules, selector, 920)
    assert.equal(declarations.get('border'), `1px solid color-mix(in srgb, ${color} 38%, var(--tf-border))`)
    assert.equal(declarations.get('border-left'), undefined)
    assert.equal(/2\.5px|3px/.test(declarationsText(rules, selector)), false)
  }
  const baseParent = declarationsFor(rules, '.bot-secondary-chat-row', 920)
  assert.equal(baseParent.get('border'), '1px solid var(--tf-border)')
  assert.equal(baseParent.get('border-left'), undefined)

  const children = declarationsFor(rules, '.bot-chat-children', 920)
  assert.equal(children.get('border-left'), '0')
  assert.equal(children.get('position'), 'relative')
  assert.equal(children.get('margin'), '6px 0 0 0')
  assert.equal(children.get('padding-left'), '0')
  for (const [kind, color] of [
    ['handoff', 'var(--tf-bot-handoff)'],
    ['chat', 'var(--tf-bot-chat)']
  ] as const) {
    const kindRule = declarationsFor(rules, `.bot-chat-children[data-chat-kind="${kind}"]`, 920)
    assert.equal(kindRule.get('--tf-tree-wire'), `color-mix(in srgb, ${color} 55%, transparent)`)
    assert.equal(kindRule.get('border-left'), undefined)
  }

  const child = declarationsFor(rules, '.bot-chat-child', 920)
  assert.equal(child.get('padding-left'), 'calc(var(--tf-tree-wire-x) + 16px)')
  assert.equal(child.get('position'), 'relative')
  const wire = declarationsFor(rules, '.bot-chat-child::before', 920)
  assert.equal(wire.get('width'), '1.5px')
  assert.equal(wire.get('background'), 'var(--tf-tree-wire)')
  assert.equal(wire.get('left'), 'calc(var(--tf-tree-wire-x) - 0.75px)')
  assert.equal(wire.get('top'), '0')
  assert.equal(wire.get('bottom'), '-6px')
  const lastWire = declarationsFor(rules, '.bot-chat-child.is-last::before', 920)
  assert.equal(lastWire.get('bottom'), 'auto')
  assert.equal(lastWire.get('height'), '18px')
  const branch = declarationsFor(rules, '.bot-chat-child::after', 920)
  assert.equal(branch.get('width'), '16px')
  assert.equal(branch.get('height'), '1.5px')
  assert.equal(branch.get('left'), 'var(--tf-tree-wire-x)')
  assert.equal(branch.get('top'), '17.25px')
  assert.equal(branch.get('background'), 'var(--tf-tree-wire)')

  const dot = declarationsFor(rules, '.bot-chat-dot', 920)
  assert.equal(dot.get('width'), '8px')
  assert.equal(dot.get('height'), '8px')
  assert.equal(dot.get('top'), '14px')
  assert.equal(dot.get('left'), 'calc(var(--tf-tree-wire-x) - 4px)')
  assert.equal(dot.get('background'), 'var(--tf-tree-dot-color, var(--tf-tree-dot-healthy))')
  assert.equal(
    declarationsFor(rules, '.bot-chat-child[data-tree-tone="healthy"]', 920).get('--tf-tree-dot-color'),
    'var(--tf-tree-dot-healthy)'
  )
  assert.equal(
    declarationsFor(rules, '.bot-chat-child[data-tree-tone="alert"]', 920).get('--tf-tree-dot-color'),
    'var(--tf-tree-dot-alert)'
  )

  const linkedCard = declarationsFor(rules, '.bot-chat-children .thread.is-worker-linked', 920)
  assert.equal(linkedCard.get('border'), '1px solid var(--tf-tree-card-border, var(--tf-border))')
  assert.equal(linkedCard.get('border-left'), undefined)
  assert.equal(linkedCard.get('border-radius'), '8px')
  assert.equal(linkedCard.get('background'), 'var(--tf-tree-card-bg, transparent)')
  assert.equal(declarationsFor(rules, '.bot-chat-children .thread.is-worker-linked::before', 920).get('display'), 'none')
  const healthyCard = declarationsFor(rules, '.bot-chat-child[data-tree-tone="healthy"] .thread.is-worker-linked', 920)
  assert.match(healthyCard.get('--tf-tree-card-border') ?? '', /var\(--tf-bot-green\) 38%/)
  assert.match(healthyCard.get('--tf-tree-card-bg') ?? '', /var\(--tf-bot-green\) 7%/)
  const alertCard = declarationsFor(rules, '.bot-chat-child[data-tree-tone="alert"] .thread.is-worker-linked', 920)
  assert.match(alertCard.get('--tf-tree-card-border') ?? '', /var\(--tf-needs\) 55%/)
  assert.match(alertCard.get('--tf-tree-card-bg') ?? '', /var\(--tf-needs\) 10%/)
  const treeCardText = declarationsText(rules, '.bot-chat-child[data-tree-tone="alert"] .thread.is-worker-linked')
  assert.equal(/--tf-bot-(?:green|worker|chat|handoff)/.test(treeCardText), false)

  assert.equal(declarationsFor(rules, '.bot-chat-children', 420).get('--tf-tree-wire-x'), '16px')
  assert.equal(declarationsFor(rules, '.thread', 920).get('border-left'), '2px solid var(--tf-border)')
  assert.equal(
    declarationsFor(rules, '.thread.is-worker-active', 920).get('border-left-color'),
    'var(--tf-bot-worker)'
  )
  assert.equal(hasRule(rules, '.thread.is-worker-linked'), false)
})

test('Item 175: header de Handoff roxo, anel do remetente e Tarefas com largura total', () => {
  const rules = parseRules(css)
  const handoffCard = declarationsFor(rules, '.bot-card[data-activity-tone="handoff"]', 920)
  assert.equal(handoffCard.get('--bot-activity-color'), 'var(--tf-bot-handoff)')
  assert.equal(handoffCard.get('--bot-activity-ink'), 'var(--tf-bot-handoff-ink)')
  assert.equal(
    declarationsFor(
      rules,
      '.bot-card[data-activity-tone="handoff"]:not(.bot-state-needs):not(.bot-state-blocked)',
      920
    ).get('border-left-color'),
    'var(--tf-bot-handoff)'
  )
  const handoffPill = declarationsFor(rules, '.pill.bot-activity-pill-handoff', 920)
  assert.equal(handoffPill.get('color'), 'var(--tf-bot-handoff-ink)')
  assert.match(handoffPill.get('background') ?? '', /var\(--tf-bot-handoff\)/)
  assert.match(handoffPill.get('border') ?? '', /var\(--tf-bot-handoff\)/)

  assert.match(
    css,
    /\.bot-card \.bot-avatar-hit\.bot-avatar-needs \.avatar,\s*\.bot-card:not\(\[data-activity-tone="idle"\]\) \.bot-avatar-hit\.bot-avatar-needs \.avatar\s*\{[^}]*box-shadow:\s*0 0 0 2px var\(--tf-needs\), 0 0 0 4px color-mix\(in srgb, var\(--tf-needs\) 22%, transparent\);[^}]*animation:\s*none;/s
  )

  for (const selector of [
    '.bot-secondary-chat-row[data-chat-kind="handoff"] .bot-secondary-chat-origin-link .chat-origin-avatar',
    '.bot-secondary-chat-row[data-chat-kind="handoff"] .bot-secondary-chat-origin-static .chat-origin-avatar'
  ]) {
    const ring = declarationsFor(rules, selector, 920)
    assert.match(ring.get('box-shadow') ?? '', /var\(--tf-bot-handoff\)/, `${selector} precisa de anel roxo`)
    assert.equal(/--tf-bot-green|--tf-bot-worker/.test(ring.get('box-shadow') ?? ''), false)
  }
  for (const selector of [
    '.bot-secondary-chat-row[data-chat-kind="chat"] .bot-secondary-chat-origin-link .chat-origin-avatar',
    '.bot-secondary-chat-row[data-chat-kind="chat"] .bot-secondary-chat-origin-static .chat-origin-avatar'
  ]) {
    const ring = declarationsFor(rules, selector, 920)
    assert.match(ring.get('box-shadow') ?? '', /var\(--tf-bot-chat\)/, `${selector} precisa de anel azul`)
  }

  const list = declarationsFor(rules, '.task-checklist-list', 920)
  assert.equal(list.get('width'), '100%')
  const item = declarationsFor(rules, '.task-checklist-item', 920)
  assert.equal(item.get('width'), '100%')
  const text = declarationsFor(rules, '.task-checklist-text', 920)
  assert.equal(text.get('width'), '100%')
  assert.equal(text.get('white-space'), 'normal')
  assert.equal(text.get('overflow-wrap'), 'anywhere')
})

test('Item 176: limpa seletores Handoff obsoletos, L1 flex sem colisão e Tarefas alinhadas ao worker', () => {
  const rules = parseRules(css)
  for (const obsolete of [
    '.handoffs-bar',
    '.handoffs-bar-label',
    '.handoffs-bar-pills',
    '.handoff-pill',
    '.handoff-pill.is-active',
    '.handoff-item-badge',
    '.handoff-bot',
    '.handoff-bot-name',
    '.handoff-avatar.avatar',
    '.thread-head-badges',
    '.bot-secondary-chat-origin-link:hover .bot-secondary-chat-tag',
    '.bot-secondary-chat-origin .bot-secondary-chat-tag',
    '.bot-secondary-chat-row[data-chat-kind="handoff"] .bot-secondary-chat-tag'
  ]) {
    assert.equal(hasRule(rules, obsolete), false, `seletor obsoleto deveria sumir: ${obsolete}`)
  }
  const row1Title = declarationsFor(rules, '.thread-row-1 .thread-title-row', 420)
  assert.equal(row1Title.get('flex'), '1 1 auto')
  assert.equal(row1Title.get('min-width'), '0')
  const row1Meta = declarationsFor(rules, '.thread-row-1 .thread-head-meta', 420)
  assert.equal(row1Meta.get('flex-shrink'), '0')
  assert.equal(declarationsFor(rules, '.thread-state', 420).get('flex-shrink'), '0')
  assert.equal(declarationsFor(rules, '.thread-row', 420).get('gap'), '6px')
  assert.equal(declarationsFor(rules, '.thread-row', 420).get('min-width'), '0')

  assert.equal(
    declarationsFor(rules, '.pa-bot-list .thread.session > .task-checklist-slot.bot-chat-tasks-aligned', 920).get('margin-left'),
    'calc(var(--tf-tree-wire-x) + 16px)'
  )
  assert.equal(
    declarationsFor(rules, '.pa-bot-list .bot-card > .task-checklist-slot.bot-chat-tasks-aligned', 920).get('margin-left'),
    'calc(38px + var(--tf-tree-wire-x) + 16px)'
  )
  assert.equal(
    declarationsFor(rules, '.pa-bot-list .bot-card > .task-checklist-slot.bot-chat-tasks-aligned', 560).get('margin-left'),
    'calc(var(--tf-tree-wire-x) + 16px)'
  )
  assert.equal(
    declarationsFor(rules, '.pa-bot-list .thread.session > .task-checklist-slot.bot-chat-tasks-aligned', 420).get('margin-left'),
    '32px'
  )
  assert.equal(
    declarationsFor(rules, '.pa-bot-list .bot-card > .task-checklist-slot.bot-chat-tasks-aligned', 420).get('margin-left'),
    '32px'
  )
})

test('Item 179 Opção 3: Cadeia Macro + Gantt substituem o SVG antigo com tokens de tema e zero seletores órfãos', () => {
  const rules = parseRules(css)
  for (const selector of [
    '.exec-graph-chain',
    '.exec-graph-chain-chip',
    '.exec-graph-chain-arrow',
    '.exec-graph-chain-avatar .avatar',
    '.exec-graph-gantt',
    '.exec-graph-gantt-axis',
    '.exec-graph-gantt-axis-track',
    '.exec-graph-gantt-tick',
    '.exec-graph-gantt-row',
    '.exec-graph-gantt-track',
    '.exec-graph-gantt-bar',
    '.exec-graph-gantt-phases',
    '.exec-graph-gantt-phase',
    '.exec-graph-gantt-pause'
  ]) {
    assert.ok(hasRule(rules, selector), `regra Opção 3 ausente: ${selector}`)
  }
  for (const obsolete of [
    '.exec-graph-svg',
    '.exec-graph-link',
    '.exec-graph-edge',
    '.exec-graph-arrow',
    '.exec-graph-edge-label',
    '.exec-graph-node',
    '.exec-graph-node-box',
    '.exec-graph-node-halo',
    '.exec-graph-node-avatar-bg',
    '.exec-graph-node-avatar-fallback',
    '.exec-graph-node-avatar-img',
    '.exec-graph-node-initial',
    '.exec-graph-node-name',
    '.exec-graph-node-role',
    '.exec-graph-node-badge',
    '.exec-graph-node-sub',
    '.exec-graph-node-bar-track',
    '.exec-graph-node-bar-fill',
    '.exec-graph-node.is-selected .exec-graph-node-box'
  ]) {
    assert.equal(hasRule(rules, obsolete), false, `seletor SVG obsoleto ainda presente: ${obsolete}`)
  }
  const themeTones: Array<[string, string]> = [
    ['.exec-graph-chain-chip[data-tone="blue"]', 'var(--tf-bot-chat)'],
    ['.exec-graph-gantt-phase[data-tone="purple"]', 'var(--tf-bot-handoff)'],
    ['.exec-graph-gantt-row[data-tone="green"]', 'var(--tf-bot-green)'],
    ['.exec-graph-gantt-row[data-tone="amber"]', 'var(--tf-needs)'],
    ['.exec-graph-gantt-row[data-tone="idle"]', 'var(--tf-bot-idle)']
  ]
  for (const [selector, token] of themeTones) {
    assert.ok(
      declarationsText(rules, selector, 420).includes(token),
      `${selector} deve usar ${token}`
    )
  }
  const gantt = declarationsFor(rules, '.exec-graph-gantt', 420)
  assert.equal(gantt.get('background'), 'var(--tf-card)')
  assert.equal(gantt.get('min-width'), '0')
  const chain = declarationsFor(rules, '.exec-graph-chain', 420)
  assert.equal(chain.get('background'), 'var(--tf-card)')
  assert.equal(chain.get('flex-wrap'), 'wrap')
  const row = declarationsFor(rules, '.exec-graph-gantt-row', 420)
  assert.equal(row.get('min-width'), '0')
  assert.match(row.get('grid-template-columns') ?? '', /minmax\(64px,\s*112px\)/)
  assert.equal(declarationsFor(rules, '.exec-graph-gantt-track', 420).get('min-width'), '0')
  assert.equal(declarationsFor(rules, '.exec-graph-gantt-track', 420).get('position'), 'relative')
  const bar = declarationsFor(rules, '.exec-graph-gantt-bar', 420)
  assert.equal(bar.get('position'), 'absolute')
  assert.equal(bar.get('background'), 'var(--exec-graph-tone)')
  assert.equal(declarationsFor(rules, '.exec-graph-gantt-bar.is-alert', 420).get('background'), 'var(--tf-needs)')
  assert.equal(declarationsFor(rules, '.exec-graph-chain-chip', 420).get('min-width'), '0')
})
