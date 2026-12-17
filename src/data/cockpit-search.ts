import type { BotNode, TaskFlowItem } from '../types'
import type { PanelLocale } from './i18n'

export interface RepoFilterOption {
  name: string
  openCount: number
}

export interface SearchBarState {
  query: string
  repoFilter: string
  repos: readonly RepoFilterOption[]
  totalMatches?: number
}

const DIACRITICS = /[\u0300-\u036f]/g
const PR_NUMBER_TERM = /^pr#(\d+)$/
const HASH_NUMBER_TERM = /^#(\d+)$/
const DIGITS_TERM = /^\d+$/
const PR_TERM_WITH_NEXT = /^#?\d+$/

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function escapeSearchHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function normalizeSearchQuery(q: string | null | undefined): string {
  return String(q ?? '')
    .normalize('NFD')
    .replace(DIACRITICS, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeRepoFilter(repoFilter?: string | null): string {
  const normalized = normalizeSearchQuery(repoFilter)
  return normalized === '' || normalized === 'all' ? '' : normalized
}

export function extractRepoOptions(items: readonly TaskFlowItem[]): RepoFilterOption[] {
  const byKey = new Map<string, RepoFilterOption>()
  for (const item of items) {
    const clean = String(item.repoName ?? '').trim()
    if (!clean) continue
    const key = clean.toLowerCase()
    let option = byKey.get(key)
    if (!option) {
      option = { name: clean, openCount: 0 }
      byKey.set(key, option)
    }
    if (item.status !== 'done') option.openCount += 1
  }
  return Array.from(byKey.values()).sort((a, b) =>
    a.name.toLowerCase().localeCompare(b.name.toLowerCase())
  )
}

function tokenizeSearchQuery(query: string): string[] {
  const normalized = normalizeSearchQuery(query)
  if (!normalized) return []
  const raw = normalized.split(' ')
  const terms: string[] = []
  for (let index = 0; index < raw.length; index += 1) {
    const term = raw[index]
    if (term === 'pr' && index + 1 < raw.length && PR_TERM_WITH_NEXT.test(raw[index + 1])) {
      const next = raw[index + 1].replace(/^#/, '')
      terms.push(`pr#${next}`)
      index += 1
      continue
    }
    terms.push(term)
  }
  return terms
}

function containsDigitToken(text: string, digits: string, withHash: boolean): boolean {
  if (!text) return false
  const needle = withHash ? `#${digits}` : digits
  return new RegExp(`(?:^|[^0-9])${escapeRegExp(needle)}(?![0-9])`).test(text)
}

function containsWordToken(text: string, word: string): boolean {
  if (!text) return false
  return new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(word)}(?![a-z0-9])`).test(text)
}

function normalizedItemFields(item: TaskFlowItem): string[] {
  const raw: (string | null | undefined)[] = [
    item.title,
    item.repoName,
    item.linkedWorkspaceBranch,
    item.linkedWorkspaceLabel,
    item.ownerBotName,
    item.assigneeBotName,
    item.linkedPrRef,
    item.nextStepLabel,
    item.fullNextStepLabel,
    ...item.linkedDispatches
  ]
  return raw.map((value) => normalizeSearchQuery(value)).filter(Boolean)
}

function hasLinkedPr(item: TaskFlowItem): boolean {
  return (
    (typeof item.linkedPrNumber === 'number' && Number.isFinite(item.linkedPrNumber)) ||
    Boolean(item.linkedPrRef && item.linkedPrRef.trim()) ||
    Boolean(item.linkedPrUrl && item.linkedPrUrl.trim())
  )
}

function termMatchesItem(term: string, item: TaskFlowItem, fields: readonly string[]): boolean {
  const prMatch = PR_NUMBER_TERM.exec(term)
  if (prMatch) {
    const digits = prMatch[1]
    if (item.linkedPrNumber != null && String(item.linkedPrNumber) === digits) return true
    return fields.some((field) => containsDigitToken(field, digits, true))
  }
  const hashMatch = HASH_NUMBER_TERM.exec(term)
  if (hashMatch) {
    const digits = hashMatch[1]
    if (String(item.number) === digits) return true
    if (item.linkedPrNumber != null && String(item.linkedPrNumber) === digits) return true
    return fields.some((field) => containsDigitToken(field, digits, true))
  }
  if (DIGITS_TERM.test(term)) {
    if (String(item.number) === term) return true
    if (item.linkedPrNumber != null && String(item.linkedPrNumber) === term) return true
    return fields.some((field) => containsDigitToken(field, term, false))
  }
  if (term === 'pr') {
    return hasLinkedPr(item) || fields.some((field) => containsWordToken(field, 'pr'))
  }
  return fields.some((field) => field.includes(term))
}

export function matchesItemSearch(
  item: TaskFlowItem,
  query: string,
  repoFilter?: string | null
): boolean {
  const filter = normalizeRepoFilter(repoFilter)
  if (filter && normalizeSearchQuery(item.repoName) !== filter) return false
  const terms = tokenizeSearchQuery(query)
  if (terms.length === 0) return true
  const fields = normalizedItemFields(item)
  return terms.every((term) => termMatchesItem(term, item, fields))
}

interface BotSearchContext {
  fields: string[]
  itemNumbers: string[]
}

function botSearchContext(bot: BotNode): BotSearchContext {
  const raw: (string | null | undefined)[] = [
    bot.name,
    bot.roleLabel,
    bot.fullRoleLabel,
    bot.folder,
    bot.modelLabel
  ]
  const itemNumbers: string[] = []
  for (const worker of bot.activeWorkers) {
    raw.push(
      worker.dispatchId,
      worker.workspaceLabel,
      worker.worktreeBranch,
      worker.title,
      worker.fullTitle,
      worker.itemTitle
    )
    if (typeof worker.itemNumber === 'number' && Number.isFinite(worker.itemNumber)) {
      itemNumbers.push(String(worker.itemNumber))
    }
  }
  return {
    fields: raw.map((value) => normalizeSearchQuery(value)).filter(Boolean),
    itemNumbers
  }
}

function termMatchesBot(
  term: string,
  fields: readonly string[],
  itemNumbers: readonly string[]
): boolean {
  const prMatch = PR_NUMBER_TERM.exec(term)
  if (prMatch) {
    const digits = prMatch[1]
    return fields.some((field) => containsDigitToken(field, digits, true))
  }
  const hashMatch = HASH_NUMBER_TERM.exec(term)
  if (hashMatch) {
    const digits = hashMatch[1]
    if (itemNumbers.includes(digits)) return true
    return fields.some((field) => containsDigitToken(field, digits, true))
  }
  if (DIGITS_TERM.test(term)) {
    if (itemNumbers.includes(term)) return true
    return fields.some((field) => containsDigitToken(field, term, false))
  }
  if (term === 'pr') {
    return fields.some((field) => containsWordToken(field, 'pr'))
  }
  return fields.some((field) => field.includes(term))
}

export function matchesBotSearch(
  bot: BotNode,
  items: readonly TaskFlowItem[],
  query: string,
  repoFilter?: string | null
): boolean {
  const normalizedQuery = normalizeSearchQuery(query)
  const filter = normalizeRepoFilter(repoFilter)
  if (!normalizedQuery && !filter) return true
  const botItems = items.filter((item) => item.ownerBotId === bot.id)
  if (filter) {
    return botItems.some((item) => matchesItemSearch(item, query, repoFilter))
  }
  if (botItems.some((item) => matchesItemSearch(item, query, repoFilter))) return true
  const terms = tokenizeSearchQuery(query)
  if (terms.length === 0) return true
  const context = botSearchContext(bot)
  return terms.every((term) => termMatchesBot(term, context.fields, context.itemNumbers))
}

interface SearchBarStrings {
  placeholder: string
  inputAriaLabel: string
  clearLabel: string
  clearGlyph: string
  repoAriaLabel: string
  allReposLabel: string
  resultsLabel: (count: number) => string
}

const PT_BR_SEARCH_BAR: SearchBarStrings = {
  placeholder: 'Buscar #item, PR, repo, branch, bot… (/ ou Ctrl+K)',
  inputAriaLabel: 'Buscar itens, PRs, repositórios e bots',
  clearLabel: 'Limpar busca',
  clearGlyph: '✕',
  repoAriaLabel: 'Filtrar por repositório',
  allReposLabel: 'Todos os repos',
  resultsLabel: (count) => `${count} ${count === 1 ? 'resultado' : 'resultados'}`
}

const EN_SEARCH_BAR: SearchBarStrings = {
  placeholder: 'Search #item, PR, repo, branch, bot… (/ or Ctrl+K)',
  inputAriaLabel: 'Search items, PRs, repositories, and bots',
  clearLabel: 'Clear search',
  clearGlyph: '✕',
  repoAriaLabel: 'Filter by repository',
  allReposLabel: 'All repos',
  resultsLabel: (count) => `${count} ${count === 1 ? 'match' : 'matches'}`
}

export function renderSearchBarHtml(state: SearchBarState, locale: PanelLocale = 'pt-BR'): string {
  const strings = locale === 'en' ? EN_SEARCH_BAR : PT_BR_SEARCH_BAR
  const query = String(state.query ?? '')
  const repoFilter = String(state.repoFilter ?? '')
  const normalizedQuery = normalizeSearchQuery(query)
  const normalizedFilter = normalizeSearchQuery(repoFilter)
  const defaultSelected = normalizedFilter === '' || normalizedFilter === 'all'
  const clearActive =
    normalizedQuery !== '' || (normalizedFilter !== '' && normalizedFilter !== 'all')

  const options: string[] = [
    `<option value="all"${defaultSelected ? ' selected' : ''}>${escapeSearchHtml(strings.allReposLabel)}</option>`
  ]
  for (const repo of state.repos ?? []) {
    const selected = !defaultSelected && normalizeSearchQuery(repo.name) === normalizedFilter
    options.push(
      `<option value="${escapeSearchHtml(repo.name)}"${selected ? ' selected' : ''}>${escapeSearchHtml(repo.name)} (${escapeSearchHtml(repo.openCount)})</option>`
    )
  }

  const count =
    typeof state.totalMatches === 'number' &&
    Number.isFinite(state.totalMatches) &&
    state.totalMatches >= 0
      ? `<span class="search-count" data-search-count="1" aria-live="polite">${escapeSearchHtml(strings.resultsLabel(state.totalMatches))}</span>`
      : ''

  const input = `<input type="search" class="search-input" data-search-input="1" value="${escapeSearchHtml(query)}" placeholder="${escapeSearchHtml(strings.placeholder)}" aria-label="${escapeSearchHtml(strings.inputAriaLabel)}" autocomplete="off" spellcheck="false" />`
  const clear = `<button type="button" class="search-clear" data-clear-search="1" title="${escapeSearchHtml(strings.clearLabel)}" aria-label="${escapeSearchHtml(strings.clearLabel)}"${clearActive ? '' : ' hidden'}>${escapeSearchHtml(strings.clearGlyph)}</button>`
  const select = `<select class="repo-select" data-repo-filter="1" aria-label="${escapeSearchHtml(strings.repoAriaLabel)}">${options.join('')}</select>`

  return `<div class="search-bar">${input}${clear}${select}${count}</div>`
}
