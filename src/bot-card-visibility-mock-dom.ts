export type MockListener = (event: any) => void

export type MockChild = MockNode | MockTextNode

export const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr'
])

export function camelToKebab(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

export function kebabToCamel(value: string): string {
  return value.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
}

export function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
}

export function escapeTextNode(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function escapeAttrValue(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export function splitSelectorGroups(selector: string): string[] {
  const groups: string[] = []
  let current = ''
  let bracket = 0
  let quote = ''
  for (const ch of selector) {
    if (quote) {
      current += ch
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
      continue
    }
    if (ch === '[') bracket += 1
    if (ch === ']') bracket = Math.max(0, bracket - 1)
    if (ch === ',' && bracket === 0) {
      if (current.trim()) groups.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  if (current.trim()) groups.push(current.trim())
  return groups
}

export function splitSelectorChain(group: string): Array<{ compound: string; child: boolean }> {
  const parts: Array<{ compound: string; child: boolean }> = []
  let i = 0
  let child = false
  while (i < group.length) {
    while (i < group.length && /\s/.test(group[i])) i += 1
    if (group[i] === '>') {
      child = true
      i += 1
      continue
    }
    const start = i
    let bracket = 0
    let quote = ''
    while (i < group.length) {
      const ch = group[i]
      if (quote) {
        if (ch === quote) quote = ''
        i += 1
        continue
      }
      if (ch === '"' || ch === "'") {
        quote = ch
        i += 1
        continue
      }
      if (ch === '[') bracket += 1
      if (ch === ']') bracket -= 1
      if (bracket === 0 && (/\s/.test(ch) || ch === '>')) break
      i += 1
    }
    const compound = group.slice(start, i)
    if (compound) {
      parts.push({ compound, child })
      child = false
    }
  }
  return parts
}

export function matchesCompound(node: MockChild, compound: string): boolean {
  if (node.nodeType !== 1) return false
  const el = node as MockNode
  if (compound === '*') return true
  if (compound.includes(':hover')) return false
  let rest = compound
  const tagMatch = /^([a-zA-Z][\w-]*)/.exec(rest)
  if (tagMatch) {
    if (el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false
    rest = rest.slice(tagMatch[0].length)
  }
  while (rest.length > 0) {
    if (rest[0] === '.') {
      const match = /^\.([\w-]+)/.exec(rest)
      if (!match) return false
      if (!el.classList.contains(match[1])) return false
      rest = rest.slice(match[0].length)
    } else if (rest[0] === '#') {
      const match = /^#([\w-]+)/.exec(rest)
      if (!match) return false
      if (el.id !== match[1]) return false
      rest = rest.slice(match[0].length)
    } else if (rest[0] === '[') {
      let close = -1
      let quote = ''
      for (let index = 1; index < rest.length; index += 1) {
        const ch = rest[index]
        if (quote) {
          if (ch === quote) quote = ''
          continue
        }
        if (ch === '"' || ch === "'") {
          quote = ch
          continue
        }
        if (ch === ']') {
          close = index
          break
        }
      }
      if (close < 0) return false
      const inner = rest.slice(1, close)
      const eq = inner.indexOf('=')
      if (eq < 0) {
        if (!el.hasAttribute(inner.trim())) return false
      } else {
        let name = inner.slice(0, eq).trim()
        let op = '='
        if (name.endsWith('^') || name.endsWith('$') || name.endsWith('*')) {
          op = `${name.slice(-1)}=`
          name = name.slice(0, -1).trim()
        }
        let value = inner.slice(eq + 1).trim()
        if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.slice(1, -1)
        }
        const actual = el.getAttribute(name)
        if (actual === null) return false
        const matchesValue =
          op === '^='
            ? actual.startsWith(value)
            : op === '$='
              ? actual.endsWith(value)
              : op === '*='
                ? actual.includes(value)
                : actual === value
        if (!matchesValue) return false
      }
      rest = rest.slice(close + 1)
    } else {
      return false
    }
  }
  return true
}

export function matchesComplex(node: MockChild, group: string): boolean {
  if (node.nodeType !== 1) return false
  const parts = splitSelectorChain(group)
  if (parts.length === 0) return false
  if (!matchesCompound(node, parts[parts.length - 1].compound)) return false
  if (parts.length === 1) return true
  let cursor: MockNode | null = (node as MockNode).parentElement
  for (let index = parts.length - 2; index >= 0; index -= 1) {
    let found = false
    while (cursor) {
      if (matchesCompound(cursor, parts[index].compound)) {
        found = true
        cursor = cursor.parentElement
        break
      }
      if (parts[index + 1].child) break
      cursor = cursor.parentElement
    }
    if (!found) return false
  }
  return true
}

export function matchesSelector(node: MockChild, selector: string): boolean {
  return splitSelectorGroups(selector).some((group) => matchesComplex(node, group))
}

export function collectElements(root: MockNode, selector: string): MockNode[] {
  const out: MockNode[] = []
  const walk = (node: MockNode): void => {
    for (const child of node.childNodes) {
      if (child.nodeType !== 1) continue
      const el = child as MockNode
      if (matchesSelector(el, selector)) out.push(el)
      walk(el)
    }
  }
  walk(root)
  return out
}

export function serializeNode(node: MockChild): string {
  if (node.nodeType === 3) return escapeTextNode((node as MockTextNode).nodeValue)
  const el = node as MockNode
  const tag = el.tagName.toLowerCase()
  const attrs = Array.from(el.attributes)
    .map((attr) => ` ${attr.name}="${escapeAttrValue(attr.value)}"`)
    .join('')
  if (VOID_TAGS.has(tag)) return `<${tag}${attrs}>`
  return `<${tag}${attrs}>${el.childNodes.map((child) => serializeNode(child)).join('')}</${tag}>`
}

export function parseHtmlInto(parent: MockNode, html: string): void {
  const stack: MockNode[] = [parent]
  const appendChildTo = (node: MockChild): void => {
    stack[stack.length - 1].appendChild(node as MockNode)
  }
  const appendText = (text: string): void => {
    if (!text) return
    stack[stack.length - 1].appendChild(new MockTextNode(decodeEntities(text)))
  }
  const len = html.length
  let i = 0
  while (i < len) {
    const lt = html.indexOf('<', i)
    if (lt < 0) {
      appendText(html.slice(i))
      break
    }
    if (lt > i) appendText(html.slice(i, lt))
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4)
      i = end < 0 ? len : end + 3
      continue
    }
    if (html.startsWith('</', lt)) {
      const closeEnd = html.indexOf('>', lt + 2)
      const tag = html.slice(lt + 2, closeEnd < 0 ? len : closeEnd).trim().toLowerCase()
      for (let k = stack.length - 1; k >= 1; k -= 1) {
        if (stack[k].tagName.toLowerCase() === tag) {
          stack.length = k
          break
        }
      }
      i = closeEnd < 0 ? len : closeEnd + 1
      continue
    }
    if (html[lt + 1] === '!') {
      const end = html.indexOf('>', lt + 2)
      i = end < 0 ? len : end + 1
      continue
    }
    let j = lt + 1
    let name = ''
    while (j < len && /[a-zA-Z0-9:_-]/.test(html[j])) {
      name += html[j]
      j += 1
    }
    if (!name) {
      appendText('<')
      i = lt + 1
      continue
    }
    const node = new MockNode(name, parent.ownerDocument as MockDocument)
    let selfClosing = false
    while (j < len) {
      while (j < len && /\s/.test(html[j])) j += 1
      if (html[j] === '>') {
        j += 1
        break
      }
      if (html[j] === '/' && html[j + 1] === '>') {
        selfClosing = true
        j += 2
        break
      }
      if (html[j] === '/') {
        j += 1
        continue
      }
      let attrName = ''
      while (j < len && !/[\s=/>]/.test(html[j])) {
        attrName += html[j]
        j += 1
      }
      while (j < len && /\s/.test(html[j])) j += 1
      let value = ''
      if (html[j] === '=') {
        j += 1
        while (j < len && /\s/.test(html[j])) j += 1
        const quote = html[j]
        if (quote === '"' || quote === "'") {
          j += 1
          const endQuote = html.indexOf(quote, j)
          if (endQuote < 0) {
            value = html.slice(j)
            j = len
          } else {
            value = html.slice(j, endQuote)
            j = endQuote + 1
          }
        } else {
          const startValue = j
          while (j < len && !/[\s>]/.test(html[j])) j += 1
          value = html.slice(startValue, j)
        }
      }
      if (attrName) node.setAttribute(attrName, decodeEntities(value))
    }
    appendChildTo(node)
    if (!selfClosing && !VOID_TAGS.has(name.toLowerCase())) stack.push(node)
    i = j
  }
}

export class MockTextNode {
  nodeType = 3
  nodeValue: string
  parentNode: MockNode | null = null

  constructor(value: string) {
    this.nodeValue = value
  }

  get parentElement(): MockNode | null {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null
  }

  get nextSibling(): MockChild | null {
    if (!this.parentNode) return null
    const siblings = this.parentNode.childNodes
    const index = siblings.indexOf(this)
    return index >= 0 && index + 1 < siblings.length ? siblings[index + 1] : null
  }

  get previousSibling(): MockChild | null {
    if (!this.parentNode) return null
    const siblings = this.parentNode.childNodes
    const index = siblings.indexOf(this)
    return index > 0 ? siblings[index - 1] : null
  }

  get textContent(): string {
    return this.nodeValue
  }

  set textContent(value: string) {
    this.nodeValue = String(value ?? '')
  }

  cloneNode(): MockTextNode {
    return new MockTextNode(this.nodeValue)
  }

  remove(): void {
    if (this.parentNode) this.parentNode.removeChild(this)
  }
}

export class MockNode {
  nodeType = 1
  ownerDocument: MockDocument
  private _tag: string
  private _attrs = new Map<string, string>()
  private _childNodes: MockChild[] = []
  private _listeners = new Map<string, MockListener[]>()
  parentNode: MockNode | null = null
  style: { setProperty: (name: string, value: string) => void } = {
    setProperty: () => undefined
  }
  value = ''
  private _datasetProxy: Record<string, string> | null = null

  constructor(tag: string, doc: MockDocument) {
    this._tag = tag.toLowerCase()
    this.ownerDocument = doc
  }

  get tagName(): string {
    return this._tag.toUpperCase()
  }

  get attributes(): Array<{ name: string; value: string }> {
    return Array.from(this._attrs, ([name, value]) => ({ name, value }))
  }

  get id(): string {
    return this._attrs.get('id') ?? ''
  }

  set id(value: string) {
    this._attrs.set('id', String(value ?? ''))
  }

  get className(): string {
    return this._attrs.get('class') ?? ''
  }

  set className(value: string) {
    if (value) this._attrs.set('class', String(value))
    else this._attrs.delete('class')
  }

  get title(): string {
    return this._attrs.get('title') ?? ''
  }

  set title(value: string) {
    this._attrs.set('title', String(value ?? ''))
  }

  get hidden(): boolean {
    return this._attrs.has('hidden')
  }

  set hidden(value: boolean) {
    if (value) this._attrs.set('hidden', '')
    else this._attrs.delete('hidden')
  }

  get disabled(): boolean {
    return this._attrs.has('disabled')
  }

  set disabled(value: boolean) {
    if (value) this._attrs.set('disabled', '')
    else this._attrs.delete('disabled')
  }

  get classList() {
    const tokens = (): string[] => this.className.split(/\s+/).filter(Boolean)
    const write = (items: string[]): void => {
      if (items.length > 0) this._attrs.set('class', items.join(' '))
      else this._attrs.delete('class')
    }
    return {
      contains: (token: string) => tokens().includes(token),
      add: (token: string) => {
        const items = tokens()
        if (!items.includes(token)) write([...items, token])
      },
      remove: (token: string) => write(tokens().filter((item) => item !== token)),
      toggle: (token: string, force?: boolean) => {
        const has = tokens().includes(token)
        const next = force === undefined ? !has : Boolean(force)
        if (next && !has) write([...tokens(), token])
        if (!next && has) write(tokens().filter((item) => item !== token))
        return next
      }
    }
  }

  get dataset(): Record<string, string> {
    if (!this._datasetProxy) {
      const self = this
      this._datasetProxy = new Proxy({} as Record<string, string>, {
        get: (_target, prop) => {
          if (typeof prop !== 'string') return undefined
          return self._attrs.get(`data-${camelToKebab(prop)}`)
        },
        set: (_target, prop, value) => {
          if (typeof prop === 'string') {
            self._attrs.set(`data-${camelToKebab(prop)}`, String(value))
          }
          return true
        },
        deleteProperty: (_target, prop) => {
          if (typeof prop === 'string') self._attrs.delete(`data-${camelToKebab(prop)}`)
          return true
        },
        has: (_target, prop) =>
          typeof prop === 'string' && self._attrs.has(`data-${camelToKebab(prop)}`),
        ownKeys: () =>
          Array.from(self._attrs.keys())
            .filter((key) => key.startsWith('data-'))
            .map((key) => kebabToCamel(key.slice(5))),
        getOwnPropertyDescriptor: (_target, prop) => {
          if (typeof prop !== 'string') return undefined
          const value = self._attrs.get(`data-${camelToKebab(prop)}`)
          return value === undefined ? undefined : { configurable: true, enumerable: true, value }
        }
      })
    }
    return this._datasetProxy
  }

  get childNodes(): MockChild[] {
    return this._childNodes
  }

  get children(): MockNode[] {
    return this._childNodes.filter((child): child is MockNode => child.nodeType === 1)
  }

  get firstChild(): MockChild | null {
    return this._childNodes[0] ?? null
  }

  get lastChild(): MockChild | null {
    return this._childNodes[this._childNodes.length - 1] ?? null
  }

  get firstElementChild(): MockNode | null {
    return this.children[0] ?? null
  }

  get parentElement(): MockNode | null {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null
  }

  get nextSibling(): MockChild | null {
    if (!this.parentNode) return null
    const siblings = this.parentNode._childNodes
    const index = siblings.indexOf(this)
    return index >= 0 && index + 1 < siblings.length ? siblings[index + 1] : null
  }

  get previousSibling(): MockChild | null {
    if (!this.parentNode) return null
    const siblings = this.parentNode._childNodes
    const index = siblings.indexOf(this)
    return index > 0 ? siblings[index - 1] : null
  }

  get textContent(): string {
    return this._childNodes
      .map((child) => (child.nodeType === 3 ? (child as MockTextNode).nodeValue : child.textContent))
      .join('')
  }

  set textContent(value: string) {
    for (const child of this._childNodes) child.parentNode = null
    this._childNodes = []
    if (value) {
      const text = new MockTextNode(String(value))
      text.parentNode = this
      this._childNodes.push(text)
    }
  }

  get innerHTML(): string {
    return this._childNodes.map((child) => serializeNode(child)).join('')
  }

  set innerHTML(value: string) {
    for (const child of this._childNodes) child.parentNode = null
    this._childNodes = []
    if (value) parseHtmlInto(this, String(value))
  }

  getAttribute(name: string): string | null {
    return this._attrs.get(name) ?? null
  }

  setAttribute(name: string, value: string): void {
    this._attrs.set(name, String(value))
  }

  removeAttribute(name: string): void {
    this._attrs.delete(name)
  }

  hasAttribute(name: string): boolean {
    return this._attrs.has(name)
  }

  appendChild<T extends MockChild>(node: T): T {
    if (node.parentNode) node.parentNode.removeChild(node)
    node.parentNode = this
    this._childNodes.push(node)
    return node
  }

  insertBefore<T extends MockChild>(node: T, ref: MockChild | null): T {
    if (node.parentNode) node.parentNode.removeChild(node)
    if (!ref) return this.appendChild(node)
    const index = this._childNodes.indexOf(ref)
    node.parentNode = this
    if (index < 0) this._childNodes.push(node)
    else this._childNodes.splice(index, 0, node)
    return node
  }

  removeChild<T extends MockChild>(node: T): T {
    const index = this._childNodes.indexOf(node)
    if (index >= 0) this._childNodes.splice(index, 1)
    node.parentNode = null
    return node
  }

  insertAdjacentElement(position: string, node: MockNode): MockNode | null {
    if (!this.parentNode) return null
    if (position === 'afterend') this.parentNode.insertBefore(node, this.nextSibling)
    else if (position === 'beforebegin') this.parentNode.insertBefore(node, this)
    else if (position === 'afterbegin') this.insertBefore(node, this.firstChild)
    else if (position === 'beforeend') this.appendChild(node)
    return node
  }

  cloneNode(deep = false): MockNode {
    const copy = new MockNode(this._tag, this.ownerDocument)
    for (const [name, value] of this._attrs) copy.setAttribute(name, value)
    if (deep) {
      for (const child of this._childNodes) {
        const cloned =
          child.nodeType === 3
            ? (child as MockTextNode).cloneNode()
            : (child as MockNode).cloneNode(true)
        copy.appendChild(cloned)
      }
    }
    return copy
  }

  remove(): void {
    if (this.parentNode) this.parentNode.removeChild(this)
  }

  contains(node: MockNode | null): boolean {
    let cursor: MockNode | null = node
    while (cursor) {
      if (cursor === this) return true
      cursor = cursor.parentNode
    }
    return false
  }

  matches(selector: string): boolean {
    return matchesSelector(this, selector)
  }

  closest(selector: string): MockNode | null {
    let cursor: MockNode | null = this
    while (cursor) {
      if (matchesSelector(cursor, selector)) return cursor
      cursor = cursor.parentElement
    }
    return null
  }

  querySelector(selector: string): MockNode | null {
    return collectElements(this, selector)[0] ?? null
  }

  querySelectorAll(selector: string): MockNode[] {
    return collectElements(this, selector)
  }

  addEventListener(type: string, listener: MockListener): void {
    const list = this._listeners.get(type) ?? []
    list.push(listener)
    this._listeners.set(type, list)
  }

  removeEventListener(type: string, listener: MockListener): void {
    const list = this._listeners.get(type)
    if (!list) return
    this._listeners.set(
      type,
      list.filter((candidate) => candidate !== listener)
    )
  }

  dispatch(type: string, event: any): void {
    for (const listener of [...(this._listeners.get(type) ?? [])]) listener(event)
  }

  focus(): void {
    return undefined
  }
}

export class MockDocument {
  hidden = true
  activeElement: MockNode | null = null
  documentElement = { style: { setProperty: () => undefined } }
  body: MockNode
  private elements = new Map<string, MockNode>()
  private listeners = new Map<string, MockListener[]>()

  constructor() {
    this.body = new MockNode('body', this)
  }

  register(id: string, element: MockNode): void {
    this.elements.set(id, element)
    element.setAttribute('id', id)
  }

  createElement(tag: string): MockNode {
    return new MockNode(tag, this)
  }

  createTextNode(text: string): MockTextNode {
    return new MockTextNode(text)
  }

  getElementById(id: string): MockNode | null {
    return this.elements.get(id) ?? null
  }

  addEventListener(type: string, listener: MockListener): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, listener: MockListener): void {
    const list = this.listeners.get(type)
    if (!list) return
    this.listeners.set(
      type,
      list.filter((candidate) => candidate !== listener)
    )
  }

  dispatch(type: string, event: any): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event)
  }

  getSelection(): null {
    return null
  }

  execCommand(): boolean {
    return false
  }
}
