import { assert, test } from 'orca/testing'
import { copyFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadScenarios } from '../scripts/ui-audit-fixtures.mjs'
import {
  BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS,
  getClickProbes,
  getRoundDetailProbes
} from '../scripts/ui-audit-checks.mjs'
import { formatBrasiliaDateTime } from './data/view-helpers'
import type {
  BotNode,
  FlowEdge,
  RecentNonHomeChat,
  SessionTaskChecklist,
  TaskChecklistStepStatus,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
} from './types'

const NOW = Date.now() + 3_600_000
const HOUR = 3_600_000
const HOME_CAP = 1_048_576
const HOME_CONTEXT = 53_200

type MockListener = (event: any) => void
type MockChild = MockNode | MockTextNode

const VOID_TAGS = new Set([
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

function camelToKebab(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

function kebabToCamel(value: string): string {
  return value.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
}

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
}

function escapeTextNode(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeAttrValue(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function splitSelectorGroups(selector: string): string[] {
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

function splitSelectorChain(group: string): Array<{ compound: string; child: boolean }> {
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

function matchesCompound(node: MockChild, compound: string): boolean {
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

function matchesComplex(node: MockChild, group: string): boolean {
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

function matchesSelector(node: MockChild, selector: string): boolean {
  return splitSelectorGroups(selector).some((group) => matchesComplex(node, group))
}

function collectElements(root: MockNode, selector: string): MockNode[] {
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

function serializeNode(node: MockChild): string {
  if (node.nodeType === 3) return escapeTextNode((node as MockTextNode).nodeValue)
  const el = node as MockNode
  const tag = el.tagName.toLowerCase()
  const attrs = Array.from(el.attributes)
    .map((attr) => ` ${attr.name}="${escapeAttrValue(attr.value)}"`)
    .join('')
  if (VOID_TAGS.has(tag)) return `<${tag}${attrs}>`
  return `<${tag}${attrs}>${el.childNodes.map((child) => serializeNode(child)).join('')}</${tag}>`
}

function parseHtmlInto(parent: MockNode, html: string): void {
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

class MockTextNode {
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

class MockNode {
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

class MockDocument {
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

function brt(ms: number): string {
  return formatBrasiliaDateTime(ms)
}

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

function roundsSeries(
  total: number,
  lastContext: number,
  lastAtMs: number,
  missCount = 0,
  extra: Partial<TokenRoundSeries> = {}
): TokenRoundSeries {
  return {
    rounds: [
      {
        atMs: lastAtMs - 30_000,
        input: Math.round(lastContext * 0.1),
        cacheRead: Math.round(lastContext * 0.9),
        cacheWrite: 0,
        context: lastContext,
        output: 100
      },
      {
        atMs: lastAtMs,
        input: 2_000,
        cacheRead: Math.max(0, lastContext - 2_000),
        cacheWrite: 0,
        context: lastContext,
        output: 150
      }
    ],
    total,
    medianContext: Math.max(0, lastContext - 1_000),
    peakContext: lastContext,
    peakRound: total,
    lastContext,
    missCount,
    ...extra
  }
}

function cleanSeries(clearedAtMs?: number): TokenRoundSeries {
  return {
    rounds: [],
    total: 0,
    medianContext: 0,
    peakContext: 0,
    peakRound: 0,
    lastContext: 0,
    missCount: 0,
    clean: true,
    ...(clearedAtMs !== undefined ? { contextBoundary: true, clearedAtMs } : {})
  }
}

function homeRef(sessionId: string, lastActivityAtMs: number) {
  return {
    sessionId,
    title: 'Home',
    isHome: true,
    lastActivityAt: brt(lastActivityAtMs),
    lastActivityAtMs,
    hasLocalTelemetry: true
  }
}

function taskChecklist(done: number, total: number): SessionTaskChecklist {
  const steps = Array.from({ length: total }, (_, index) => ({
    title: `Etapa ${index + 1}`,
    status: (index < done
      ? 'done'
      : index === done
        ? 'in_progress'
        : 'pending') as TaskChecklistStepStatus
  }))
  return {
    done,
    total,
    currentTitle: done < total ? `Etapa ${done + 1}` : undefined,
    steps
  }
}

function makeBot(overrides: Partial<BotNode> & { id: string; name: string }): BotNode {
  return {
    folder: overrides.id,
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode',
    rawAgent: 'opencode',
    liveProvider: 'opencode',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#1f6feb',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local',
    ...overrides
  }
}

function worker(
  dispatchId: string,
  overrides: Partial<WorkerExecution> & { parentBotId: string; parentBotName: string }
): WorkerExecution {
  return {
    dispatchId,
    taskId: `task-${dispatchId}`,
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: `ws-${dispatchId}`,
    workspaceLabel: `ws-${dispatchId}`,
    state: 'working',
    startedAtMs: NOW - 65_000,
    kind: 'worker',
    title: `Worker ${dispatchId}`,
    fullTitle: `Worker ${dispatchId}`,
    ...overrides
  }
}

function homeSession(
  botId: string,
  botName: string,
  overrides: Partial<WorkerExecution> = {}
): WorkerExecution {
  return worker(`session:${botId}:home`, {
    parentBotId: botId,
    parentBotName: botName,
    kind: 'session',
    chatId: `chat-home-${botId}`,
    homeChat: true,
    title: 'Home',
    fullTitle: 'Home',
    startedAtMs: NOW - 60_000,
    stateStartedAtMs: NOW - 60_000,
    ...overrides
  })
}

function recentChat(overrides: Partial<RecentNonHomeChat> = {}): RecentNonHomeChat {
  return {
    sessionId: 'chat-recent',
    chatId: 'chat-recent',
    title: 'Chat antigo',
    hostId: 'local',
    contextTokens: 20_000,
    contextLimit: 200_000,
    contextPct: 10,
    roundsCount: 2,
    activityAtMs: NOW - 16 * HOUR,
    lastActivityAtMs: NOW - 16 * HOUR,
    activityAt: brt(NOW - 16 * HOUR),
    isActive: false,
    status: 'recent',
    ...overrides
  }
}

function makeSnapshot(
  bots: BotNode[],
  options: {
    items?: TaskFlowItem[]
    edges?: FlowEdge[]
    revision?: number
    language?: 'pt-BR' | 'en'
  } = {}
): TelemetrySnapshot {
  return {
    generatedAtMs: NOW,
    revision: options.revision ?? 1,
    ...(options.language ? { language: options.language } : {}),
    bots,
    sessionBots: {},
    items: options.items ?? [],
    edges: options.edges ?? [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function edge(overrides: Partial<FlowEdge> & { id: string }): FlowEdge {
  return {
    fromBotId: 'bot-lead',
    toBotId: 'bot-dev',
    kind: 'handoff',
    active: true,
    label: 'Autor',
    ...overrides
  }
}

function item160(overrides: Partial<TaskFlowItem> = {}): TaskFlowItem {
  return {
    number: 160,
    title: 'Card do bot: visibilidade e recolhimento',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Team lead',
    currentStage: 'autor',
    nextStepLabel: 'Worker executando',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: NOW - 10_000,
    createdAtMs: NOW - 10_000,
    assigneeBotName: 'Orca-Dev',
    ...overrides
  }
}

function idleZeroBot(id = 'bot-idle-zero', name = 'Bot Ocioso Zero'): BotNode {
  const home = homeRef(`chat-home-${id}`, NOW - 15 * HOUR)
  return makeBot({
    id,
    name,
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: home,
    latestChat: home,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: cleanSeries(NOW - HOUR),
    chatTokens: tokens({ input: 1_000, output: 120, cacheRead: 2_400 }),
    modelContextLimit: HOME_CAP,
    lastActivityAtMs: NOW - 15 * HOUR,
    lastActivityAt: brt(NOW - 15 * HOUR)
  })
}

function home501Rounds(missCount = 3, lastAtMs = NOW - 15 * HOUR): TokenRoundSeries {
  return roundsSeries(13, HOME_CONTEXT, lastAtMs, missCount)
}

function home501Bot(
  id: string,
  name: string,
  overrides: Partial<BotNode> = {}
): BotNode {
  const home = homeRef(`chat-home-${id}`, NOW - 15 * HOUR)
  return makeBot({
    id,
    name,
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: home,
    latestChat: home,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatTokens: tokens({ input: 3_000, output: 600, cacheRead: 8_000 }),
    chatRounds: home501Rounds(3),
    modelContextLimit: HOME_CAP,
    lastActivityAtMs: NOW - 15 * HOUR,
    lastActivityAt: brt(NOW - 15 * HOUR),
    ...overrides
  })
}

type PanelDom = ReturnType<typeof createDom>

function assertNoLegacyArtifacts(container: MockNode, scope: string): void {
  const html = container.innerHTML
  const text = container.textContent
  assert.equal(html.includes('Home limpa'), false, `${scope}: Home limpa não deve existir`)
  assert.equal(html.includes('Clean Home'), false, `${scope}: Clean Home não deve existir`)
  assert.equal(html.includes('bot-clean-home'), false, `${scope}: bot-clean-home não deve existir`)
  assert.equal(html.includes('pós-/clear'), false, `${scope}: tooltip pós-/clear não deve existir`)
  assert.equal(html.includes('after /clear'), false, `${scope}: after /clear não deve existir`)
  assert.equal(html.includes('Exportar MD'), false, `${scope}: Exportar MD não deve existir`)
  assert.equal(html.includes('Exportar dossiê'), false, `${scope}: Exportar dossiê não deve existir`)
  assert.equal(html.includes('model-nonstandard'), false, `${scope}: sem alerta model-nonstandard`)
  assert.equal(html.includes('model-unspecified'), false, `${scope}: sem alerta model-unspecified`)
  assert.equal(html.includes('model is-warn'), false, `${scope}: sem alerta visual de modelo`)
  assert.equal(html.includes('thread-model is-warn'), false, `${scope}: sem alerta de modelo na thread`)
  assert.equal(text.includes('fora do padrão'), false, `${scope}: sem alerta textual de modelo`)
  assert.equal(/xeon/i.test(html), false, `${scope}: sem nome local hardcoded`)
}

function createDom(
  initialSnapshot: TelemetrySnapshot,
  options: { roundDetailsBySession?: Record<string, unknown> } = {}
) {
  const doc = new MockDocument()
  const root = new MockNode('div', doc)
  const drawer = new MockNode('div', doc)
  const backdrop = new MockNode('div', doc)
  drawer.hidden = true
  backdrop.hidden = true
  doc.register('root', root)
  doc.register('drawer', drawer)
  doc.register('drawer-backdrop', backdrop)
  const pluginListeners = new Map<string, MockListener[]>()
  const requests: Array<{ name: string; input: unknown }> = []
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { has: () => false, call: async () => undefined },
    plugin: {
      request: async (name?: string, input?: unknown) => {
        requests.push({ name: name ?? '', input })
        if (name === 'action:items-history') {
          return { ok: true, items: [], fetchedAtMs: Date.now(), cached: false }
        }
        if (name === 'rounds:details') {
          const inputRecord =
            input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
          const provider = inputRecord.provider === 'antigravity' ? 'antigravity' : 'opencode'
          const sessionId = typeof inputRecord.sessionId === 'string' ? inputRecord.sessionId : ''
          const roundIndex = Number.isFinite(Number(inputRecord.roundIndex))
            ? Math.max(0, Math.trunc(Number(inputRecord.roundIndex)))
            : 0
          const source = options.roundDetailsBySession?.[sessionId]
          return {
            ok: true,
            provider,
            sessionId,
            roundIndex,
            durationResolution: provider === 'antigravity' ? 'sec' : 'ms',
            tools: [],
            ...(source && typeof source === 'object' ? source : {})
          }
        }
        if (
          name === 'action:open-bot' ||
          name === 'action:open-workspace' ||
          name === 'action:item-insights'
        ) {
          return { ok: true }
        }
        return initialSnapshot
      },
      on: (type: string, listener: MockListener) => {
        const list = pluginListeners.get(type) ?? []
        list.push(listener)
        pluginListeners.set(type, list)
        return { dispose: () => undefined }
      }
    }
  }
  const windowListeners = new Map<string, MockListener[]>()
  const windowMock = {
    location: { search: '' },
    addEventListener: (type: string, listener: MockListener) => {
      const list = windowListeners.get(type) ?? []
      list.push(listener)
      windowListeners.set(type, list)
    },
    removeEventListener: (type: string, listener: MockListener) => {
      const list = windowListeners.get(type)
      if (!list) return
      windowListeners.set(
        type,
        list.filter((candidate) => candidate !== listener)
      )
    }
  }
  const storage = new Map<string, string>()
  const localStorageMock = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    },
    removeItem: (key: string) => {
      storage.delete(key)
    }
  }
  const bindings = ['document', 'window', 'orca', 'localStorage'] as const
  const previous = new Map<string, unknown>()
  for (const key of bindings) previous.set(key, (globalThis as Record<string, unknown>)[key])
  ;(globalThis as Record<string, unknown>).document = doc
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  ;(globalThis as Record<string, unknown>).localStorage = localStorageMock
  return {
    root,
    drawer,
    backdrop,
    document: doc,
    storage,
    requests,
    emitSnapshot: (next: TelemetrySnapshot) => {
      for (const listener of [...(pluginListeners.get('snapshot') ?? [])]) listener(next)
    },
    setVisibility: (state: 'hidden' | 'visible', fire = true) => {
      ;(doc as unknown as { visibilityState: string }).visibilityState = state
      doc.hidden = state === 'hidden'
      if (!fire) return
      doc.dispatch('visibilitychange', {})
    },
    emitPageHide: () => {
      for (const listener of [...(windowListeners.get('pagehide') ?? [])]) listener({})
    },
    dispose: () => {
      for (const key of bindings) {
        const value = previous.get(key)
        if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
        else (globalThis as Record<string, unknown>)[key] = value
      }
    }
  }
}

async function mountPanelFrame(dom: PanelDom, tag: string): Promise<void> {
  const dir = import.meta.dirname
  const copyName = `.panel-frame-visibility-${tag}-${process.pid}-${Date.now()}.ts`
  const copyPath = resolve(dir, copyName)
  copyFileSync(resolve(dir, 'panel-frame.ts'), copyPath)
  try {
    await import(`./${copyName}`)
  } finally {
    rmSync(copyPath, { force: true })
  }
  for (let turn = 0; turn < 20 && !dom.root.querySelector('.cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
}

function clickElement(dom: PanelDom, element: MockNode): void {
  const event = {
    target: element,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true
    },
    stopPropagation() {
      return undefined
    },
    stopImmediatePropagation() {
      return undefined
    }
  }
  dom.root.dispatch('click', event)
}

function clickSelector(dom: PanelDom, selector: string): MockNode {
  const element = dom.root.querySelector(selector)
  assert.ok(element, `elemento ${selector} deveria existir`)
  clickElement(dom, element!)
  return element!
}

function cardOf(dom: PanelDom, botId: string): MockNode {
  const card = dom.root.querySelector(`[data-bot-card="${botId}"]`)
  assert.ok(card, `card ${botId} deveria existir`)
  return card!
}

function pillTexts(card: MockNode, kind?: string): string[] {
  const selector = kind ? `[data-bot-activity-pill="${kind}"]` : '[data-bot-activity-pill]'
  return card.querySelectorAll(selector).map((pill) => pill.textContent)
}

function assertActivityTone(card: MockNode, expected: string): void {
  assert.equal(card.getAttribute('data-activity-tone'), expected)
  assert.ok(card.classList.contains(`bot-activity-${expected}`))
  const avatar = card.querySelector('.bot-avatar-hit')
  assert.ok(avatar)
  assert.equal(avatar!.getAttribute('data-activity-tone'), expected)
  assert.ok(avatar!.classList.contains(`bot-activity-${expected}`))
  const dot = card.querySelector('.bot-status-dot')
  assert.ok(dot)
  assert.equal(dot!.getAttribute('data-activity-tone'), expected)
  assert.ok(dot!.classList.contains(`bot-activity-${expected}`))
}

function baseIdleSnapshot(): TelemetrySnapshot {
  return makeSnapshot([idleZeroBot()])
}

test('Opção A base: bot ocioso tem ponto neutro, cabeçalho Home · há 15h (inativa), Home recolhida em 1 linha e zero workers/delegação', async () => {
  const dom = createDom(baseIdleSnapshot())
  try {
    await mountPanelFrame(dom, 'base-idle')
    const card = cardOf(dom, 'bot-idle-zero')
    assertActivityTone(card, 'idle')
    const head = card.querySelector('[data-bot-activity-head="bot-idle-zero"]')
    assert.ok(head)
    assert.ok(head!.querySelector('[data-bot-activity-idle="bot-idle-zero"]'))
    assert.equal(head!.textContent, 'Home · há 15h (inativa)')
    assert.equal(pillTexts(card).length, 0)
    const homeToggle = card.querySelector('[data-bot-home-collapse-toggle="bot-idle-zero"]')
    assert.ok(homeToggle)
    assert.equal(homeToggle!.textContent, '▸ Home (ociosa) · 0% · 0 / 1,05M')
    assert.equal(homeToggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(card.querySelector('[data-ctx-readout="bot-idle-zero"]'), null)
    assert.equal(card.querySelector('[data-ctx-ring="bot-idle-zero"]'), null)
    assert.equal(card.querySelectorAll('.bot-worker-lines').length, 0)
    assert.equal(card.querySelectorAll('.bot-worker-sub-line').length, 0)
    assert.equal(card.querySelectorAll('.bot-delegation-pill-slot').length, 0)
    assert.equal(card.querySelectorAll('.bot-delegation-dropdown-slot').length, 0)
    assert.equal(card.querySelectorAll('.bot-delegation-toggle').length, 0)
    assert.equal(card.querySelectorAll('[data-bot-home-collapse-toggle]').length, 1)
    assert.equal(card.querySelectorAll('[data-bot-recent-collapse-toggle]').length, 0)
    assertNoLegacyArtifacts(dom.root, 'ocioso 0%')

    clickElement(dom, homeToggle!)
    const expandedCard = cardOf(dom, 'bot-idle-zero')
    assert.equal(
      expandedCard.querySelector('[data-bot-home-collapse-toggle="bot-idle-zero"]')!.getAttribute('aria-expanded'),
      'true'
    )
    const readout = expandedCard.querySelector('[data-ctx-readout="bot-idle-zero"]')
    assert.ok(readout)
    assert.equal(readout!.textContent, 'Home · ctx 0 / 1,05M')
    const ring = expandedCard.querySelector('[data-ctx-ring="bot-idle-zero"]')
    assert.ok(ring)
    assert.equal(ring!.getAttribute('data-ctx-clean'), '1')
    assert.equal(ring!.getAttribute('data-ctx-tier'), 'green')
  } finally {
    dom.dispose()
  }
})

function tonesSnapshot(): TelemetrySnapshot {
  const toneWorkerHome = homeRef('chat-home-tone-worker', NOW - 4 * 60_000)
  const toneWorker = makeBot({
    id: 'bot-tone-worker',
    name: 'Bot Worker',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: toneWorkerHome,
    latestChat: toneWorkerHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: roundsSeries(4, 40_000, NOW - 5 * 60_000),
    modelContextLimit: 200_000,
    activeWorkers: [
      homeSession('bot-tone-worker', 'Bot Worker'),
      worker('ctx_tone_worker', {
        parentBotId: 'bot-tone-worker',
        parentBotName: 'Bot Worker',
        title: 'Worker tonal',
        creatorSessionId: 'chat-tone'
      })
    ],
    recentNonHomeChat: recentChat({
      sessionId: 'chat-tone',
      chatId: 'chat-tone',
      title: 'Chat tonal',
      contextPct: 12,
      roundsCount: 3,
      activityAtMs: NOW - 2 * 60_000,
      lastActivityAtMs: NOW - 2 * 60_000,
      activityAt: brt(NOW - 2 * 60_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    }),
    lastActivityAtMs: NOW - 30_000,
    lastActivityAt: brt(NOW - 30_000)
  })
  const toneChatHome = homeRef('chat-home-tone-chat', NOW - 15 * HOUR)
  const toneChat = makeBot({
    id: 'bot-tone-chat',
    name: 'Bot Chat',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: toneChatHome,
    latestChat: toneChatHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    recentNonHomeChat: recentChat({
      sessionId: 'chat-tone-only',
      chatId: 'chat-tone-only',
      title: 'Chat ativo',
      activityAtMs: NOW - 2 * 60_000,
      lastActivityAtMs: NOW - 2 * 60_000,
      activityAt: brt(NOW - 2 * 60_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    })
  })
  const toneHomeRef = homeRef('chat-home-tone-home', NOW - 60_000)
  const toneHome = home501Bot('bot-tone-home', 'Bot Home', {
    liveState: 'working',
    telemetryChat: toneHomeRef,
    latestChat: toneHomeRef,
    activeWorkers: [homeSession('bot-tone-home', 'Bot Home')]
  })
  const toneTwoWorkersHome = homeRef('chat-home-tone-two', NOW - 15 * HOUR)
  const toneTwoWorkers = home501Bot('bot-tone-two-workers', 'Bot Dois Workers', {
    liveState: 'working',
    telemetryChat: toneTwoWorkersHome,
    latestChat: toneTwoWorkersHome,
    activeWorkers: [
      worker('ctx_tone_two_a', {
        parentBotId: 'bot-tone-two-workers',
        parentBotName: 'Bot Dois Workers',
        title: 'Worker A'
      }),
      worker('ctx_tone_two_b', {
        parentBotId: 'bot-tone-two-workers',
        parentBotName: 'Bot Dois Workers',
        title: 'Worker B',
        startedAtMs: NOW - 35_000
      })
    ]
  })
  return makeSnapshot([toneWorker, toneChat, toneHome, toneTwoWorkers, idleZeroBot()])
}

test('Opção A base: prioridade estrita de tom no avatar/ponto (worker > chat > home > idle) e pílulas combináveis', async () => {
  const dom = createDom(tonesSnapshot())
  try {
    await mountPanelFrame(dom, 'base-tones')

    const toneWorker = cardOf(dom, 'bot-tone-worker')
    assertActivityTone(toneWorker, 'worker')
    assert.deepEqual(pillTexts(toneWorker), ['● Home ativa', '⚡ 1 worker ativo'])
    assert.equal(pillTexts(toneWorker, 'home').length, 1)
    assert.equal(pillTexts(toneWorker, 'worker').length, 1)
    assert.equal(pillTexts(toneWorker, 'chat').length, 0)
    assert.ok(toneWorker.querySelector('.pill.bot-activity-pill-worker.bot-activity-pill-pulse'))
    assert.equal(
      toneWorker.querySelector('[data-bot-activity-head="bot-tone-worker"]')!.textContent.includes('Home · há'),
      false
    )
    assert.equal(toneWorker.querySelectorAll('[data-bot-home-collapse-toggle]').length, 0)

    const toneChat = cardOf(dom, 'bot-tone-chat')
    assertActivityTone(toneChat, 'chat')
    assert.deepEqual(pillTexts(toneChat), ['● Novo chat ativo'])
    assert.equal(toneChat.querySelectorAll('[data-bot-home-collapse-toggle]').length, 1)
    assert.ok(
      toneChat
        .querySelector('[data-bot-home-collapse-toggle="bot-tone-chat"]')!
        .textContent.startsWith('▸ Home (ociosa)')
    )

    const toneHome = cardOf(dom, 'bot-tone-home')
    assertActivityTone(toneHome, 'home')
    assert.deepEqual(pillTexts(toneHome), ['● Home ativa'])
    assert.equal(toneHome.querySelectorAll('[data-bot-home-collapse-toggle]').length, 0)
    assert.ok(toneHome.querySelector('[data-ctx-readout="bot-tone-home"]')!.textContent.startsWith('Home · ctx '))

    const toneIdle = cardOf(dom, 'bot-idle-zero')
    assertActivityTone(toneIdle, 'idle')
    assert.equal(pillTexts(toneIdle).length, 0)

    const twoWorkers = cardOf(dom, 'bot-tone-two-workers')
    assertActivityTone(twoWorkers, 'worker')
    assert.deepEqual(pillTexts(twoWorkers), ['⚡ 2 workers ativos'])
    const activeWorkerThreads = twoWorkers.querySelectorAll('.thread.is-worker-active.st-worker-active')
    assert.equal(activeWorkerThreads.length, 2)
    assert.equal(twoWorkers.querySelectorAll('.bot-worker-sub-line').length, 0)
    assert.equal(twoWorkers.querySelectorAll('.bot-worker-lines').length, 0)
    for (const thread of activeWorkerThreads) {
      assert.match(thread.querySelector('.bot-worker-sub-tag')!.textContent, /^⚡ WORKER #\d+$/)
      assert.equal(thread.querySelectorAll('.bot-worker-sub-tag').length, 1)
      assert.equal(thread.querySelector('.thread-worker-name')!.textContent.includes('⚙ Worker'), false)
      assert.ok(thread.querySelector('.thread-state.st-worker-active'))
      assert.match(thread.querySelector('.thread-state')!.textContent, /^● rodando/)
      assert.equal(thread.textContent.includes('Executando'), false)
    }
    assert.equal(twoWorkers.querySelectorAll('[data-bot-home-collapse-toggle]').length, 1)
  } finally {
    dom.dispose()
  }
})

function chatAndWorkerSnapshot(): TelemetrySnapshot {
  const chatHome = homeRef('chat-home-active-blue', NOW - 15 * HOUR)
  const activeChatBot = makeBot({
    id: 'bot-active-chat',
    name: 'Bot Chat Azul',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: chatHome,
    latestChat: chatHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    recentNonHomeChat: recentChat({
      sessionId: 'chat-blue',
      chatId: 'chat-blue',
      title: 'Chat azul ativo',
      contextPct: 18,
      roundsCount: 4,
      activityAtMs: NOW - 2 * 60_000,
      lastActivityAtMs: NOW - 2 * 60_000,
      activityAt: brt(NOW - 2 * 60_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    })
  })
  const posHome = homeRef('chat-home-pos', NOW - 15 * HOUR)
  const positionsBot = makeBot({
    id: 'bot-worker-positions',
    name: 'Bot Posições',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: posHome,
    latestChat: posHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    activeWorkers: [
      worker('ctx_pos_linked', {
        parentBotId: 'bot-worker-positions',
        parentBotName: 'Bot Posições',
        title: 'Worker vinculado',
        creatorSessionId: 'chat-pos',
        rounds: roundsSeries(2, 50_000, NOW - 30_000),
        modelContextLimit: 200_000
      }),
      worker('ctx_pos_unlinked', {
        parentBotId: 'bot-worker-positions',
        parentBotName: 'Bot Posições',
        title: 'Worker solto'
      })
    ],
    homeTasks: taskChecklist(2, 7),
    recentNonHomeChat: recentChat({
      sessionId: 'chat-pos',
      chatId: 'chat-pos',
      title: 'Chat vinculado',
      isActive: true,
      isRunning: true,
      status: 'active',
      activityAtMs: NOW - 2 * 60_000,
      lastActivityAtMs: NOW - 2 * 60_000,
      activityAt: brt(NOW - 2 * 60_000)
    })
  })
  const linkedInactiveHome = homeRef('chat-home-linked-inactive', NOW - 15 * HOUR)
  const linkedInactive = makeBot({
    id: 'bot-linked-inactive-chat',
    name: 'Bot Chat Inativo Vinculado',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: linkedInactiveHome,
    latestChat: linkedInactiveHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    activeWorkers: [
      worker('ctx_linked_inactive', {
        parentBotId: 'bot-linked-inactive-chat',
        parentBotName: 'Bot Chat Inativo Vinculado',
        title: 'Worker do chat inativo',
        creatorSessionId: 'chat-linked-inactive'
      })
    ],
    recentNonHomeChat: recentChat({
      sessionId: 'chat-linked-inactive',
      chatId: 'chat-linked-inactive',
      title: 'Chat inativo vinculado',
      isActive: false,
      isRunning: false,
      status: 'recent',
      activityAtMs: NOW - 16 * HOUR,
      lastActivityAtMs: NOW - 16 * HOUR,
      activityAt: brt(NOW - 16 * HOUR)
    })
  })
  return makeSnapshot([activeChatBot, positionsBot, linkedInactive])
}

test('Opção A base: chat filho ativo em azul, ocioso recolhido e sub-linhas ⚡ WORKER (%, status e posição)', async () => {
  const dom = createDom(chatAndWorkerSnapshot())
  try {
    await mountPanelFrame(dom, 'base-chat-worker')

    const activeChat = cardOf(dom, 'bot-active-chat')
    assertActivityTone(activeChat, 'chat')
    const activeSlot = activeChat.querySelector('[data-recent-chat-slot="bot-active-chat"]')
    assert.ok(activeSlot)
    const activeRow = activeSlot!.querySelector('.bot-secondary-chat-row')
    assert.ok(activeRow)
    assert.ok(activeRow!.classList.contains('is-chat-active'))
    const activeState = activeRow!.querySelector('.bot-secondary-chat-state')
    assert.ok(activeState)
    assert.ok(activeState!.classList.contains('is-chat-active'))
    assert.equal(activeState!.textContent, '· há 2m')
    assert.equal(activeState!.textContent.includes('○'), false)
    assert.equal(activeRow!.getAttribute('data-chat-kind'), 'chat')
    assert.equal(activeRow!.querySelector('.bot-secondary-chat-tag')!.textContent, 'Chat')
    assert.equal(activeRow!.querySelector('.bot-secondary-chat-title')!.textContent, 'Chat azul ativo')
    assert.equal(activeRow!.querySelector('.bot-secondary-chat-meta')!.textContent, 'ctx 18% · 4r')
    assert.ok(activeRow!.querySelector('button.bot-secondary-chat-link[data-open-bot="bot-active-chat"]'))
    assert.equal(activeChat.querySelectorAll('.bot-recent-collapse').length, 0)
    assert.ok(activeChat.querySelector('[data-bot-home-collapse-toggle="bot-active-chat"]'))

    const positions = cardOf(dom, 'bot-worker-positions')
    assertActivityTone(positions, 'worker')
    assert.equal(positions.querySelectorAll('.bot-worker-lines').length, 0)
    assert.equal(positions.querySelectorAll('.bot-worker-sub-line').length, 0)
    const activeThreads = positions.querySelectorAll('.thread.is-worker-active.st-worker-active')
    assert.equal(activeThreads.length, 2)
    assert.ok(activeThreads[0].classList.contains('is-worker-linked'))
    assert.equal(activeThreads[1].classList.contains('is-worker-linked'), false)
    assert.match(activeThreads[0].querySelector('.bot-worker-sub-tag')!.textContent, /^⚡ WORKER #\d+$/)
    assert.ok(activeThreads[0].querySelector('.thread-state.st-worker-active'))
    assert.match(activeThreads[0].querySelector('.thread-state')!.textContent, /^● rodando · 1m/)
    assert.equal(activeThreads[0].textContent.includes('Executando'), false)
    assert.equal(activeThreads[0].querySelectorAll('.bot-worker-sub-tag').length, 1)
    assert.match(activeThreads[1].querySelector('.bot-worker-sub-tag')!.textContent, /^⚡ WORKER #\d+$/)
    assert.match(activeThreads[1].querySelector('.thread-state')!.textContent, /^● rodando · 1m/)
    assert.equal(activeThreads[1].textContent.includes('Executando'), false)
    assert.equal(activeThreads[1].querySelectorAll('.bot-worker-sub-tag').length, 1)
    const html = positions.innerHTML
    const threadsPos = html.indexOf('class="threads"')
    const recentSlotPos = html.indexOf('data-recent-chat-slot="bot-worker-positions"')
    const tasksPos = html.indexOf('data-task-checklist-slot="bot-home:bot-worker-positions"')
    assert.ok(threadsPos >= 0 && threadsPos < recentSlotPos, 'threads unificadas vêm antes do chat vinculado')
    assert.ok(recentSlotPos < tasksPos, 'Tarefas permanece após o chat vinculado')
    assert.equal(html.includes('data-bot-worker-lines'), false)
    assert.ok(
      positions
        .querySelector('[data-task-checklist-slot="bot-home:bot-worker-positions"]')!
        .textContent.includes('2/7')
    )
    assert.equal(positions.querySelectorAll('[data-bot-recent-collapse-toggle]').length, 0)

    const linkedInactive = cardOf(dom, 'bot-linked-inactive-chat')
    const mainSlot = linkedInactive.querySelector('[data-recent-chat-slot="bot-linked-inactive-chat"]')
    assert.ok(mainSlot)
    const inactiveRow = mainSlot!.querySelector('.bot-secondary-chat-row')
    assert.ok(inactiveRow, 'chat inativo com worker vinculado não deve recolher')
    assert.equal(inactiveRow!.querySelector('.bot-secondary-chat-state')!.textContent, '· há 16h')
    assert.equal(linkedInactive.querySelectorAll('[data-bot-recent-collapse-toggle]').length, 0)
    const linkedOnly = linkedInactive.querySelector('.thread.is-worker-active.is-worker-linked')
    assert.ok(linkedOnly)
    assert.equal(linkedInactive.querySelectorAll('.bot-worker-lines').length, 0)
    assert.equal(linkedInactive.querySelectorAll('.bot-worker-sub-line').length, 0)
  } finally {
    dom.dispose()
  }
})

function recentCollapseSnapshot(): TelemetrySnapshot {
  const collapseBot = home501Bot('bot-recent-collapse', 'Bot Recente', {
    recentNonHomeChat: recentChat({
      sessionId: 'chat-recent',
      chatId: 'chat-recent',
      title: 'Revisar fila',
      tasks: taskChecklist(5, 5)
    })
  })
  const pendingBot = home501Bot('bot-pending-tasks', 'Bot Pendente', {
    liveState: 'working',
    activeWorkers: [
      worker('ctx_pending', {
        parentBotId: 'bot-pending-tasks',
        parentBotName: 'Bot Pendente',
        title: 'Worker pendente'
      })
    ],
    homeTasks: taskChecklist(2, 7)
  })
  return makeSnapshot([collapseBot, pendingBot])
}

test('Melhoria 1: chat inativo + Tarefas 5/5 recolhem em ▸ Recente, expandem com avatar/link e barra funcional; 2/7 ficam na superfície', async () => {
  const dom = createDom(recentCollapseSnapshot())
  try {
    await mountPanelFrame(dom, 'recent-collapse')

    const collapseBot = cardOf(dom, 'bot-recent-collapse')
    const toggle = collapseBot.querySelector('[data-bot-recent-collapse-toggle="bot-recent-collapse"]')
    assert.ok(toggle)
    assert.equal(toggle!.textContent, '▸ Recente: Revisar fila · Há 16h · 5/5')
    assert.equal(toggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(collapseBot.querySelector('[data-recent-chat-slot="bot-recent-collapse"]')!.childNodes.length, 0)
    assert.equal(collapseBot.querySelector('[data-task-checklist-slot="bot-chat:chat-recent"]'), null)
    assert.equal(collapseBot.querySelectorAll('.task-checklist-card').length, 0)
    assert.equal(collapseBot.querySelectorAll('[data-task-checklist-surface="recent"]').length, 0)
    assert.equal(collapseBot.querySelector('.bot-recent-collapse-body'), null)

    clickElement(dom, toggle!)
    const expandedCard = cardOf(dom, 'bot-recent-collapse')
    const expandedToggle = expandedCard.querySelector(
      '[data-bot-recent-collapse-toggle="bot-recent-collapse"]'
    )
    assert.ok(expandedToggle)
    assert.equal(expandedToggle!.textContent, '▾ Recente: Revisar fila · Há 16h · 5/5')
    assert.equal(expandedToggle!.getAttribute('aria-expanded'), 'true')
    const body = expandedCard.querySelector('.bot-recent-collapse-body')
    assert.ok(body)
    const row = body!.querySelector('.bot-secondary-chat-row')
    assert.ok(row)
    const link = row!.querySelector('button.bot-secondary-chat-link')
    assert.ok(link)
    assert.equal(link!.getAttribute('data-open-bot'), 'bot-recent-collapse')
    assert.equal(link!.getAttribute('data-chat-id'), 'chat-recent')
    assert.equal(link!.getAttribute('data-open-recent-chat'), 'chat-recent')
    assert.ok(row!.querySelector('.chat-origin-avatar-fallback'))
    assert.equal(row!.querySelector('.bot-secondary-chat-title')!.textContent, 'Revisar fila')
    assert.equal(row!.querySelector('.bot-secondary-chat-state')!.textContent, '· há 16h')
    assert.ok(link!.querySelector('.bot-secondary-chat-arrow'))
    assert.equal(row!.textContent.includes('Abrir chat'), false)

    const taskSlot = body!.querySelector(
      '[data-task-checklist-slot="bot-chat:chat-recent"][data-task-checklist-surface="recent"]'
    )
    assert.ok(taskSlot)
    const taskCard = taskSlot!.querySelector('.task-checklist-card')
    assert.ok(taskCard)
    assert.ok(taskCard!.classList.contains('is-collapsed'))
    assert.ok(taskSlot!.textContent.includes('Tarefas'))
    assert.ok(taskSlot!.textContent.includes('5/5'))
    const taskHead = taskSlot!.querySelector('[data-task-checklist-toggle="bot-chat:chat-recent"]')
    assert.ok(taskHead)
    assert.equal(taskHead!.getAttribute('aria-expanded'), 'false')
    clickElement(dom, taskHead!)
    const expandedTaskCard = taskSlot!.querySelector('.task-checklist-card')
    assert.equal(expandedTaskCard!.classList.contains('is-collapsed'), false)
    assert.equal(taskHead!.getAttribute('aria-expanded'), 'true')
    assert.equal(taskHead!.getAttribute('title'), 'Recolher tarefas')
    assert.equal(taskSlot!.querySelectorAll('.task-checklist-item').length, 5)
    assert.equal(taskSlot!.querySelectorAll('.task-checklist-item.is-done').length, 5)

    dom.requests.length = 0
    const titleSpan = link!.querySelector('.bot-secondary-chat-title')
    assert.ok(titleSpan)
    clickElement(dom, titleSpan!)
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const openRequest = dom.requests.find((request) => request.name === 'action:open-bot')
    assert.ok(openRequest, 'clique no chat do corpo Recente deveria abrir via action:open-bot')
    assert.deepEqual(openRequest!.input, {
      botId: 'bot-recent-collapse',
      botName: 'Bot Recente',
      folder: 'bot-recent-collapse',
      chatId: 'chat-recent',
      hostId: 'local'
    })
    assert.equal(
      cardOf(dom, 'bot-recent-collapse')
        .querySelector('[data-bot-recent-collapse-toggle="bot-recent-collapse"]')!
        .getAttribute('aria-expanded'),
      'true'
    )

    const pending = cardOf(dom, 'bot-pending-tasks')
    assert.equal(pending.querySelectorAll('[data-bot-recent-collapse-toggle]').length, 0)
    assert.ok(pending.querySelector('[data-bot-home-collapse-toggle="bot-pending-tasks"]'))
    const pendingSlot = pending.querySelector('[data-task-checklist-slot="bot-home:bot-pending-tasks"]')
    assert.ok(pendingSlot)
    assert.equal(pendingSlot!.getAttribute('data-task-checklist-surface'), null)
    assert.ok(pendingSlot!.textContent.includes('Tarefas'))
    assert.ok(pendingSlot!.textContent.includes('2/7'))
    assert.equal(pending.querySelectorAll('[data-task-checklist-surface="recent"]').length, 0)
  } finally {
    dom.dispose()
  }
})

function delegationSnapshot(language?: 'pt-BR' | 'en'): TelemetrySnapshot {
  const leadHome = homeRef('chat-home-lead', NOW - 15 * HOUR)
  const lead = makeBot({
    id: 'bot-lead',
    name: 'Team lead',
    folder: 'team-lead',
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: leadHome,
    latestChat: leadHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(2),
    modelContextLimit: HOME_CAP,
    lastActivityAtMs: NOW - 15 * HOUR,
    lastActivityAt: brt(NOW - 15 * HOUR)
  })
  const dev = makeBot({
    id: 'bot-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    hostId: 'local',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/D1.svg' },
    accentHex: '#0284c7',
    liveState: 'working',
    activeWorkers: [
      worker('ctx_160', {
        parentBotId: 'bot-dev',
        parentBotName: 'Orca-Dev',
        itemNumber: 160,
        title: 'Corrigir card do bot',
        startedAtMs: NOW - 102_000
      })
    ]
  })
  return makeSnapshot([lead, dev], {
    language,
    items: [item160()],
    edges: [
      edge({ id: 'stage:local:bot-lead:160:autor', itemNumber: 160 }),
      edge({
        id: 'worker:ctx_160',
        itemNumber: 160,
        kind: 'worker-delegation',
        label: 'ctx_160 · Local'
      })
    ]
  })
}

test('Opção B: pill inline na linha do título mostra worker, dropdown abaixo do header com Item #160 e abre o Drawer', async () => {
  const dom = createDom(delegationSnapshot())
  try {
    await mountPanelFrame(dom, 'delegation-2a')
    const leadCard = cardOf(dom, 'bot-lead')
    const slot = leadCard.querySelector('.bot-name-line [data-bot-delegation-slot="bot-lead"]')
    assert.ok(slot)
    assert.equal(leadCard.querySelectorAll('.bot-delegation-pill-slot').length, 1)
    assert.equal(leadCard.querySelectorAll('.bot-delegation-slot').length, 0)
    const toggle = slot!.querySelector('[data-bot-delegation-toggle="bot-lead"]')
    assert.ok(toggle)
    assert.equal(toggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(toggle!.getAttribute('aria-label'), 'Delegação ativa: Orca-Dev (⚡ 1 worker)')
    assert.equal(toggle!.getAttribute('title'), 'Delegação ativa: Orca-Dev (⚡ 1 worker)')
    assert.equal(slot!.querySelector('.bot-delegation-arrow')!.textContent, '↗')
    const targets = slot!.querySelectorAll('.bot-delegation-target')
    assert.equal(targets.length, 1)
    assert.equal(targets[0].getAttribute('data-delegation-target'), 'bot-dev')
    assert.equal(targets[0].querySelector('.bot-delegation-target-name')!.textContent, 'Orca-Dev')
    assert.equal(slot!.querySelector('.bot-delegation-live-short')!.textContent, '⚡ 1w')
    assert.ok(slot!.querySelector('.bot-delegation-live-short.bot-delegation-live-short-worker'))
    const avatarImg = targets[0].querySelector('.bot-delegation-avatar img')
    assert.ok(avatarImg)
    assert.ok((avatarImg!.getAttribute('src') ?? '').includes('assets/bot-mascots/D1.svg'))
    assert.equal(slot!.querySelector('.bot-delegation-chevron')!.textContent, '▾')
    assert.equal(slot!.querySelector('.bot-delegation-overflow'), null)
    assert.equal(slot!.querySelector('.bot-delegation-dropdown'), null)
    assert.equal(leadCard.querySelector('.bot-delegation-dropdown'), null)
    assert.equal(leadCard.querySelector('.bot-delegation-dropdown-slot'), null)

    clickElement(dom, toggle!)
    const expandedLead = cardOf(dom, 'bot-lead')
    const expandedSlot = expandedLead.querySelector('[data-bot-delegation-slot="bot-lead"]')
    assert.ok(expandedSlot)
    assert.equal(
      expandedSlot!.querySelector('[data-bot-delegation-toggle="bot-lead"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.equal(expandedSlot!.querySelector('.bot-delegation-chevron')!.textContent, '▴')
    assert.equal(expandedSlot!.querySelector('.bot-delegation-dropdown'), null)
    const children = expandedLead.children
    const headIndex = children.findIndex((el) => el.classList.contains('bot-head'))
    const dropdownIndex = children.findIndex((el) =>
      el.classList.contains('bot-delegation-dropdown-slot')
    )
    assert.ok(headIndex >= 0)
    assert.equal(dropdownIndex, headIndex + 1)
    const dropdown = expandedLead.querySelector('.bot-delegation-dropdown')
    assert.ok(dropdown)
    const entries = dropdown!.querySelectorAll('.bot-delegation-entry')
    assert.equal(entries.length, 1)
    const itemLink = entries[0].querySelector('button.bot-delegation-item-link')
    assert.ok(itemLink)
    assert.equal(itemLink!.textContent, 'Item #160 · Card do bot: visibilidade e recolhimento ↗')
    assert.equal(itemLink!.getAttribute('data-open-item'), 'local:bot-lead:160')
    const liveLine = entries[0].querySelector('.bot-delegation-live-line')
    assert.ok(liveLine)
    assert.equal(liveLine!.getAttribute('data-delegation-live-tone'), 'worker')
    assert.ok(liveLine!.classList.contains('bot-delegation-live-line-worker'))
    assert.equal(
      liveLine!.textContent,
      '↳ Orca-Dev · Worker #1 · Corrigir card do bot · ● rodando · 1m42s'
    )
    assert.equal(liveLine!.getAttribute('title'), liveLine!.textContent)
    const liveStatus = liveLine!.querySelector('.bot-delegation-live-status')
    assert.ok(liveStatus)
    assert.ok(liveStatus!.classList.contains('bot-delegation-live-status-worker'))
    assert.equal(liveStatus!.textContent, '● rodando · 1m42s')

    clickElement(dom, itemLink!)
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.textContent.includes('ITEM #160'))
    assert.ok(dom.drawer.textContent.includes('Card do bot: visibilidade e recolhimento'))
    assert.equal(dom.drawer.querySelectorAll('[data-bot-delegation-slot]').length, 0)
    assert.equal(dom.drawer.querySelectorAll('.bot-delegation-dropdown-slot').length, 0)
  } finally {
    dom.dispose()
  }
})

function delegationThreeTargetsSnapshot(): TelemetrySnapshot {
  const leadHome = homeRef('chat-lead-three', NOW - 15 * HOUR)
  const lead = makeBot({
    id: 'bot-lead',
    name: 'Team lead',
    folder: 'team-lead',
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: leadHome,
    latestChat: leadHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    lastActivityAtMs: NOW - 15 * HOUR
  })
  const specs = [
    { id: 'bot-dev', name: 'Alvo A', dispatchId: 'ctx_170', number: 170 },
    { id: 'bot-qa', name: 'Alvo B', dispatchId: 'ctx_171', number: 171 },
    { id: 'bot-ops', name: 'Alvo C', dispatchId: 'ctx_172', number: 172 }
  ]
  const targets = specs.map((spec) =>
    makeBot({
      id: spec.id,
      name: spec.name,
      folder: spec.id,
      hostId: 'local',
      activeWorkers: [
        worker(spec.dispatchId, {
          parentBotId: spec.id,
          parentBotName: spec.name,
          itemNumber: spec.number,
          title: `Trabalho ${spec.name}`
        })
      ]
    })
  )
  const items = specs.map(
    (spec): TaskFlowItem => ({
      number: spec.number,
      title: `Item ${spec.number}`,
      ownerBotId: 'bot-lead',
      ownerBotName: 'Team lead',
      currentStage: 'autor',
      nextStepLabel: 'Worker executando',
      status: 'in-progress',
      progressPct: 40,
      linkedDispatches: [],
      updatedAtMs: NOW - 10_000,
      createdAtMs: NOW - 10_000,
      assigneeBotName: spec.name
    })
  )
  return makeSnapshot([lead, ...targets], { items })
}

test('Opção B: 3 alvos simultâneos compactam em 3 bots + 2 avatares, e sem delegação ativa renderizam 0 nós', async () => {
  const dom = createDom(delegationThreeTargetsSnapshot())
  try {
    await mountPanelFrame(dom, 'delegation-three')
    const leadCard = cardOf(dom, 'bot-lead')
    const slot = leadCard.querySelector('[data-bot-delegation-slot="bot-lead"]')
    assert.ok(slot)
    assert.equal(slot!.querySelectorAll('.bot-delegation-avatar').length, 2)
    assert.deepEqual(
      slot!
        .querySelectorAll('.bot-delegation-avatar')
        .map((target) => target.getAttribute('data-delegation-target')),
      ['bot-dev', 'bot-qa']
    )
    assert.equal(slot!.querySelector('.bot-delegation-multi-label')!.textContent, '3 bots')
    assert.equal(slot!.querySelector('.bot-delegation-live-short')!.textContent, '⚡ 3w')
    assert.ok(slot!.querySelector('.bot-delegation-live-short.bot-delegation-live-short-worker'))
    assert.equal(slot!.querySelector('.bot-delegation-overflow'), null)
    const toggle = slot!.querySelector('[data-bot-delegation-toggle="bot-lead"]')!
    assert.equal(
      toggle.getAttribute('aria-label'),
      'Delegação ativa: Alvo A (⚡ 1 worker) · Alvo B (⚡ 1 worker) · Alvo C (⚡ 1 worker)'
    )
    assert.equal(leadCard.querySelector('.bot-delegation-dropdown'), null)
    clickElement(dom, toggle)
    const expandedLead = cardOf(dom, 'bot-lead')
    const entries = expandedLead.querySelectorAll('.bot-delegation-entry')
    assert.equal(entries.length, 3)
    assert.deepEqual(
      entries.map((entry) => entry.querySelector('.bot-delegation-item-link')!.textContent),
      ['Item #170 · Item 170 ↗', 'Item #171 · Item 171 ↗', 'Item #172 · Item 172 ↗']
    )
    clickElement(dom, cardOf(dom, 'bot-lead').querySelector('[data-bot-delegation-toggle="bot-lead"]')!)
    assert.equal(cardOf(dom, 'bot-lead').querySelector('.bot-delegation-dropdown'), null)
    assert.equal(
      cardOf(dom, 'bot-lead').querySelector('[data-bot-delegation-toggle="bot-lead"]')!.getAttribute('aria-expanded'),
      'false'
    )
  } finally {
    dom.dispose()
  }

  const targetIdle = makeBot({ id: 'bot-dev', name: 'Orca-Dev', folder: 'orca-dev' })
  const leadIdle = home501Bot('bot-lead', 'Team lead')
  const noDelegationDom = createDom(makeSnapshot([leadIdle, targetIdle], { items: [item160()] }))
  try {
    await mountPanelFrame(noDelegationDom, 'delegation-none')
    assert.equal(noDelegationDom.root.querySelectorAll('.bot-delegation-pill-slot').length, 0)
    assert.equal(noDelegationDom.root.querySelectorAll('[data-bot-delegation-slot]').length, 0)
    assert.equal(noDelegationDom.root.querySelectorAll('[data-bot-delegation-toggle]').length, 0)
    assert.equal(noDelegationDom.root.querySelectorAll('.bot-delegation-target').length, 0)
    assert.equal(noDelegationDom.root.querySelectorAll('.bot-delegation-dropdown-slot').length, 0)
    assert.equal(noDelegationDom.root.querySelectorAll('.bot-delegation-dropdown').length, 0)
  } finally {
    noDelegationDom.dispose()
  }
})

function delegationChatOnlySnapshot(language?: 'pt-BR' | 'en'): TelemetrySnapshot {
  const lead = home501Bot('bot-lead', 'Team lead')
  const reviewBot = makeBot({
    id: 'bot-review',
    name: 'Revisora',
    folder: 'revisora',
    liveState: 'working',
    activeChatsCount: 1,
    activeWorkers: [],
    recentNonHomeChat: recentChat({
      sessionId: 'chat-review',
      chatId: 'chat-review',
      title: 'Team lead: Revisar card do bot',
      isRunning: true,
      isActive: true,
      status: 'active',
      activityAtMs: NOW - 120_000,
      lastActivityAtMs: NOW - 120_000
    })
  })
  return makeSnapshot([lead, reviewBot], { language })
}

test('Opção B: 1 bot apenas com chat de handoff mostra pill 💬, sub-linha de handoff limpa e i18n EN', async () => {
  const dom = createDom(delegationChatOnlySnapshot())
  try {
    await mountPanelFrame(dom, 'delegation-chat-only')
    const leadCard = cardOf(dom, 'bot-lead')
    const slot = leadCard.querySelector('.bot-name-line [data-bot-delegation-slot="bot-lead"]')
    assert.ok(slot)
    const toggle = slot!.querySelector('[data-bot-delegation-toggle="bot-lead"]')!
    assert.equal(toggle.getAttribute('aria-expanded'), 'false')
    assert.equal(toggle.getAttribute('aria-label'), 'Delegação ativa: Revisora (💬 chat ativo)')
    assert.equal(slot!.querySelector('.bot-delegation-target-name')!.textContent, 'Revisora')
    assert.equal(slot!.querySelector('.bot-delegation-live-short')!.textContent, '💬')
    assert.ok(slot!.querySelector('.bot-delegation-live-short.bot-delegation-live-short-chat'))
    assert.equal(leadCard.querySelector('.bot-delegation-dropdown'), null)
    clickElement(dom, toggle)
    const expandedCard = cardOf(dom, 'bot-lead')
    const dropdown = expandedCard.querySelector('.bot-delegation-dropdown')
    assert.ok(dropdown)
    const entry = dropdown!.querySelector('.bot-delegation-entry')!
    assert.ok(entry)
    const staticTitle = entry.querySelector('.bot-delegation-item-static')!
    assert.equal(staticTitle.textContent, 'Revisar card do bot')
    assert.equal(staticTitle.textContent.includes('Item #'), false)
    const liveLine = entry.querySelector('.bot-delegation-live-line')!
    assert.equal(liveLine.getAttribute('data-delegation-live-tone'), 'chat')
    assert.ok(liveLine.classList.contains('bot-delegation-live-line-chat'))
    assert.equal(liveLine.textContent, '↳ Revisora · Chat de handoff · ● ativo · 2m')
    assert.equal(/·\s*·/.test(liveLine.textContent), false)
    const liveStatus = liveLine.querySelector('.bot-delegation-live-status')
    assert.ok(liveStatus)
    assert.ok(liveStatus!.classList.contains('bot-delegation-live-status-chat'))
    assert.equal(liveStatus!.textContent, '● ativo · 2m')
    assert.equal(entry.querySelector('.bot-delegation-item-link'), null)
  } finally {
    dom.dispose()
  }

  const enDom = createDom(delegationChatOnlySnapshot('en'))
  try {
    await mountPanelFrame(enDom, 'delegation-chat-only-en')
    const leadCard = cardOf(enDom, 'bot-lead')
    const toggle = leadCard.querySelector('[data-bot-delegation-toggle="bot-lead"]')!
    assert.equal(toggle.getAttribute('aria-label'), 'Active delegation: Revisora (💬 active chat)')
    assert.equal(leadCard.querySelector('.bot-delegation-live-short')!.textContent, '💬')
    clickElement(enDom, toggle)
    const liveLine = cardOf(enDom, 'bot-lead').querySelector('.bot-delegation-live-line')!
    assert.equal(liveLine.textContent, '↳ Revisora · Handoff chat · ● active · 2m')
  } finally {
    enDom.dispose()
  }
})

test('Opção B: patchTelemetryDom preserva dropdown aberto e fechado durante atualizações em tempo real', async () => {
  const initial = delegationSnapshot()
  const dom = createDom(initial)
  try {
    await mountPanelFrame(dom, 'delegation-patch-state')
    const toggle = cardOf(dom, 'bot-lead').querySelector('[data-bot-delegation-toggle="bot-lead"]')!
    clickElement(dom, toggle)
    const opened = cardOf(dom, 'bot-lead')
    assert.ok(opened.querySelector('[data-bot-delegation-dropdown-slot="bot-lead"]'))
    assert.equal(
      opened.querySelector('[data-bot-delegation-toggle="bot-lead"]')!.getAttribute('aria-expanded'),
      'true'
    )
    dom.emitSnapshot({ ...initial, revision: 2, generatedAtMs: NOW + 1_000 })
    const afterOpenPatch = cardOf(dom, 'bot-lead')
    assert.equal(afterOpenPatch, opened)
    assert.ok(afterOpenPatch.querySelector('.bot-delegation-dropdown'))
    assert.equal(
      afterOpenPatch.querySelector('[data-bot-delegation-toggle="bot-lead"]')!.getAttribute('aria-expanded'),
      'true'
    )
    clickElement(dom, afterOpenPatch.querySelector('[data-bot-delegation-toggle="bot-lead"]')!)
    const closed = cardOf(dom, 'bot-lead')
    assert.equal(closed.querySelector('.bot-delegation-dropdown'), null)
    assert.equal(closed.querySelector('.bot-delegation-dropdown-slot'), null)
    dom.emitSnapshot({ ...initial, revision: 3, generatedAtMs: NOW + 2_000 })
    const afterClosedPatch = cardOf(dom, 'bot-lead')
    assert.equal(afterClosedPatch.querySelector('.bot-delegation-dropdown'), null)
    assert.equal(
      afterClosedPatch.querySelector('[data-bot-delegation-toggle="bot-lead"]')!.getAttribute('aria-expanded'),
      'false'
    )
  } finally {
    dom.dispose()
  }
})

function homeCollapseSnapshot(): TelemetrySnapshot {
  const collapsedWorker = home501Bot('bot-home-collapsed', 'Bot Home Recolhida', {
    liveState: 'working',
    activeWorkers: [
      worker('ctx_collapsed_worker', {
        parentBotId: 'bot-home-collapsed',
        parentBotName: 'Bot Home Recolhida',
        title: 'Worker ativo'
      })
    ]
  })
  const activeHomeRef = homeRef('chat-home-active-hc', NOW - 60_000)
  const activeHome = home501Bot('bot-home-active-hc', 'Bot Home Ativa', {
    liveState: 'working',
    telemetryChat: activeHomeRef,
    latestChat: activeHomeRef,
    activeWorkers: [
      homeSession('bot-home-active-hc', 'Bot Home Ativa'),
      worker('ctx_home_active_worker', {
        parentBotId: 'bot-home-active-hc',
        parentBotName: 'Bot Home Ativa',
        title: 'Worker paralelo'
      })
    ]
  })
  const allIdle = home501Bot('bot-home-idle', 'Bot Home Ociosa')
  return makeSnapshot([collapsedWorker, activeHome, allIdle])
}

test('Melhoria 3 / Item 187: Home ociosa recolhe com resumo em todos os bots inativos e suprime cache miss no cabeçalho; Home ativa mantém card padrão', async () => {
  const dom = createDom(homeCollapseSnapshot())
  try {
    await mountPanelFrame(dom, 'home-collapse')

    const collapsed = cardOf(dom, 'bot-home-collapsed')
    assertActivityTone(collapsed, 'worker')
    assert.deepEqual(pillTexts(collapsed), ['⚡ 1 worker ativo'])
    const toggle = collapsed.querySelector('[data-bot-home-collapse-toggle="bot-home-collapsed"]')
    assert.ok(toggle)
    assert.equal(toggle!.textContent, '▸ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas')
    assert.equal(toggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(collapsed.querySelector('[data-bot-miss-slot="bot-home-collapsed"]')!.textContent, '')
    assert.equal(collapsed.querySelector('[data-bot-home-miss]'), null)
    assert.equal(collapsed.querySelector('.bot-ctx-col'), null)
    assert.equal(collapsed.querySelector('.bot-ctx-ring'), null)
    assert.equal(collapsed.textContent.includes('cache miss'), false)
    assert.equal(collapsed.textContent.includes('⚠'), false)

    clickElement(dom, toggle!)
    const expanded = cardOf(dom, 'bot-home-collapsed')
    const expandedToggle = expanded.querySelector('[data-bot-home-collapse-toggle="bot-home-collapsed"]')
    assert.ok(expandedToggle)
    assert.equal(expandedToggle!.textContent, '▾ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas')
    assert.equal(expandedToggle!.getAttribute('aria-expanded'), 'true')
    const body = expanded.querySelector('.bot-home-collapse-body')
    assert.ok(body)
    const ring = body!.querySelector('[data-ctx-ring="bot-home-collapsed"]')
    assert.ok(ring)
    assert.equal(ring!.getAttribute('data-ctx-tier'), 'green')
    assert.equal(ring!.querySelector('.bot-ctx-ring-val')!.textContent, '5,1%')
    assert.equal(
      body!.querySelector('[data-ctx-readout="bot-home-collapsed"]')!.textContent,
      'Home · ctx 53,2k / 1,05M'
    )
    const homeMiss = body!.querySelector('[data-bot-home-miss="bot-home-collapsed"]')
    assert.ok(homeMiss)
    assert.equal(homeMiss!.textContent, '⚠ 3× cache miss')
    assert.equal(expanded.querySelector('[data-bot-miss-slot="bot-home-collapsed"]')!.textContent, '')
    const collapsedChartToggle = body!.querySelector('[data-bot-chart-toggle="bot-home-collapsed"]')
    assert.ok(collapsedChartToggle)
    assert.equal(collapsedChartToggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(body!.querySelector('.bot-chart-area'), null)
    clickElement(dom, collapsedChartToggle!)
    const expandedChartCard = cardOf(dom, 'bot-home-collapsed')
    const chartBody = expandedChartCard.querySelector('.bot-home-collapse-body')
    assert.ok(chartBody)
    assert.equal(
      chartBody!.querySelector('[data-bot-chart-toggle="bot-home-collapsed"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.ok(chartBody!.querySelector('.bot-chart-area'))
    assert.ok(
      chartBody!
        .querySelector('[data-bot-row-foot="bot-home-collapsed"]')!
        .textContent.includes('Home · 13 rodadas')
    )

    const active = cardOf(dom, 'bot-home-active-hc')
    assertActivityTone(active, 'worker')
    assert.deepEqual(pillTexts(active), ['● Home ativa', '⚡ 1 worker ativo'])
    assert.equal(active.querySelectorAll('[data-bot-home-collapse-toggle]').length, 0)
    assert.equal(active.querySelectorAll('[data-bot-home-collapse-slot]').length, 0)
    assert.equal(
      active.querySelector('[data-ctx-readout="bot-home-active-hc"]')!.textContent,
      'Home · ctx 53,2k / 1,05M'
    )
    assert.equal(
      active.querySelector('[data-bot-miss-slot="bot-home-active-hc"]')!.textContent,
      '⚠ 3× cache miss'
    )
    assert.equal(active.querySelector('[data-bot-home-miss]'), null)

    const idle = cardOf(dom, 'bot-home-idle')
    assertActivityTone(idle, 'idle')
    assert.equal(idle.querySelectorAll('[data-bot-home-collapse-toggle]').length, 1)
    const idleToggle = idle.querySelector('[data-bot-home-collapse-toggle="bot-home-idle"]')
    assert.ok(idleToggle)
    assert.equal(idleToggle!.textContent, '▸ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas')
    assert.equal(idleToggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(
      idle.querySelector('[data-bot-activity-head="bot-home-idle"]')!.textContent,
      'Home · há 15h (inativa)'
    )
    assert.equal(idle.querySelector('[data-ctx-readout="bot-home-idle"]'), null)
    assert.equal(idle.querySelector('[data-bot-miss-slot="bot-home-idle"]')!.textContent, '')
    assert.equal(idle.querySelector('[data-bot-home-miss]'), null)
    assert.equal(idle.querySelectorAll('.bot-worker-lines').length, 0)
    assert.equal(idle.querySelectorAll('.bot-delegation-pill-slot').length, 0)
    assert.equal(idle.querySelectorAll('.bot-delegation-dropdown-slot').length, 0)

    clickElement(dom, idleToggle!)
    const idleExpanded = cardOf(dom, 'bot-home-idle')
    assert.equal(
      idleExpanded.querySelector('[data-bot-home-collapse-toggle="bot-home-idle"]')!.textContent,
      '▾ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas'
    )
    assert.equal(
      idleExpanded.querySelector('[data-ctx-readout="bot-home-idle"]')!.textContent,
      'Home · ctx 53,2k / 1,05M'
    )
    assert.equal(
      idleExpanded.querySelector('[data-bot-home-miss="bot-home-idle"]')!.textContent,
      '⚠ 3× cache miss'
    )
    assert.equal(idleExpanded.querySelector('[data-bot-miss-slot="bot-home-idle"]')!.textContent, '')
  } finally {
    dom.dispose()
  }
})

function antiRegressionSnapshot(): TelemetrySnapshot {
  const zeroWorkerHome = homeRef('chat-home-zero-worker', NOW - 15 * HOUR)
  const zeroWorker = makeBot({
    id: 'bot-zero-worker',
    name: 'Bot Zero Worker',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: zeroWorkerHome,
    latestChat: zeroWorkerHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: cleanSeries(NOW - HOUR),
    modelContextLimit: HOME_CAP,
    activeWorkers: [
      worker('ctx_zero_worker', {
        parentBotId: 'bot-zero-worker',
        parentBotName: 'Bot Zero Worker',
        title: 'Worker em Home zerada'
      })
    ],
    lastActivityAtMs: NOW - 15 * HOUR
  })
  const zeroIdle = idleZeroBot('bot-zero-idle', 'Bot Zero Ocioso')
  const fiveOneExpanded = home501Bot('bot-five-one-worker', 'Bot Cinco Um', {
    liveState: 'working',
    activeWorkers: [
      worker('ctx_five_one', {
        parentBotId: 'bot-five-one-worker',
        parentBotName: 'Bot Cinco Um',
        title: 'Worker cinco um'
      })
    ]
  })
  return makeSnapshot([zeroIdle, zeroWorker, fiveOneExpanded])
}

test('Anti-regressão Item 155/PR 52: sem Home limpa, Clean Home, bot-clean-home, pós-/clear, Exportar MD, alerta de modelo ou Xeon', async () => {
  const dom = createDom(antiRegressionSnapshot())
  try {
    await mountPanelFrame(dom, 'anti-regression')
    const zeroIdle = cardOf(dom, 'bot-zero-idle')
    const zeroIdleToggle = zeroIdle.querySelector('[data-bot-home-collapse-toggle="bot-zero-idle"]')
    assert.ok(zeroIdleToggle)
    assert.equal(zeroIdleToggle!.textContent, '▸ Home (ociosa) · 0% · 0 / 1,05M')
    assert.equal(zeroIdleToggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(zeroIdle.querySelector('[data-bot-miss-slot="bot-zero-idle"]')!.textContent, '')
    assert.equal(zeroIdle.querySelector('[data-ctx-readout="bot-zero-idle"]'), null)
    assert.equal(zeroIdle.querySelectorAll('.bot-worker-lines').length, 0)
    assert.equal(zeroIdle.querySelectorAll('.bot-delegation-pill-slot').length, 0)
    assert.equal(zeroIdle.querySelectorAll('.bot-delegation-dropdown-slot').length, 0)
    assertNoLegacyArtifacts(zeroIdle, 'ocioso 0% pós-/clear')

    clickElement(dom, zeroIdleToggle!)
    const zeroIdleExpanded = cardOf(dom, 'bot-zero-idle')
    assert.equal(
      zeroIdleExpanded.querySelector('[data-ctx-readout="bot-zero-idle"]')!.textContent,
      'Home · ctx 0 / 1,05M'
    )
    const zeroIdleRing = zeroIdleExpanded.querySelector('[data-ctx-ring="bot-zero-idle"]')
    assert.ok(zeroIdleRing)
    assert.equal(zeroIdleRing!.getAttribute('data-ctx-clean'), '1')
    assert.equal(zeroIdleRing!.querySelector('.bot-ctx-ring-val')!.textContent, '0%')
    assert.equal((zeroIdleRing!.getAttribute('title') ?? '').includes('pós-/clear'), false)
    assert.equal((zeroIdleRing!.getAttribute('title') ?? '').includes('Home limpa'), false)
    assertNoLegacyArtifacts(zeroIdleExpanded, 'ocioso 0% pós-/clear expandido')

    const zeroWorker = cardOf(dom, 'bot-zero-worker')
    const toggle = zeroWorker.querySelector('[data-bot-home-collapse-toggle="bot-zero-worker"]')
    assert.ok(toggle)
    assert.equal(toggle!.textContent, '▸ Home (ociosa) · 0% · 0 / 1,05M')
    assert.equal(toggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(zeroWorker.querySelector('[data-bot-home-miss]'), null)
    assertNoLegacyArtifacts(zeroWorker, 'Home ociosa 0% + worker recolhida')

    clickElement(dom, toggle!)
    const expandedZeroWorker = cardOf(dom, 'bot-zero-worker')
    const body = expandedZeroWorker.querySelector('.bot-home-collapse-body')
    assert.ok(body)
    const ring = body!.querySelector('[data-ctx-ring="bot-zero-worker"]')
    assert.ok(ring)
    assert.equal(ring!.getAttribute('data-ctx-clean'), '1')
    assert.equal(ring!.getAttribute('data-ctx-tier'), 'green')
    assert.equal(ring!.querySelector('.bot-ctx-ring-val')!.textContent, '0%')
    assert.equal(
      body!.querySelector('[data-ctx-readout="bot-zero-worker"]')!.textContent,
      'Home · ctx 0 / 1,05M'
    )
    assert.equal(body!.querySelector('[data-bot-home-miss="bot-zero-worker"]')!.textContent, '')
    assert.equal(expandedZeroWorker.textContent.includes('⚠'), false)
    assert.equal(expandedZeroWorker.querySelector('[data-bot-miss-slot="bot-zero-worker"]')!.textContent, '')
    const workerThread = expandedZeroWorker.querySelector(
      '.thread[data-thread-key="ctx_zero_worker"].is-worker-active.st-worker-active'
    )
    assert.ok(workerThread)
    assert.equal(workerThread!.querySelector('.thread-state')!.textContent, '● rodando · 1m')
    assert.equal(expandedZeroWorker.querySelectorAll('.bot-worker-sub-line').length, 0)
    assert.equal((ring!.getAttribute('title') ?? '').includes('pós-/clear'), false)
    assert.equal((ring!.getAttribute('title') ?? '').includes('Home limpa'), false)
    assertNoLegacyArtifacts(expandedZeroWorker, 'Home ociosa 0% + worker expandida')

    const fiveOne = cardOf(dom, 'bot-five-one-worker')
    clickElement(dom, fiveOne.querySelector('[data-bot-home-collapse-toggle="bot-five-one-worker"]')!)
    const expandedFiveOne = cardOf(dom, 'bot-five-one-worker')
    assert.ok(
      expandedFiveOne
        .querySelector('[data-bot-home-miss="bot-five-one-worker"]')!
        .textContent.includes('⚠ 3× cache miss')
    )
    assertNoLegacyArtifacts(expandedFiveOne, 'Home ociosa 5,1% expandida')

    assertNoLegacyArtifacts(dom.root, 'página completa')
    assert.equal(/xeon/i.test(dom.root.innerHTML), false)
  } finally {
    dom.dispose()
  }
})

function englishSnapshot(): TelemetrySnapshot {
  const idle = idleZeroBot('bot-en-idle', 'Idle Zero')
  const activeHomeRef = homeRef('chat-home-en-active', NOW - 60_000)
  const activeHome = home501Bot('bot-en-home-active', 'Home Active', {
    liveState: 'working',
    telemetryChat: activeHomeRef,
    latestChat: activeHomeRef,
    activeWorkers: [
      homeSession('bot-en-home-active', 'Home Active'),
      worker('ctx_en_home_worker', {
        parentBotId: 'bot-en-home-active',
        parentBotName: 'Home Active',
        title: 'Parallel worker'
      })
    ]
  })
  const twoHome = homeRef('chat-home-en-two', NOW - 15 * HOUR)
  const twoWorkers = home501Bot('bot-en-two-workers', 'Two Workers', {
    liveState: 'working',
    telemetryChat: twoHome,
    latestChat: twoHome,
    activeWorkers: [
      worker('ctx_en_two_a', {
        parentBotId: 'bot-en-two-workers',
        parentBotName: 'Two Workers',
        title: 'Worker A'
      }),
      worker('ctx_en_two_b', {
        parentBotId: 'bot-en-two-workers',
        parentBotName: 'Two Workers',
        title: 'Worker B'
      })
    ]
  })
  const chatHome = homeRef('chat-home-en-chat', NOW - 15 * HOUR)
  const chat = makeBot({
    id: 'bot-en-chat',
    name: 'Task Chat Bot',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: chatHome,
    latestChat: chatHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    recentNonHomeChat: recentChat({
      sessionId: 'chat-en',
      chatId: 'chat-en',
      title: 'Task chat',
      activityAtMs: NOW - 2 * 60_000,
      lastActivityAtMs: NOW - 2 * 60_000,
      activityAt: brt(NOW - 2 * 60_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    })
  })
  const recent = home501Bot('bot-en-recent', 'Recent Bot', {
    recentNonHomeChat: recentChat({
      sessionId: 'chat-en-recent',
      chatId: 'chat-en-recent',
      title: 'Old chat',
      tasks: taskChecklist(5, 5)
    })
  })
  const workerHome = homeRef('chat-home-en-worker', NOW - 15 * HOUR)
  const workerBot = makeBot({
    id: 'bot-en-worker',
    name: 'Worker Bot',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: workerHome,
    latestChat: workerHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    activeWorkers: [
      worker('ctx_en_worker', {
        parentBotId: 'bot-en-worker',
        parentBotName: 'Worker Bot',
        title: 'Running worker',
        rounds: roundsSeries(2, 50_000, NOW - 30_000),
        modelContextLimit: 200_000
      })
    ]
  })
  return makeSnapshot([idle, activeHome, twoWorkers, chat, recent, workerBot], { language: 'en' })
}

test('i18n EN: cabeçalho ocioso, pílulas, chat ativo, Recente, Home ociosa recolhida, worker e delegação', async () => {
  const dom = createDom(englishSnapshot())
  try {
    await mountPanelFrame(dom, 'english')

    const idle = cardOf(dom, 'bot-en-idle')
    assert.equal(
      idle.querySelector('[data-bot-activity-head="bot-en-idle"]')!.textContent,
      'Home · 15h ago (idle)'
    )
    const idleToggle = idle.querySelector('[data-bot-home-collapse-toggle="bot-en-idle"]')
    assert.ok(idleToggle)
    assert.equal(idleToggle!.textContent, '▸ Home (idle) · 0% · 0 / 1.05M')
    assert.equal(idleToggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(idle.querySelector('[data-ctx-readout="bot-en-idle"]'), null)
    assertNoLegacyArtifacts(idle, 'EN ocioso 0%')
    clickElement(dom, idleToggle!)
    const idleExpanded = cardOf(dom, 'bot-en-idle')
    assert.equal(
      idleExpanded.querySelector('[data-ctx-readout="bot-en-idle"]')!.textContent,
      'Home · ctx 0 / 1,05M'
    )
    assertNoLegacyArtifacts(idleExpanded, 'EN ocioso 0% expandido')

    const activeHome = cardOf(dom, 'bot-en-home-active')
    assert.deepEqual(pillTexts(activeHome), ['● Home active', '⚡ 1 active worker'])
    assert.equal(
      activeHome.querySelector('[data-bot-miss-slot="bot-en-home-active"]')!.textContent,
      '⚠ 3× cache miss'
    )

    const twoWorkers = cardOf(dom, 'bot-en-two-workers')
    assert.deepEqual(pillTexts(twoWorkers), ['⚡ 2 active workers'])
    assert.equal(
      twoWorkers.querySelector('[data-bot-home-collapse-toggle="bot-en-two-workers"]')!.textContent,
      '▸ Home (idle) · 5.1% · 53.2k / 1.05M · 13 rounds'
    )
    assert.equal(twoWorkers.querySelector('[data-bot-miss-slot="bot-en-two-workers"]')!.textContent, '')

    const chat = cardOf(dom, 'bot-en-chat')
    assert.deepEqual(pillTexts(chat), ['● Active chat'])
    assert.equal(chat.querySelector('.bot-secondary-chat-row')!.classList.contains('is-chat-active'), true)
    assert.equal(chat.querySelector('.bot-secondary-chat-state')!.textContent, '· 2m ago')
    assert.equal(chat.querySelector('.bot-secondary-chat-tag')!.textContent, 'Chat')
    assert.ok(
      chat
        .querySelector('[data-bot-home-collapse-toggle="bot-en-chat"]')!
        .textContent.startsWith('▸ Home (idle)')
    )

    const recent = cardOf(dom, 'bot-en-recent')
    const recentToggle = recent.querySelector('[data-bot-recent-collapse-toggle="bot-en-recent"]')
    assert.ok(recentToggle)
    assert.equal(recentToggle!.textContent, '▸ Recent: Old chat · 16h ago · 5/5')
    clickElement(dom, recentToggle!)
    const recentExpanded = cardOf(dom, 'bot-en-recent')
    const taskSlot = recentExpanded.querySelector('[data-task-checklist-slot="bot-chat:chat-en-recent"]')
    assert.ok(taskSlot)
    assert.ok(taskSlot!.textContent.includes('Tasks'))
    assert.ok(taskSlot!.textContent.includes('5/5'))

    const workerBot = cardOf(dom, 'bot-en-worker')
    const activeThread = workerBot.querySelector('.thread.is-worker-active.st-worker-active')
    assert.ok(activeThread)
    assert.equal(activeThread!.querySelector('.bot-worker-sub-tag')!.textContent, '⚡ WORKER #1')
    assert.equal(activeThread!.querySelectorAll('.bot-worker-sub-tag').length, 1)
    assert.equal(activeThread!.textContent.includes('⚙ Worker'), false)
    assert.equal(activeThread!.querySelector('.thread-state')!.textContent, '● running · 1m')
    assert.equal(activeThread!.textContent.includes('Working'), false)
    assert.equal(workerBot.querySelectorAll('.bot-worker-sub-line').length, 0)
    assert.equal(workerBot.querySelectorAll('.bot-scope-count').length, 0)
    assertNoLegacyArtifacts(dom.root, 'EN página completa')
  } finally {
    dom.dispose()
  }

  const enDelegationDom = createDom(delegationSnapshot('en'))
  try {
    await mountPanelFrame(enDelegationDom, 'english-delegation')
    const leadCard = cardOf(enDelegationDom, 'bot-lead')
    const slot = leadCard.querySelector('.bot-name-line [data-bot-delegation-slot="bot-lead"]')
    assert.ok(slot)
    assert.equal(slot!.querySelector('.bot-delegation-arrow')!.textContent, '↗')
    assert.equal(slot!.querySelector('.bot-delegation-target-name')!.textContent, 'Orca-Dev')
    assert.equal(slot!.querySelector('.bot-delegation-live-short')!.textContent, '⚡ 1w')
    const toggle = slot!.querySelector('[data-bot-delegation-toggle="bot-lead"]')!
    assert.equal(toggle.getAttribute('aria-label'), 'Active delegation: Orca-Dev (⚡ 1 worker)')
    clickElement(enDelegationDom, toggle)
    const expandedCard = cardOf(enDelegationDom, 'bot-lead')
    assert.equal(
      expandedCard.querySelector('.bot-delegation-live-line')!.textContent,
      '↳ Orca-Dev · Worker #1 · Corrigir card do bot · ● running · 1m42s'
    )
    assert.equal(
      expandedCard.querySelector('.bot-delegation-item-link')!.textContent,
      'Item #160 · Card do bot: visibilidade e recolhimento ↗'
    )
  } finally {
    enDelegationDom.dispose()
  }
})

function patchSnapshot(options: {
  worker: boolean
  delegation: boolean
  tasksDone: number
}): TelemetrySnapshot {
  const patchHome = homeRef('chat-home-patch', NOW - 15 * HOUR)
  const patchBot = home501Bot('bot-patch', 'Bot Patch', {
    telemetryChat: patchHome,
    latestChat: patchHome,
    liveState: options.worker ? 'working' : 'idle',
    activeWorkers: options.worker
      ? [
          worker('ctx_patch', {
            parentBotId: 'bot-patch',
            parentBotName: 'Bot Patch',
            title: 'Worker de patch',
            rounds: roundsSeries(2, 50_000, NOW - 30_000),
            modelContextLimit: 200_000
          })
        ]
      : [],
    recentNonHomeChat: recentChat({
      sessionId: 'chat-patch',
      chatId: 'chat-patch',
      title: 'Chat antigo',
      tasks: options.tasksDone >= 5 ? taskChecklist(5, 5) : taskChecklist(options.tasksDone, 7)
    })
  })
  const targetBot = makeBot({
    id: 'bot-target',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    hostId: 'local',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/D1.svg' },
    accentHex: '#0284c7',
    liveState: options.delegation ? 'working' : 'idle',
    activeWorkers: options.delegation
      ? [
          worker('ctx_160', {
            parentBotId: 'bot-target',
            parentBotName: 'Orca-Dev',
            itemNumber: 160,
            title: 'Corrigir card do bot',
            startedAtMs: NOW - 102_000
          })
        ]
      : []
  })
  const item = item160({
    ownerBotId: 'bot-patch',
    ownerBotName: 'Bot Patch',
    assigneeBotName: 'Orca-Dev'
  })
  const edges = options.delegation
    ? [
        edge({
          id: 'stage:local:bot-patch:160:autor',
          fromBotId: 'bot-patch',
          toBotId: 'bot-target',
          itemNumber: 160
        }),
        edge({
          id: 'worker:ctx_160',
          fromBotId: 'bot-patch',
          toBotId: 'bot-target',
          itemNumber: 160,
          kind: 'worker-delegation',
          label: 'ctx_160 · Local'
        })
      ]
    : []
  return makeSnapshot([patchBot, targetBot], { revision: 5, items: [item], edges })
}

test('patchTelemetryDom in-place: ocioso ↔ worker ↔ ocioso, delegação e Tarefas 2/7 → 5/5 preservam estados, Tarefas e Drawer', async () => {
  const dom = createDom(patchSnapshot({ worker: false, delegation: false, tasksDone: 2 }))
  try {
    await mountPanelFrame(dom, 'patch-inplace')
    const cardBefore = cardOf(dom, 'bot-patch')
    assertActivityTone(cardBefore, 'idle')
    assert.equal(cardBefore.querySelector('[data-bot-miss-slot="bot-patch"]')!.textContent, '')
    const idleHomeToggle = cardBefore.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')
    assert.ok(idleHomeToggle)
    assert.equal(idleHomeToggle!.textContent, '▸ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas')
    assert.equal(idleHomeToggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(cardBefore.querySelector('[data-ctx-readout="bot-patch"]'), null)
    assert.equal(cardBefore.querySelector('[data-bot-home-miss]'), null)
    const recentToggle = cardBefore.querySelector('[data-bot-recent-collapse-toggle="bot-patch"]')
    assert.ok(recentToggle)
    assert.equal(recentToggle!.textContent, '▸ Recente: Chat antigo · Há 16h')
    assert.equal(cardBefore.querySelector('[data-task-checklist-slot="bot-chat:chat-patch"]'), null)
    assert.equal(cardBefore.querySelector('[data-chat-parent-tasks="chat-patch"]'), null)
    assert.equal(cardBefore.querySelectorAll('.bot-worker-lines').length, 0)
    assert.equal(cardBefore.querySelectorAll('.bot-delegation-pill-slot').length, 0)
    assert.equal(cardBefore.querySelectorAll('.bot-delegation-dropdown-slot').length, 0)

    const pipeRow = dom.root.querySelector('.pipe-row[data-open-item]')
    assert.ok(pipeRow, 'item da esteira deveria ser clicável para abrir o Drawer')
    clickElement(dom, pipeRow!)
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.textContent.includes('ITEM #160'))

    clickElement(dom, recentToggle!)
    const expandedRecent = cardOf(dom, 'bot-patch')
    assert.ok(expandedRecent.querySelector('.bot-recent-collapse-body'))
    const parentTasks = expandedRecent.querySelector('[data-chat-parent-tasks="chat-patch"]')
    assert.ok(parentTasks)
    assert.equal(parentTasks!.getAttribute('data-chat-parent-tasks-kind'), 'chat')
    assert.ok(parentTasks!.textContent.includes('Tarefas'))
    assert.ok(parentTasks!.textContent.includes('Etapa 3'))
    assert.ok(parentTasks!.textContent.includes('2/7'))
    assert.equal(
      expandedRecent.querySelectorAll('[data-task-checklist-slot="bot-chat:chat-patch"]').length,
      0
    )
    clickElement(dom, cardOf(dom, 'bot-patch').querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!)
    const idleHomeExpanded = cardOf(dom, 'bot-patch')
    assert.equal(
      idleHomeExpanded.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    const idleHomeBody = idleHomeExpanded.querySelector('.bot-home-collapse-body')
    assert.ok(idleHomeBody)
    assert.equal(
      idleHomeBody!.querySelector('[data-ctx-readout="bot-patch"]')!.textContent,
      'Home · ctx 53,2k / 1,05M'
    )
    assert.equal(
      idleHomeBody!.querySelector('[data-bot-home-miss="bot-patch"]')!.textContent,
      '⚠ 3× cache miss'
    )
    const chartToggle = cardOf(dom, 'bot-patch').querySelector('[data-bot-chart-toggle="bot-patch"]')
    assert.ok(chartToggle)
    clickElement(dom, chartToggle!)
    const idleExpandedCard = cardOf(dom, 'bot-patch')
    assert.equal(
      idleExpandedCard.querySelector('[data-bot-chart-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.ok(idleExpandedCard.querySelector('.bot-chart-area'))
    assert.equal(dom.drawer.hidden, false)

    dom.emitSnapshot(patchSnapshot({ worker: true, delegation: true, tasksDone: 5 }))
    const busyCard = cardOf(dom, 'bot-patch')
    assert.equal(busyCard, idleExpandedCard, 'patchTelemetryDom deve atualizar o mesmo card in-place')
    assertActivityTone(busyCard, 'worker')
    assert.deepEqual(pillTexts(busyCard), ['⚡ 1 worker ativo'])
    assert.equal(
      busyCard.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.textContent,
      '▾ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas'
    )
    assert.equal(
      busyCard.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.equal(busyCard.querySelector('.bot-head').querySelector('.bot-ctx-col'), null)
    assert.equal(busyCard.querySelector('[data-bot-miss-slot="bot-patch"]')!.textContent, '')
    assert.ok(busyCard.querySelector('.bot-home-collapse-body'))
    assert.equal(busyCard.querySelector('[data-bot-home-miss="bot-patch"]')!.textContent, '⚠ 3× cache miss')
    assert.equal(busyCard.querySelectorAll('.bot-worker-sub-line').length, 1)
    assert.equal(busyCard.querySelector('.bot-worker-sub-pct')!.textContent, '25%')
    assert.equal(busyCard.querySelector('.bot-worker-sub-status')!.textContent, '● rodando · 1m05s')
    const delegationSlot = busyCard.querySelector('.bot-name-line [data-bot-delegation-slot="bot-patch"]')
    assert.ok(delegationSlot)
    assert.equal(delegationSlot!.querySelector('.bot-delegation-arrow')!.textContent, '↗')
    assert.equal(delegationSlot!.querySelector('.bot-delegation-live-short')!.textContent, '⚡ 1w')
    assert.equal(busyCard.querySelectorAll('.bot-delegation-slot').length, 0)
    assert.equal(busyCard.querySelector('.bot-delegation-dropdown-slot'), null)
    const busyRecent = busyCard.querySelector('[data-bot-recent-collapse-toggle="bot-patch"]')
    assert.ok(busyRecent)
    assert.equal(busyRecent!.textContent, '▾ Recente: Chat antigo · Há 16h · 5/5')
    assert.equal(busyCard.querySelector('[data-recent-chat-slot="bot-patch"]')!.childNodes.length, 0)
    assert.equal(busyCard.querySelectorAll('[data-task-checklist-slot="bot-chat:chat-patch"]').length, 1)
    assert.equal(
      busyCard.querySelector('[data-task-checklist-slot="bot-chat:chat-patch"]')!.getAttribute('data-task-checklist-surface'),
      'recent'
    )
    assert.equal(busyCard.querySelectorAll('[data-task-checklist-surface="recent"]').length, 1)
    const embeddedTask = busyCard.querySelector(
      '[data-task-checklist-slot="bot-chat:chat-patch"][data-task-checklist-surface="recent"]'
    )
    assert.ok(embeddedTask)
    assert.ok(embeddedTask!.textContent.includes('5/5'))
    assert.equal(embeddedTask!.querySelector('.task-checklist-card')!.classList.contains('is-collapsed'), true)
    const embeddedTaskHead = embeddedTask!.querySelector('[data-task-checklist-toggle="bot-chat:chat-patch"]')
    assert.ok(embeddedTaskHead)
    clickElement(dom, embeddedTaskHead!)
    assert.equal(embeddedTask!.querySelector('.task-checklist-card')!.classList.contains('is-collapsed'), false)
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.textContent.includes('ITEM #160'))

    clickElement(dom, busyCard.querySelector('[data-bot-delegation-toggle="bot-patch"]')!)
    const delegationOpen = cardOf(dom, 'bot-patch')
    const dropdown = delegationOpen.querySelector('.bot-delegation-dropdown')
    assert.ok(dropdown)
    assert.equal(
      delegationOpen.querySelector('[data-bot-delegation-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.equal(dropdown!.querySelectorAll('.bot-delegation-entry').length, 1)
    assert.equal(
      dropdown!.querySelector('.bot-delegation-item-link')!.textContent,
      'Item #160 · Card do bot: visibilidade e recolhimento ↗'
    )
    assert.ok(dropdown!.querySelector('.bot-delegation-live-line')!.textContent.includes('Worker #1'))

    clickElement(dom, cardOf(dom, 'bot-patch').querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!)
    const homeCollapsedBusy = cardOf(dom, 'bot-patch')
    assert.equal(
      homeCollapsedBusy.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'false'
    )
    assert.equal(homeCollapsedBusy.querySelector('.bot-home-collapse-body'), null)
    assert.equal(homeCollapsedBusy.querySelector('[data-bot-home-miss]'), null)
    clickElement(dom, homeCollapsedBusy.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!)
    const homeExpanded = cardOf(dom, 'bot-patch')
    assert.equal(
      homeExpanded.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.textContent,
      '▾ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas'
    )
    assert.equal(
      homeExpanded.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    const homeBody = homeExpanded.querySelector('.bot-home-collapse-body')
    assert.ok(homeBody)
    assert.equal(homeBody!.querySelector('[data-ctx-readout="bot-patch"]')!.textContent, 'Home · ctx 53,2k / 1,05M')
    assert.equal(
      homeBody!.querySelector('[data-bot-home-miss="bot-patch"]')!.textContent,
      '⚠ 3× cache miss'
    )
    assert.equal(homeExpanded.querySelector('[data-bot-miss-slot="bot-patch"]')!.textContent, '')
    assert.equal(
      homeBody!.querySelector('[data-bot-chart-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.ok(homeBody!.querySelector('.bot-chart-area'))
    assert.ok(homeExpanded.querySelector('.bot-recent-collapse-body'))
    assert.ok(homeExpanded.querySelector('.bot-delegation-dropdown'))
    assert.equal(dom.drawer.hidden, false)

    dom.emitSnapshot(patchSnapshot({ worker: false, delegation: false, tasksDone: 5 }))
    const idleAgain = cardOf(dom, 'bot-patch')
    assert.equal(idleAgain, homeExpanded, 'patchTelemetryDom preserva o mesmo nó do card')
    assertActivityTone(idleAgain, 'idle')
    assert.equal(idleAgain.querySelectorAll('[data-bot-home-collapse-slot]').length, 1)
    assert.equal(idleAgain.querySelectorAll('[data-bot-home-collapse-toggle]').length, 1)
    assert.equal(
      idleAgain.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.textContent,
      '▾ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas'
    )
    assert.equal(
      idleAgain.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.equal(idleAgain.querySelector('.bot-head').querySelector('.bot-ctx-col'), null)
    assert.ok(idleAgain.querySelector('.bot-home-collapse-body'))
    assert.equal(idleAgain.querySelector('[data-ctx-readout="bot-patch"]')!.textContent, 'Home · ctx 53,2k / 1,05M')
    assert.equal(idleAgain.querySelector('[data-bot-miss-slot="bot-patch"]')!.textContent, '')
    assert.equal(idleAgain.querySelector('[data-bot-home-miss="bot-patch"]')!.textContent, '⚠ 3× cache miss')
    assert.equal(
      idleAgain.querySelector('[data-bot-activity-head="bot-patch"]')!.textContent,
      'Home · há 15h (inativa)'
    )
    assert.equal(idleAgain.querySelectorAll('.bot-worker-lines').length, 0)
    assert.equal(idleAgain.querySelectorAll('.bot-delegation-pill-slot').length, 0)
    assert.equal(idleAgain.querySelectorAll('.bot-delegation-dropdown-slot').length, 0)
    assert.equal(
      idleAgain.querySelector('[data-bot-chart-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.ok(idleAgain.querySelector('.bot-chart-area'))
    const idleRecent = idleAgain.querySelector('[data-bot-recent-collapse-toggle="bot-patch"]')
    assert.ok(idleRecent)
    assert.equal(idleRecent!.textContent, '▾ Recente: Chat antigo · Há 16h · 5/5')
    assert.ok(idleAgain.querySelector('.bot-recent-collapse-body'))
    const idleEmbedded = idleAgain.querySelector(
      '[data-task-checklist-slot="bot-chat:chat-patch"][data-task-checklist-surface="recent"]'
    )
    assert.ok(idleEmbedded)
    assert.ok(idleEmbedded!.textContent.includes('5/5'))
    assert.equal(idleEmbedded!.querySelector('.task-checklist-card')!.classList.contains('is-collapsed'), false)
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.textContent.includes('ITEM #160'))

    dom.emitSnapshot(patchSnapshot({ worker: true, delegation: true, tasksDone: 5 }))
    const reBusy = cardOf(dom, 'bot-patch')
    assert.equal(reBusy, idleAgain, 'transições seguem in-place no mesmo nó')
    assert.equal(
      reBusy.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.equal(
      reBusy.querySelector('[data-bot-home-collapse-toggle="bot-patch"]')!.textContent,
      '▾ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas'
    )
    assert.ok(reBusy.querySelector('.bot-home-collapse-body'))
    assert.equal(reBusy.querySelector('[data-bot-home-miss="bot-patch"]')!.textContent, '⚠ 3× cache miss')
    assert.equal(reBusy.querySelector('[data-bot-miss-slot="bot-patch"]')!.textContent, '')
    assert.equal(
      reBusy.querySelector('[data-bot-chart-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.ok(reBusy.querySelector('.bot-chart-area'))
    const reDelegation = reBusy.querySelector('.bot-name-line [data-bot-delegation-slot="bot-patch"]')
    assert.ok(reDelegation)
    assert.equal(
      reDelegation!.querySelector('[data-bot-delegation-toggle="bot-patch"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.equal(reDelegation!.querySelector('.bot-delegation-dropdown'), null)
    assert.ok(reBusy.querySelector('.bot-delegation-dropdown'))
    assert.equal(
      reBusy.querySelector('[data-bot-recent-collapse-toggle="bot-patch"]')!.textContent,
      '▾ Recente: Chat antigo · Há 16h · 5/5'
    )
    assert.ok(reBusy.querySelector('.bot-recent-collapse-body'))
    const activeThreadsReBusy = reBusy.querySelectorAll('.thread.is-worker-active.st-worker-active').length
    const subLinesReBusy = reBusy.querySelectorAll('.bot-worker-sub-line').length
    assert.equal(activeThreadsReBusy + subLinesReBusy, 1)
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.textContent.includes('ITEM #160'))
  } finally {
    dom.dispose()
  }
})

test('Regressão Desvio 1: worker concluído não vira "1 worker ativo" e pílula de escopo não duplica o cabeçalho', async () => {
  const doneHome = homeRef('chat-home-reg-done', NOW - 19 * HOUR)
  const doneBot = makeBot({
    id: 'bot-reg-done',
    name: 'Bot Concluído',
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: doneHome,
    latestChat: doneHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    activeWorkers: [
      worker('ctx_reg_done', {
        parentBotId: 'bot-reg-done',
        parentBotName: 'Bot Concluído',
        state: 'succeeded',
        title: 'Worker concluído'
      })
    ],
    lastActivityAtMs: NOW - 19 * HOUR,
    lastActivityAt: brt(NOW - 19 * HOUR)
  })
  const activeHome = homeRef('chat-home-reg-active', NOW - 15 * HOUR)
  const activeBot = makeBot({
    id: 'bot-reg-active',
    name: 'Bot Worker Ativo',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: activeHome,
    latestChat: activeHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    activeWorkers: [
      worker('ctx_reg_active', {
        parentBotId: 'bot-reg-active',
        parentBotName: 'Bot Worker Ativo',
        state: 'working',
        title: 'Worker ativo',
        startedAtMs: NOW - 65_000
      })
    ],
    lastActivityAtMs: NOW - 30_000
  })
  const chatHome = homeRef('chat-home-reg-chat', NOW - 15 * HOUR)
  const chatBot = makeBot({
    id: 'bot-reg-chat',
    name: 'Bot Chat Ativo',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: chatHome,
    latestChat: chatHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    recentNonHomeChat: recentChat({
      sessionId: 'chat-reg',
      chatId: 'chat-reg',
      title: 'Chat ativo',
      activityAtMs: NOW - 2 * 60_000,
      lastActivityAtMs: NOW - 2 * 60_000,
      activityAt: brt(NOW - 2 * 60_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    })
  })
  const dom = createDom(makeSnapshot([doneBot, activeBot, chatBot]))
  try {
    await mountPanelFrame(dom, 'regressao-desvio-1')

    const doneCard = cardOf(dom, 'bot-reg-done')
    assert.equal(
      doneCard.querySelector('[data-bot-activity-head="bot-reg-done"]')!.textContent,
      'Home · há 19h (inativa)'
    )
    assert.equal(doneCard.textContent.includes('1 worker ativo'), false)
    assert.equal(doneCard.textContent.includes('ativo agora'), false)
    assert.equal(doneCard.querySelectorAll('.bot-scope-count, .bot-scope-fixed').length, 0)
    assert.ok(doneCard.querySelector('.thread.st-done'))

    const activeCard = cardOf(dom, 'bot-reg-active')
    assert.equal(activeCard.querySelector('[data-bot-activity-head="bot-reg-active"]')!.textContent, '⚡ 1 worker ativo')
    assert.equal((activeCard.textContent.match(/1 worker ativo/g) ?? []).length, 1)
    assert.equal(activeCard.textContent.includes('ativo agora'), false)
    assert.equal(activeCard.querySelectorAll('.bot-scope-count, .bot-scope-fixed').length, 0)

    const chatCard = cardOf(dom, 'bot-reg-chat')
    assert.equal(chatCard.querySelector('[data-bot-activity-head="bot-reg-chat"]')!.textContent, '● Novo chat ativo')
    assert.equal(chatCard.textContent.includes('ativo agora'), false)
    assert.equal(chatCard.textContent.includes('1 chat paralelo'), false)
    assert.equal(chatCard.querySelectorAll('.bot-scope-count, .bot-scope-fixed').length, 0)
  } finally {
    dom.dispose()
  }
})

test('Regressão Desvio 2: chat-pai ativo usa tom azul, tempo discreto sem ○ e nunca st-work verde', async () => {
  const buildSnapshotFor = (language: 'pt-BR' | 'en'): TelemetrySnapshot => {
    const home = homeRef('chat-home-reg-child', NOW - 15 * HOUR)
    const bot = makeBot({
      id: 'bot-reg-child',
      name: 'Bot Chat Filho',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: home,
      latestChat: home,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: home501Rounds(0),
      modelContextLimit: HOME_CAP,
      activeWorkers: [
        worker('session:bot-reg-child:chat-filho', {
          parentBotId: 'bot-reg-child',
          parentBotName: 'Bot Chat Filho',
          kind: 'session',
          state: 'working',
          chatId: 'chat-filho',
          title: 'Chat filho ativo',
          fullTitle: 'Chat filho ativo',
          startedAtMs: NOW - 65_000,
          stateStartedAtMs: NOW - 65_000
        })
      ]
    })
    return makeSnapshot([bot], { language })
  }

  for (const [language, expectedLabel, expectedPill] of [
    ['pt-BR', '· há 1m', '● Novo chat ativo'],
    ['en', '· 1m ago', '● Active chat']
  ] as const) {
    const dom = createDom(buildSnapshotFor(language))
    try {
      await mountPanelFrame(dom, `regressao-desvio-2-${language}`)
      const card = cardOf(dom, 'bot-reg-child')
      const thread = card.querySelector('.thread.session.is-chat-active.st-chat-active')
      assert.ok(thread, `${language}: thread.session ativo deveria ter classes azuis`)
      assert.equal(thread!.classList.contains('st-work'), false)
      const state = thread!.querySelector('.bot-secondary-chat-state.bot-secondary-chat-time')
      assert.ok(state)
      assert.equal(state!.classList.contains('is-chat-active'), true)
      assert.equal(state!.textContent, expectedLabel)
      assert.equal(state!.textContent.includes('○'), false)
      assert.equal(thread!.querySelector('.bot-secondary-chat-row')!.getAttribute('data-chat-kind'), 'chat')
      assert.equal(thread!.textContent.includes('Executando'), false)
      assert.equal(thread!.textContent.includes('Working'), false)
      assert.equal(card.querySelectorAll('.thread.session.st-work').length, 0)
      assert.equal(card.querySelector('[data-bot-activity-head="bot-reg-child"]')!.textContent, expectedPill)
      assert.equal(card.textContent.includes('ativo agora'), false)
    } finally {
      dom.dispose()
    }
  }
})

test('Regressão Desvio 3: worker ativo usa tom verde saudável, ⚡ WORKER + ● rodando/● running e não duplica em .bot-worker-sub-line', async () => {
  const buildSnapshotFor = (language: 'pt-BR' | 'en'): TelemetrySnapshot => {
    const home = homeRef('chat-home-reg-worker', NOW - 15 * HOUR)
    const bot = makeBot({
      id: 'bot-reg-worker',
      name: 'Bot Worker',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: home,
      latestChat: home,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: home501Rounds(0),
      modelContextLimit: HOME_CAP,
      activeWorkers: [
        worker('ctx_reg_worker', {
          parentBotId: 'bot-reg-worker',
          parentBotName: 'Bot Worker',
          state: 'working',
          title: 'Worker ativo unificado',
          startedAtMs: NOW - 65_000
        })
      ]
    })
    return makeSnapshot([bot], { language })
  }

  for (const [language, expectedLabel] of [
    ['pt-BR', '● rodando · 1m'],
    ['en', '● running · 1m']
  ] as const) {
    const dom = createDom(buildSnapshotFor(language))
    try {
      await mountPanelFrame(dom, `regressao-desvio-3-${language}`)
      const card = cardOf(dom, 'bot-reg-worker')
      const thread = card.querySelector('.thread.is-worker-active.st-worker-active')
      assert.ok(thread, `${language}: thread de worker ativo deveria ter classes verdes saudáveis`)
      const cardTone = card.getAttribute('data-activity-tone')
      assert.equal(cardTone, 'worker')
      const avatar = card.querySelector('.bot-avatar-hit')
      assert.ok(avatar)
      assert.equal(avatar!.getAttribute('data-activity-tone'), 'worker')
      const dot = card.querySelector('.bot-status-dot')
      assert.ok(dot)
      assert.equal(dot!.getAttribute('data-activity-tone'), 'worker')
      assert.equal(thread!.classList.contains('st-work'), false)
      assert.equal(thread!.querySelector('.bot-worker-sub-tag')!.textContent, '⚡ WORKER #1')
      assert.equal(thread!.querySelectorAll('.bot-worker-sub-tag').length, 1)
      assert.equal(thread!.textContent.includes('⚙ Worker'), false)
      const state = thread!.querySelector('.thread-state.st-worker-active')
      assert.ok(state)
      assert.equal(state!.textContent, expectedLabel)
      assert.equal(thread!.textContent.includes('Executando'), false)
      assert.equal(thread!.textContent.includes('Working'), false)
      assert.equal(card.querySelectorAll('.bot-worker-sub-line').length, 0)
      assert.equal(card.querySelectorAll('.bot-worker-lines').length, 0)
      assert.equal(card.querySelectorAll('.thread.st-work').length, 0)
    } finally {
      dom.dispose()
    }
  }
})

function edgeChartSnapshot(): TelemetrySnapshot {
  const homeId = 'chat-home-bot-edge-chart'
  const home = homeRef(homeId, NOW - 60_000)
  const sessionSeries: TokenRoundSeries = {
    rounds: [
      {
        atMs: NOW - 20_000,
        input: 1_000,
        cacheRead: 49_000,
        cacheWrite: 0,
        context: 50_000,
        output: 100
      }
    ],
    total: 1,
    medianContext: 50_000,
    peakContext: 50_000,
    peakRound: 1,
    lastContext: 50_000,
    missCount: 0
  }
  const chartBot = makeBot({
    id: 'bot-edge-chart',
    name: 'Bot Edge Chart',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: home,
    latestChat: home,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: roundsSeries(3, 50_000, NOW - 30_000),
    modelContextLimit: HOME_CAP,
    activeWorkers: [
      homeSession('bot-edge-chart', 'Bot Edge Chart', { chatId: homeId }),
      worker('session:bot-edge-chart:handoff-chat', {
        parentBotId: 'bot-edge-chart',
        parentBotName: 'Bot Edge Chart',
        kind: 'session',
        chatId: 'handoff-chat',
        homeChat: false,
        state: 'working',
        rawState: 'working',
        title: 'Dev: Handoff em execução',
        fullTitle: 'Dev: Handoff em execução',
        startedAtMs: NOW - 60_000,
        stateStartedAtMs: NOW - 60_000,
        rounds: sessionSeries
      })
    ]
  })
  return makeSnapshot([chartBot])
}

test('Item 162 edge 2: gráfico interno de thread/chat inicia recolhido, abre no clique e recolhe em visibilitychange/pagehide junto com o da Home', async () => {
  const dom = createDom(edgeChartSnapshot())
  try {
    dom.setVisibility('visible', false)
    await mountPanelFrame(dom, 'edge-thread-chart')
    const threadKey = 'session:bot-edge-chart:handoff-chat'
    let card = cardOf(dom, 'bot-edge-chart')
    const homeToggle = card.querySelector('[data-bot-chart-toggle="bot-edge-chart"]')
    assert.ok(homeToggle)
    assert.equal(homeToggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 0)

    const threadPillSelector = `.thread[data-thread-key="${threadKey}"] [data-toggle-thread-chart="${threadKey}"]`
    assert.ok(card.querySelector(threadPillSelector))
    assert.equal(card.querySelector(threadPillSelector)!.getAttribute('aria-expanded'), 'false')
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 0)
    assert.equal(card.querySelector(`.thread[data-thread-key="${threadKey}"] .worker-telemetry`), null)

    clickElement(dom, card.querySelector(threadPillSelector)!)
    card = cardOf(dom, 'bot-edge-chart')
    assert.equal(card.querySelector(threadPillSelector)!.getAttribute('aria-expanded'), 'true')
    assert.ok(card.querySelector(`.thread[data-thread-key="${threadKey}"] .thread-chart-panel`))
    assert.ok(
      card.querySelector(`.thread[data-thread-key="${threadKey}"] .thread-chart-telemetry`)
    )
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 1)
    assert.equal(card.querySelector(`.thread[data-thread-key="${threadKey}"] .worker-telemetry`), null)

    clickElement(dom, card.querySelector('[data-bot-chart-toggle="bot-edge-chart"]')!)
    card = cardOf(dom, 'bot-edge-chart')
    assert.equal(
      card.querySelector('[data-bot-chart-toggle="bot-edge-chart"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 2)

    dom.setVisibility('hidden', true)
    card = cardOf(dom, 'bot-edge-chart')
    assert.equal(
      card.querySelector('[data-bot-chart-toggle="bot-edge-chart"]')!.getAttribute('aria-expanded'),
      'false'
    )
    assert.equal(card.querySelector(threadPillSelector)!.getAttribute('aria-expanded'), 'false')
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 0)

    dom.setVisibility('visible', true)
    card = cardOf(dom, 'bot-edge-chart')
    clickElement(dom, card.querySelector('[data-bot-chart-toggle="bot-edge-chart"]')!)
    card = cardOf(dom, 'bot-edge-chart')
    clickElement(dom, card.querySelector(threadPillSelector)!)
    card = cardOf(dom, 'bot-edge-chart')
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 2)

    // patchTelemetryDom (mesma revisão) reconcilia in-place sem fechar o painel do Gráfico.
    const sameRevision = JSON.parse(JSON.stringify(edgeChartSnapshot())) as TelemetrySnapshot
    dom.emitSnapshot(sameRevision)
    card = cardOf(dom, 'bot-edge-chart')
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 2)
    assert.equal(card.querySelector(threadPillSelector)!.getAttribute('aria-expanded'), 'true')
    assert.ok(card.querySelector(`.thread[data-thread-key="${threadKey}"] .thread-chart-panel`))

    dom.emitPageHide()
    card = cardOf(dom, 'bot-edge-chart')
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 0)
    assert.equal(
      card.querySelector('[data-bot-chart-toggle="bot-edge-chart"]')!.getAttribute('aria-expanded'),
      'false'
    )
    assert.equal(card.querySelector(threadPillSelector)!.getAttribute('aria-expanded'), 'false')

    const next = JSON.parse(JSON.stringify(edgeChartSnapshot())) as TelemetrySnapshot
    next.revision = 2
    next.generatedAtMs = NOW + 1_000
    dom.emitSnapshot(next)
    card = cardOf(dom, 'bot-edge-chart')
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 0)
    assert.equal(
      card.querySelector('[data-bot-chart-toggle="bot-edge-chart"]')!.getAttribute('aria-expanded'),
      'false'
    )
    const refreshedThreadPill = card.querySelector(threadPillSelector)
    if (refreshedThreadPill) {
      assert.equal(refreshedThreadPill.getAttribute('aria-expanded'), 'false')
    }
  } finally {
    dom.setVisibility('hidden', true)
    dom.dispose()
  }
})

function edgePolishSnapshot(): TelemetrySnapshot {
  const longPedido =
    'Revisar o pedido do card com reticências limpas sem cortar palavra ao meio no meio do texto exibido, mantendo o restante do contexto para garantir que o truncamento aconteça de forma legível no card do bot FIM-PEDIDO'
  const shortPedido = 'Ajustar o card do bot'
  const externalHome = homeRef('chat-home-edge-external', NOW - 15 * HOUR)
  const externalSender = makeBot({
    id: 'bot-edge-external',
    name: 'Edge Externo',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: externalHome,
    latestChat: externalHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: cleanSeries(NOW - HOUR),
    modelContextLimit: HOME_CAP,
    openItemsCount: 1,
    lastActivityAtMs: NOW - 15 * HOUR
  })
  const externalTarget = makeBot({
    id: 'bot-edge-ext-target',
    name: 'Alvo-Edge',
    folder: 'alvo-edge',
    liveState: 'working',
    activeWorkers: [
      worker('ctx_edge_170', {
        parentBotId: 'bot-edge-ext-target',
        parentBotName: 'Alvo-Edge',
        itemNumber: 170,
        title: 'Executar item 170 no alvo',
        state: 'working',
        startedAtMs: NOW - 60_000
      })
    ]
  })
  const externalItem = item160({
    number: 170,
    title: 'Item delegado externo',
    ownerBotId: 'bot-edge-external',
    ownerBotName: 'Edge Externo',
    assigneeBotName: 'Alvo-Edge',
    linkedDispatches: ['ctx_edge_170']
  })

  const localHome = homeRef('chat-home-edge-local', NOW - 15 * HOUR)
  const localSender = makeBot({
    id: 'bot-edge-local',
    name: 'Edge Local',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: localHome,
    latestChat: localHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: cleanSeries(NOW - HOUR),
    modelContextLimit: HOME_CAP,
    openItemsCount: 1,
    lastActivityAtMs: NOW - 20_000,
    activeWorkers: [
      worker('ctx_edge_local', {
        parentBotId: 'bot-edge-local',
        parentBotName: 'Edge Local',
        title: 'Worker local edge',
        state: 'working',
        startedAtMs: NOW - 60_000
      })
    ]
  })
  const localTarget = makeBot({
    id: 'bot-edge-local-target',
    name: 'Alvo-Local-Edge',
    folder: 'alvo-local-edge',
    liveState: 'working',
    activeWorkers: [
      worker('ctx_edge_171', {
        parentBotId: 'bot-edge-local-target',
        parentBotName: 'Alvo-Local-Edge',
        itemNumber: 171,
        title: 'Executar item 171 no alvo',
        state: 'working',
        startedAtMs: NOW - 60_000
      })
    ]
  })
  const localItem = item160({
    number: 171,
    title: 'Item local com delegação',
    ownerBotId: 'bot-edge-local',
    ownerBotName: 'Edge Local',
    assigneeBotName: 'Alvo-Local-Edge',
    linkedDispatches: ['ctx_edge_171']
  })

  const longHome = homeRef('chat-home-edge-long', NOW - 30 * 60_000)
  const longBot = makeBot({
    id: 'bot-edge-long',
    name: 'Edge Longo',
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: longHome,
    latestChat: longHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: cleanSeries(NOW - HOUR),
    modelContextLimit: HOME_CAP,
    chatLastAsked: longPedido,
    recentNonHomeChat: recentChat({
      sessionId: 'chat-edge-long',
      chatId: 'chat-edge-long',
      title: 'Chat antigo longo'
    }),
    lastActivityAtMs: NOW - 30 * 60_000
  })
  const shortHome = homeRef('chat-home-edge-short', NOW - 30 * 60_000)
  const shortBot = makeBot({
    id: 'bot-edge-short',
    name: 'Edge Curto',
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: shortHome,
    latestChat: shortHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: cleanSeries(NOW - HOUR),
    modelContextLimit: HOME_CAP,
    chatLastAsked: shortPedido,
    recentNonHomeChat: recentChat({
      sessionId: 'chat-edge-short',
      chatId: 'chat-edge-short',
      title: 'Chat antigo curto'
    }),
    lastActivityAtMs: NOW - 30 * 60_000
  })

  const edges: FlowEdge[] = [
    edge({
      id: 'stage:local:bot-edge-external:170:autor',
      fromBotId: 'bot-edge-external',
      toBotId: 'bot-edge-ext-target',
      itemNumber: 170
    }),
    edge({
      id: 'worker:ctx_edge_170',
      fromBotId: 'bot-edge-external',
      toBotId: 'bot-edge-ext-target',
      itemNumber: 170,
      kind: 'worker-delegation',
      label: 'ctx_edge_170 · Local'
    }),
    edge({
      id: 'stage:local:bot-edge-local:171:autor',
      fromBotId: 'bot-edge-local',
      toBotId: 'bot-edge-local-target',
      itemNumber: 171
    }),
    edge({
      id: 'worker:ctx_edge_171',
      fromBotId: 'bot-edge-local',
      toBotId: 'bot-edge-local-target',
      itemNumber: 171,
      kind: 'worker-delegation',
      label: 'ctx_edge_171 · Local'
    })
  ]
  return makeSnapshot(
    [externalSender, externalTarget, localSender, localTarget, longBot, shortBot],
    { items: [externalItem, localItem], edges }
  )
}

test('Item 162 edge 3: avatar neutro só com delegação externa, ativo com worker local, Pedido curto/longo e tag única ⚡ WORKER #N', async () => {
  const dom = createDom(edgePolishSnapshot())
  try {
    await mountPanelFrame(dom, 'edge-polish')

    const external = cardOf(dom, 'bot-edge-external')
    assertActivityTone(external, 'idle')
    assert.equal(external.querySelector('.bot-status-dot.st-idle') !== null, true)
    assert.equal(external.querySelector('.bot-status-dot.st-work'), null)
    assert.equal(external.querySelector('.bot-status-dot.st-rev'), null)
    assert.equal(external.querySelector('.bot-status-dot.st-wait'), null)
    assert.equal(external.getAttribute('data-bot-visual-state'), 'idle')
    assert.ok(external.querySelector('.bot-name-line .bot-delegation-toggle'))
    const externalToggle = external.querySelector('.bot-delegation-toggle')!
    assert.ok(externalToggle.textContent.includes('Alvo-Edge'))
    assert.ok(externalToggle.textContent.includes('⚡ 1w'))
    assert.equal(externalToggle.textContent.includes('Em execução via'), false)
    assert.equal(external.querySelectorAll('.bot-state-work').length, 0)

    const local = cardOf(dom, 'bot-edge-local')
    assertActivityTone(local, 'worker')
    assert.ok(local.querySelector('.bot-status-dot.st-work'))
    assert.ok(local.querySelector('.bot-name-line .bot-delegation-toggle'))
    const localToggle = local.querySelector('.bot-delegation-toggle')!
    assert.ok(localToggle.textContent.includes('Alvo-Local-Edge'))
    assert.ok(localToggle.textContent.includes('⚡ 1w'))
    assert.equal(localToggle.textContent.includes('Em execução via'), false)
    const localThread = local.querySelector('.thread.is-worker-active.st-worker-active')
    assert.ok(localThread)
    assert.equal(localThread!.querySelectorAll('.bot-worker-sub-tag').length, 1)
    assert.equal(localThread!.querySelector('.bot-worker-sub-tag')!.textContent, '⚡ WORKER #1')
    assert.equal(localThread!.textContent.includes('⚙ Worker'), false)

    const longCard = cardOf(dom, 'bot-edge-long')
    const longToggle = longCard.querySelector('[data-bot-home-collapse-toggle="bot-edge-long"]')
    assert.ok(longToggle)
    assert.equal(
      longCard.querySelector('.bot-home-prompt-text'),
      null,
      'Home recolhida por padrão não deve expor o Pedido antes da expansão'
    )
    clickElement(dom, longToggle!)
    const longExpanded = cardOf(dom, 'bot-edge-long')
    const longText = longExpanded.querySelector('.bot-home-prompt-text')!.textContent
    assert.equal(longText.endsWith('…'), true)
    assert.equal(Array.from(longText).length <= 120, true)
    assert.equal(longText.includes('FIM-PEDIDO'), false)
    assert.equal(longText.startsWith('Revisar o pedido do card'), true)
    assert.ok(
      (longExpanded.querySelector('.bot-home-prompt')!.getAttribute('title') ?? '').includes('FIM-PEDIDO')
    )

    const shortCard = cardOf(dom, 'bot-edge-short')
    const shortToggle = shortCard.querySelector('[data-bot-home-collapse-toggle="bot-edge-short"]')
    assert.ok(shortToggle)
    clickElement(dom, shortToggle!)
    const shortExpanded = cardOf(dom, 'bot-edge-short')
    const shortText = shortExpanded.querySelector('.bot-home-prompt-text')!.textContent
    assert.equal(shortText, 'Ajustar o card do bot')
    assert.equal(shortText.includes('…'), false)
  } finally {
    dom.dispose()
  }
})

function evaluateScenarioChecks(
  dom: PanelDom,
  checks: Array<Record<string, any>>
): Array<{ id: string; ok: boolean; issues: string[] }> {
  return checks.map((check) => {
    const issues: string[] = []
    let scopeEl: MockNode | null = null
    if (check.scopeBot) {
      scopeEl = dom.root.querySelector(`.bot-card[data-bot-card="${check.scopeBot}"]`)
      if (!scopeEl) issues.push(`card do bot ausente: ${check.scopeBot}`)
    }
    const searchRoot = check.scopeBot ? scopeEl : dom.root
    let nodes: MockNode[] = []
    if (searchRoot) {
      nodes = searchRoot.querySelectorAll(String(check.selector))
      if (scopeEl && scopeEl.matches(String(check.selector))) nodes.unshift(scopeEl)
    }
    const count = nodes.length
    const texts = nodes.map((node) => node.textContent.replace(/\s+/g, ' ').trim())
    const combined = texts.join(' | ')
    if (check.count !== undefined && count !== check.count) {
      issues.push(`count ${count} !== ${check.count}`)
    }
    if (check.minCount !== undefined && count < check.minCount) {
      issues.push(`count ${count} < ${check.minCount}`)
    }
    if (check.maxCount !== undefined && count > check.maxCount) {
      issues.push(`count ${count} > ${check.maxCount}`)
    }
    for (const needle of (check.textIncludes ?? []) as string[]) {
      if (!combined.includes(needle)) issues.push(`texto não contém "${needle}"`)
    }
    for (const needle of (check.textNotIncludes ?? []) as string[]) {
      if (combined.includes(needle)) issues.push(`texto contém "${needle}"`)
    }
    for (const [name, value] of Object.entries(
      (check.attrs ?? {}) as Record<string, string>
    )) {
      if (!nodes.some((node) => node.getAttribute(name) === value)) {
        issues.push(`atributo ${name} !== ${value}`)
      }
    }
    for (const [name, needle] of Object.entries(
      (check.attrIncludes ?? {}) as Record<string, string>
    )) {
      if (!nodes.some((node) => (node.getAttribute(name) ?? '').includes(needle))) {
        issues.push(`atributo ${name} não contém "${needle}"`)
      }
    }
    for (const [name, needle] of Object.entries(
      (check.attrNotIncludes ?? {}) as Record<string, string>
    )) {
      if (nodes.some((node) => (node.getAttribute(name) ?? '').includes(needle))) {
        issues.push(`atributo ${name} contém "${needle}"`)
      }
    }
    return { id: String(check.id ?? check.selector), ok: issues.length === 0, issues }
  })
}

test('UI Audit fixtures: cenários e checks anti-regressão renderizam sem falhas no painel real', async () => {
  const scenarios = loadScenarios()
  const validatedIds = [
    'clean-home-idle',
    'worker-plus-chat-running',
    'parallel-chat-running',
    'home-active-with-chart',
    'narrow-vs-wide',
    'light-theme-and-en',
    'bot-card-visibility'
  ]
  const realDateNow = Date.now
  for (const scenario of scenarios) {
    if (!validatedIds.includes(scenario.id)) continue
    const dom = createDom(scenario.snapshot as unknown as TelemetrySnapshot, {
      roundDetailsBySession: scenario.roundDetailsBySession as
        | Record<string, unknown>
        | undefined
    })
    Date.now = () => scenario.nowMs
    try {
      await mountPanelFrame(dom, `fixture-${scenario.id}`)
      for (const dispatchId of scenario.setup?.expandThreads ?? []) {
        const toggle = dom.root.querySelector(
          `.thread[data-thread-key="${dispatchId}"] .thread-toggle`
        )
        assert.ok(toggle, `${scenario.id}: toggle da thread ausente para ${dispatchId}`)
        clickElement(dom, toggle!)
      }
      for (const probe of getClickProbes(scenario.id) as Array<Record<string, any>>) {
        if (probe.kind !== 'static' && probe.kind !== 'toggle') continue
        const el = dom.root.querySelector(String(probe.selector))
        assert.ok(el, `${scenario.id}: probe ${probe.id} não encontrou ${probe.selector}`)
        clickElement(dom, el!)
      }
      for (const botId of scenario.setup?.expandCharts ?? []) {
        const toggle = dom.root.querySelector(
          `.bot-card[data-bot-card="${botId}"] [data-bot-chart-toggle]`
        )
        assert.ok(toggle, `${scenario.id}: toggle de gráfico ausente para ${botId}`)
        clickElement(dom, toggle!)
      }
      for (const selector of scenario.setup?.clickAfterProbes ?? []) {
        if (String(selector).includes('[data-toggle-thread-tasks]')) continue
        const el = dom.root.querySelector(String(selector))
        assert.ok(el, `${scenario.id}: alvo pós-probes ausente para ${selector}`)
        clickElement(dom, el!)
      }
      for (const probe of getRoundDetailProbes(scenario.id)) {
        const el = dom.root.querySelector(String(probe.selector))
        assert.ok(el, `${scenario.id}: probe ${probe.id} não encontrou ${probe.selector}`)
        clickElement(dom, el!)
        for (
          let turn = 0;
          turn < 12 && !dom.root.querySelector('.round-tools-popover .round-tool-row');
          turn += 1
        ) {
          await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
        }
      }
      const results = evaluateScenarioChecks(dom, scenario.checks as Array<Record<string, any>>)
      const failed = results.filter((result) => !result.ok)
      assert.equal(
        failed.length,
        0,
        `${scenario.id}: checks falharam: ${failed
          .map((failure) => `${failure.id} [${failure.issues.join('; ')}]`)
          .join(' | ')}`
      )
      for (const botId of scenario.expectedBotIds as string[]) {
        assert.ok(dom.root.querySelector(`[data-bot-card="${botId}"]`), `${scenario.id}: bot ${botId} ausente`)
      }
      if (scenario.id === 'bot-card-visibility') {
        for (const selector of BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS) {
          assert.ok(dom.root.querySelector(selector), `bot-card-visibility: elemento ${selector} ausente`)
        }
      }
      assert.equal(
        /Home limpa|Clean Home|bot-clean-home/.test(dom.root.innerHTML),
        false,
        `${scenario.id}: legado Home limpa reapareceu`
      )
    } finally {
      Date.now = realDateNow
      dom.dispose()
    }
  }
})
