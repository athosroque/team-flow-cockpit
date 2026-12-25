// Reconciliacao leve de DOM (sem bibliotecas) para atualizar o painel e o drawer no lugar:
// preserva os nos sob o cursor (tooltip/balo de hover), dropdowns, foco e scroll em vez de
// substituir innerHTML inteiro a cada snapshot.

function isElementNode(node: Node | null | undefined): node is Element {
  return Boolean(node && node.nodeType === 1)
}

/** `true` quando o container e um DOM real (o mock de testes em string cai no fallback). */
export function canMorphDom(container: unknown): container is Element {
  if (!container || typeof container !== 'object') return false
  const candidate = container as Partial<Element> & { ownerDocument?: Document | null }
  return (
    candidate.nodeType === 1 &&
    typeof candidate.appendChild === 'function' &&
    typeof candidate.insertBefore === 'function' &&
    typeof candidate.removeChild === 'function' &&
    Boolean(candidate.ownerDocument)
  )
}

export function domKeyOf(element: Element): string | null {
  const explicit = element.getAttribute('data-dom-key')
  if (explicit && explicit.trim()) return explicit.trim()
  const id = element.getAttribute('id')
  if (id && id.trim()) return `#${id.trim()}`
  return null
}

function sameElementKind(existing: Node, incoming: Node): boolean {
  if (existing.nodeType !== incoming.nodeType) return false
  if (!isElementNode(existing) || !isElementNode(incoming)) return true
  return existing.tagName === incoming.tagName
}

function unkeyedCompatible(existing: Node, incoming: Node): boolean {
  if (!sameElementKind(existing, incoming)) return false
  if (!isElementNode(existing) || !isElementNode(incoming)) return true
  return (existing.getAttribute('class') ?? '') === (incoming.getAttribute('class') ?? '')
}

/**
 * Sincroniza atributos sem tocar no que nao mudou (em especial `title`, para nao fechar
 * o balao de hover) e preserva `<details open>` aberto pelo usuario quando o HTML novo
 * nao declara `open`.
 */
export function syncElementAttributes(existing: Element, incoming: Element): void {
  const incomingNames = new Set<string>()
  for (const attribute of Array.from(incoming.attributes)) {
    incomingNames.add(attribute.name)
    if (existing.getAttribute(attribute.name) !== attribute.value) {
      existing.setAttribute(attribute.name, attribute.value)
    }
  }
  const preserveDetailsOpen =
    existing.tagName === 'DETAILS' && !incoming.hasAttribute('open')
  for (const attribute of Array.from(existing.attributes)) {
    if (incomingNames.has(attribute.name)) continue
    if (preserveDetailsOpen && attribute.name === 'open') continue
    existing.removeAttribute(attribute.name)
  }
}

function morphTextNode(existing: Text, incoming: Text): void {
  if (existing.nodeValue !== incoming.nodeValue) existing.nodeValue = incoming.nodeValue
}

/**
 * Reconcilia os filhos de `parent` com os filhos de `incomingParent`, reutilizando nos
 * existentes por chave estavel (`data-dom-key`/`id`) ou por posicao/tag.
 */
export function morphChildren(parent: Node, incomingParent: Node): void {
  const existingChildren = Array.from(parent.childNodes)
  const used = new Set<Node>()
  const keyed = new Map<string, Node>()
  for (const child of existingChildren) {
    if (!isElementNode(child)) continue
    const key = domKeyOf(child)
    if (key && !keyed.has(key)) keyed.set(key, child)
  }
  const incomingChildren = Array.from(incomingParent.childNodes)
  let cursor: Node | null = parent.firstChild

  const findUnkeyedMatch = (incoming: Node): Node | null => {
    let scan = cursor
    while (scan) {
      if (!used.has(scan) && !(isElementNode(scan) && domKeyOf(scan))) {
        if (unkeyedCompatible(scan, incoming)) return scan
      }
      scan = scan.nextSibling
    }
    return null
  }

  for (const incoming of incomingChildren) {
    let match: Node | null = null
    if (isElementNode(incoming)) {
      const key = domKeyOf(incoming)
      if (key) {
        const candidate = keyed.get(key) ?? null
        if (candidate && !used.has(candidate) && sameElementKind(candidate, incoming)) {
          match = candidate
        }
      } else {
        if (
          cursor &&
          !used.has(cursor) &&
          !(isElementNode(cursor) && domKeyOf(cursor)) &&
          unkeyedCompatible(cursor, incoming)
        ) {
          match = cursor
        } else {
          match = findUnkeyedMatch(incoming)
        }
      }
    } else if (incoming.nodeType === 3 || incoming.nodeType === 8) {
      if (cursor && !used.has(cursor) && sameElementKind(cursor, incoming)) {
        match = cursor
      } else {
        match = findUnkeyedMatch(incoming)
      }
    }

    if (match) {
      used.add(match)
      if (isElementNode(match) && isElementNode(incoming)) {
        morphElement(match, incoming)
      } else if (match.nodeType === 3 && incoming.nodeType === 3) {
        morphTextNode(match as Text, incoming as Text)
      } else if (match.nodeType === 8 && incoming.nodeType === 8) {
        if (match.nodeValue !== incoming.nodeValue) match.nodeValue = incoming.nodeValue
      }
      if (match !== cursor) parent.insertBefore(match, cursor)
      cursor = match.nextSibling
    } else {
      const clone = incoming.cloneNode(true)
      parent.insertBefore(clone, cursor)
      used.add(clone)
      cursor = clone.nextSibling
    }
  }

  for (const child of existingChildren) {
    if (!used.has(child) && child.parentNode === parent) {
      parent.removeChild(child)
    }
  }
}

/** Atualiza um elemento existente com o conteudo de outro de mesma tag, sem trocar o no. */
export function morphElement(existing: Element, incoming: Element): void {
  if (existing.tagName !== incoming.tagName) {
    throw new Error(`morphElement: tags diferentes (${existing.tagName} != ${incoming.tagName})`)
  }
  syncElementAttributes(existing, incoming)
  morphChildren(existing, incoming)
}

function ownerDocumentOf(container: Element, explicit?: Document | null): Document | null {
  if (explicit) return explicit
  if (container.ownerDocument) return container.ownerDocument
  return typeof document !== 'undefined' ? document : null
}

/**
 * Substitui o conteudo de `container` pelo HTML informado preservando os nos que
 * continuam existindo. Em DOM real reconcilia; em ambientes sem DOM real (mocks de
 * teste) cai para `innerHTML`.
 */
export function patchContainerHtml(container: Element, html: string, doc?: Document | null): void {
  const targetDoc = canMorphDom(container) ? ownerDocumentOf(container, doc) : null
  if (!targetDoc || typeof targetDoc.createElement !== 'function') {
    ;(container as unknown as { innerHTML: string }).innerHTML = html
    return
  }
  const template = targetDoc.createElement('template') as HTMLTemplateElement
  if (template && 'content' in template) {
    template.innerHTML = html
    if (template.content && template.content.childNodes) {
      morphChildren(container, template.content)
      return
    }
  }
  const holder = targetDoc.createElement('div')
  holder.innerHTML = html
  if (!canMorphDom(holder)) {
    ;(container as unknown as { innerHTML: string }).innerHTML = html
    return
  }
  morphChildren(container, holder)
}
