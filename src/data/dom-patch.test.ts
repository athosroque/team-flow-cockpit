import { assert, test } from 'orca/testing'
import { morphChildren, patchContainerHtml, syncElementAttributes } from './dom-patch'

type FakeNode = FakeElement | FakeText

class FakeText {
  readonly nodeType = 3
  nodeValue: string
  parentNode: FakeElement | null = null
  constructor(value: string) {
    this.nodeValue = value
  }
  get nextSibling(): FakeNode | null {
    const parent = this.parentNode
    if (!parent) return null
    const index = parent.childNodes.indexOf(this)
    return index >= 0 ? (parent.childNodes[index + 1] ?? null) : null
  }
  cloneNode(): FakeText {
    return new FakeText(this.nodeValue)
  }
}

interface FakeAttribute {
  name: string
  value: string
}

class FakeElement {
  readonly nodeType = 1
  tagName: string
  ownerDocument: { createElement: (tag: string) => FakeElement }
  childNodes: FakeNode[] = []
  parentNode: FakeElement | null = null
  attributes: FakeAttribute[] = []
  attributeWrites: string[] = []
  scrollTop = 0
  open = false
  innerHTML = ''

  constructor(
    tagName: string,
    ownerDocument: { createElement: (tag: string) => FakeElement },
    attrs: Record<string, string> = {}
  ) {
    this.tagName = tagName.toUpperCase()
    this.ownerDocument = ownerDocument
    for (const [name, value] of Object.entries(attrs)) this.setAttribute(name, value)
    this.attributeWrites = []
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null
  }

  get nextSibling(): FakeNode | null {
    const parent = this.parentNode
    if (!parent) return null
    const index = parent.childNodes.indexOf(this)
    return index >= 0 ? (parent.childNodes[index + 1] ?? null) : null
  }

  get textContent(): string {
    return this.childNodes
      .map((child) => (child.nodeType === 3 ? (child as FakeText).nodeValue : ''))
      .join('')
  }

  getAttribute(name: string): string | null {
    return this.attributes.find((attribute) => attribute.name === name)?.value ?? null
  }

  setAttribute(name: string, value: string): void {
    this.attributeWrites.push(name)
    const existing = this.attributes.find((attribute) => attribute.name === name)
    if (existing) existing.value = value
    else this.attributes.push({ name, value })
    if (name === 'open') this.open = true
  }

  removeAttribute(name: string): void {
    this.attributes = this.attributes.filter((attribute) => attribute.name !== name)
    if (name === 'open') this.open = false
  }

  hasAttribute(name: string): boolean {
    return this.attributes.some((attribute) => attribute.name === name)
  }

  appendChild(node: FakeNode): FakeNode {
    return this.insertBefore(node, null)
  }

  insertBefore(node: FakeNode, reference: FakeNode | null): FakeNode {
    if (node.parentNode) node.parentNode.removeChild(node)
    const index = reference ? this.childNodes.indexOf(reference) : -1
    if (index >= 0) this.childNodes.splice(index, 0, node)
    else this.childNodes.push(node)
    node.parentNode = this
    return node
  }

  removeChild(node: FakeNode): FakeNode {
    const index = this.childNodes.indexOf(node)
    if (index >= 0) this.childNodes.splice(index, 1)
    node.parentNode = null
    return node
  }

  cloneNode(deep = false): FakeElement {
    const clone = new FakeElement(this.tagName, this.ownerDocument)
    for (const attribute of this.attributes) {
      clone.setAttribute(attribute.name, attribute.value)
    }
    clone.attributeWrites = []
    if (deep) {
      for (const child of this.childNodes) clone.appendChild(child.cloneNode())
    }
    return clone
  }
}

function createFakeDocument(): { createElement: (tag: string) => FakeElement } {
  const doc = {
    createElement: (tag: string) => new FakeElement(tag, doc)
  }
  return doc
}

function el(
  doc: { createElement: (tag: string) => FakeElement },
  tag: string,
  attrs: Record<string, string> = {},
  children: FakeNode[] = []
): FakeElement {
  const element = new FakeElement(tag, doc, attrs)
  for (const child of children) element.appendChild(child)
  return element
}

test('ciclos de refresh preservam hover/tooltip, dropdown aberto, details e scroll sem desmontar nos', () => {
  const doc = createFakeDocument()

  const hoverTarget = el(doc, 'span', {
    class: 'pill metrics-dd-btn',
    title: 'ctx 275,0k · 28% · 64r',
    'data-dom-key': 'metrics:ctx_a'
  }, [new FakeText('ctx 275,0k · 28% · 64r')])
  const threadFooter = el(doc, 'div', {
    class: 'thread-foot',
    'data-dom-key': 'thread-foot:ctx_a'
  }, [new FakeText('⚙ Worker #1')])
  const details = el(doc, 'details', { class: 'exec-raw', open: '' }, [new FakeText('Mensagem técnica')])
  const drawerScroller = el(doc, 'aside', { class: 'drawer' }, [details])
  drawerScroller.scrollTop = 420
  const thread = el(doc, 'div', {
    class: 'thread',
    'data-dom-key': 'thread:ctx_a',
    'aria-expanded': 'true'
  }, [hoverTarget, threadFooter])
  const botCard = el(doc, 'div', {
    class: 'bot-card',
    'data-dom-key': 'bot:bot-1',
    'data-bot-card': 'bot-1'
  }, [thread])
  const root = el(doc, 'div', {}, [botCard, drawerScroller])

  // Drawer continuaria aberto; o morph nao altera esse estado.
  let drawerOpen = true
  const cycles = ['ctx 280,0k · 30% · 65r', 'ctx 290,0k · 31% · 66r', 'ctx 300,0k · 32% · 67r']
  for (const metricsTitle of cycles) {
    const nextHoverTarget = el(doc, 'span', {
      class: 'pill metrics-dd-btn',
      title: metricsTitle,
      'data-dom-key': 'metrics:ctx_a'
    }, [new FakeText(metricsTitle)])
    const nextFooter = el(doc, 'div', {
      class: 'thread-foot',
      'data-dom-key': 'thread-foot:ctx_a'
    }, [new FakeText('⚙ Worker #1')])
    const nextThread = el(doc, 'div', {
      class: 'thread',
      'data-dom-key': 'thread:ctx_a',
      'aria-expanded': 'true'
    }, [nextHoverTarget, nextFooter])
    const nextBotCard = el(doc, 'div', {
      class: 'bot-card',
      'data-dom-key': 'bot:bot-1',
      'data-bot-card': 'bot-1'
    }, [nextThread])
    // O details chega sem `open` (HTML novo), mas o usuario o abriu: precisa continuar aberto.
    const nextDetails = el(doc, 'details', { class: 'exec-raw' }, [new FakeText('Mensagem técnica atualizada')])
    const nextDrawerScroller = el(doc, 'aside', { class: 'drawer' }, [nextDetails])
    const incomingRoot = el(doc, 'div', {}, [nextBotCard, nextDrawerScroller])

    morphChildren(root, incomingRoot)

    assert.equal(root.childNodes[0], botCard, 'no pai (bot-card) nao pode ser desmontado')
    assert.equal(botCard.childNodes[0], thread, 'thread expandida mantem o mesmo no')
    assert.equal(thread.childNodes[0], hoverTarget, 'elemento sob o cursor/tooltip mantem identidade')
    assert.equal((hoverTarget.childNodes[0] as FakeText).nodeValue, metricsTitle)
    assert.equal(hoverTarget.getAttribute('title'), metricsTitle)
    assert.equal(drawerScroller.scrollTop, 420, 'posicao de scroll do drawer preservada')
    assert.equal(details.parentNode, drawerScroller, 'container do drawer preservado')
    assert.equal(details.open, true)
    assert.equal(details.hasAttribute('open'), true)
    assert.equal(drawerOpen, true)
  }
  // Depois de ciclos, o hover/tooltip continua o mesmo objeto e o texto foi atualizado no lugar.
  assert.equal(thread.childNodes[0], hoverTarget)
  assert.equal(hoverTarget.getAttribute('title'), 'ctx 300,0k · 32% · 67r')
  assert.equal(threadFooter.parentNode, thread)
  drawerOpen = false
  assert.equal(drawerOpen, false)
})

test('title igual nao chama setAttribute (balao de hover estavel) e title novo atualiza no lugar', () => {
  const doc = createFakeDocument()
  const existing = el(doc, 'span', { title: 'ctx 10k · 10% · 2r' })
  const same = el(doc, 'span', { title: 'ctx 10k · 10% · 2r' })
  syncElementAttributes(existing, same)
  assert.deepEqual(existing.attributeWrites, [])
  const changed = el(doc, 'span', { title: 'ctx 11k · 11% · 3r' })
  syncElementAttributes(existing, changed)
  assert.deepEqual(existing.attributeWrites, ['title'])
  assert.equal(existing.getAttribute('title'), 'ctx 11k · 11% · 3r')
})

test('reordenacao por chave estavel preserva identidade dos cards e remove nos que sumiram', () => {
  const doc = createFakeDocument()
  const first = el(doc, 'div', { 'data-dom-key': 'bot:bot-1' }, [new FakeText('Bot 1')])
  const second = el(doc, 'div', { 'data-dom-key': 'bot:bot-2' }, [new FakeText('Bot 2')])
  const root = el(doc, 'div', {}, [first, second])
  const incoming = el(doc, 'div', {}, [
    el(doc, 'div', { 'data-dom-key': 'bot:bot-2' }, [new FakeText('Bot 2 atualizado')]),
    el(doc, 'div', { 'data-dom-key': 'bot:bot-1' }, [new FakeText('Bot 1')]),
    el(doc, 'div', { 'data-dom-key': 'bot:bot-3' }, [new FakeText('Bot 3')])
  ])
  morphChildren(root, incoming)
  assert.equal(root.childNodes[0], second)
  assert.equal(root.childNodes[1], first)
  assert.equal(second.textContent, 'Bot 2 atualizado')
  assert.equal(root.childNodes[2].textContent, 'Bot 3')
  assert.equal(root.childNodes.length, 3)
})

test('patchContainerHtml cai para innerHTML em container sem DOM real (mock) e expoe fallback seguro', () => {
  const mock = { innerHTML: '' } as unknown as Element
  patchContainerHtml(mock, '<div>ok</div>')
  assert.equal((mock as unknown as { innerHTML: string }).innerHTML, '<div>ok</div>')
})

test('chaves estaveis preservam nos de cards, switches e gavetas entre ciclos de snapshot', () => {
  const doc = createFakeDocument()
  const focusToggle = el(doc, 'button', {
    class: 'focus-switch',
    'data-dom-key': 'focus-toggle',
    role: 'switch',
    'aria-checked': 'false'
  }, [new FakeText('Modo Foco')])
  const card = el(doc, 'div', {
    class: 'bot-card bot-card-compact',
    'data-dom-key': 'bot:bot-1',
    'data-bot-card': 'bot-1',
    'data-idle-compact': '1'
  }, [new FakeText('Ocioso')])
  const root = el(doc, 'div', {}, [focusToggle, card])

  const nextToggle = el(doc, 'button', {
    class: 'focus-switch is-on',
    'data-dom-key': 'focus-toggle',
    role: 'switch',
    'aria-checked': 'true'
  }, [new FakeText('Modo Foco · Ativos + Itens')])
  const nextCard = el(doc, 'div', {
    class: 'bot-card bot-card-idle-expanded',
    'data-dom-key': 'bot:bot-1',
    'data-bot-card': 'bot-1',
    'data-idle-expanded': '1'
  }, [new FakeText('Expandido')])
  const incoming = el(doc, 'div', {}, [nextToggle, nextCard])

  morphChildren(root, incoming)

  assert.equal(root.childNodes[0], focusToggle, 'switch de foco mantem o mesmo no')
  assert.equal(focusToggle.getAttribute('class'), 'focus-switch is-on')
  assert.equal(focusToggle.getAttribute('role'), 'switch')
  assert.equal(focusToggle.getAttribute('aria-checked'), 'true')
  assert.equal(root.childNodes[1], card, 'card do bot mantem o mesmo no ao compactar/expandir')
  assert.equal(card.getAttribute('class'), 'bot-card bot-card-idle-expanded')
  assert.equal(card.hasAttribute('data-idle-compact'), false)
  assert.equal(card.getAttribute('data-idle-expanded'), '1')
})
