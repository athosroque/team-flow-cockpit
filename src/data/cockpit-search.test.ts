import { assert, test } from 'orca/testing'
import type { BotNode, TaskFlowItem, WorkerExecution } from '../types'
import {
  extractRepoOptions,
  matchesBotSearch,
  matchesItemSearch,
  normalizeSearchQuery,
  renderSearchBarHtml
} from './cockpit-search'

function makeItem(overrides: Partial<TaskFlowItem> = {}): TaskFlowItem {
  return {
    number: 1,
    title: 'Item de exemplo',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Lead-Bot',
    currentStage: 'autor',
    nextStepLabel: 'Aguardando revisão',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: 1_700_000_000_000,
    ...overrides
  }
}

function makeWorker(overrides: Partial<WorkerExecution> = {}): WorkerExecution {
  return {
    dispatchId: 'ctx_worker_default',
    taskId: 'task_default',
    parentBotId: 'bot-lead',
    parentBotName: 'Lead-Bot',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'vendor/model-x',
    host: 'Local',
    workspaceLabel: 'ws-default',
    state: 'working',
    startedAtMs: 1_700_000_000_000,
    ...overrides
  }
}

function makeBot(overrides: Partial<BotNode> = {}): BotNode {
  return {
    id: 'bot-lead',
    folder: 'bots/lead-bot',
    name: 'Lead-Bot',
    roleLabel: 'Coordenador de esteira',
    agent: 'opencode',
    modelLabel: 'vendor/model-x',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#336699',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    ...overrides
  }
}

const baseItem = makeItem({
  number: 55,
  title: 'Revisão final do checkout',
  repoName: 'acme/demo-app',
  ownerBotName: 'Lead-Bot',
  assigneeBotName: 'Review-Bot',
  linkedPrNumber: 123,
  linkedPrRef: 'acme/demo-app#123',
  linkedDispatches: ['ctx_abc123def456', 'ctx_second_dispatch'],
  linkedWorkspaceBranch: 'team/feat-checkout',
  linkedWorkspaceLabel: 'feat-checkout',
  nextStepLabel: 'Aguardando CI verde',
  fullNextStepLabel: 'Aguardando CI verde no PR #123'
})

test('cockpit-search: normalizeSearchQuery remove acentos, normaliza caixa, espaços e nulos', () => {
  assert.equal(normalizeSearchQuery('  Revisão   DO   PR #123  '), 'revisao do pr #123')
  assert.equal(normalizeSearchQuery('AÇÃO Ção ÜBER'), 'acao cao uber')
  assert.equal(normalizeSearchQuery(''), '')
  assert.equal(normalizeSearchQuery('   '), '')
  assert.equal(normalizeSearchQuery(null), '')
  assert.equal(normalizeSearchQuery(undefined), '')
})

test('cockpit-search: extractRepoOptions deduplica case-insensitive, conta só abertos e ordena', () => {
  const items = [
    makeItem({ number: 1, repoName: 'acme/demo-app', status: 'in-progress' }),
    makeItem({ number: 2, repoName: 'ACME/Demo-App', status: 'needs-you' }),
    makeItem({ number: 3, repoName: 'acme/demo-app', status: 'done' }),
    makeItem({ number: 4, repoName: 'acme/zeta-app', status: 'waiting' }),
    makeItem({ number: 5, repoName: 'Beta-App', status: 'done' }),
    makeItem({ number: 6, repoName: '  acme/zeta-app  ', status: 'blocked' }),
    makeItem({ number: 7, repoName: '   ', status: 'in-progress' }),
    makeItem({ number: 8, status: 'planned' })
  ]
  assert.deepEqual(extractRepoOptions(items), [
    { name: 'acme/demo-app', openCount: 2 },
    { name: 'acme/zeta-app', openCount: 2 },
    { name: 'Beta-App', openCount: 0 }
  ])
})

test('cockpit-search: matchesItemSearch encontra item e PR por número (#55, 55, #123, 123, pr#123, pr #123)', () => {
  assert.equal(matchesItemSearch(baseItem, '#55'), true)
  assert.equal(matchesItemSearch(baseItem, '55'), true)
  assert.equal(matchesItemSearch(baseItem, '#123'), true)
  assert.equal(matchesItemSearch(baseItem, '123'), true)
  assert.equal(matchesItemSearch(baseItem, 'pr#123'), true)
  assert.equal(matchesItemSearch(baseItem, 'PR #123'), true)
  assert.equal(matchesItemSearch(baseItem, 'pr #123'), true)

  const prRefOnly = makeItem({
    number: 900,
    title: 'Ajuste de documentação',
    repoName: 'acme/demo-app',
    linkedPrRef: 'acme/demo-app#321'
  })
  assert.equal(matchesItemSearch(prRefOnly, '#321'), true)
  assert.equal(matchesItemSearch(prRefOnly, '321'), true)
  assert.equal(matchesItemSearch(prRefOnly, 'pr #321'), true)
  assert.equal(matchesItemSearch(prRefOnly, 'acme/demo-app#321'), true)
  assert.equal(matchesItemSearch(prRefOnly, '#3210'), false)
})

test('cockpit-search: matchesItemSearch não dá falso positivo para #55 em #550', () => {
  const item550 = makeItem({
    number: 550,
    title: 'Item 550 sem relação',
    repoName: 'acme/demo-app'
  })
  assert.equal(matchesItemSearch(item550, '#55'), false)
  assert.equal(matchesItemSearch(item550, '55'), false)
  assert.equal(matchesItemSearch(item550, '#550'), true)

  const itemWithQuoted55 = makeItem({ number: 550, title: 'Relacionado ao #55 anterior' })
  assert.equal(matchesItemSearch(itemWithQuoted55, '#55'), true)
})

test('cockpit-search: matchesItemSearch busca dispatch, acento-insensível e AND multi-termo', () => {
  assert.equal(matchesItemSearch(baseItem, 'ctx_abc123def456'), true)
  assert.equal(matchesItemSearch(baseItem, 'ctx_ABC123'), true)
  assert.equal(matchesItemSearch(baseItem, 'ctx_inexistente'), false)
  assert.equal(matchesItemSearch(baseItem, 'revisao'), true)
  assert.equal(matchesItemSearch(baseItem, 'REVISÃO'), true)
  assert.equal(matchesItemSearch(baseItem, 'revisao checkout'), true)
  assert.equal(matchesItemSearch(baseItem, 'revisao deploy'), false)
})

test('cockpit-search: matchesItemSearch cobre repo, branch, workspace, bots, ref e próximo passo', () => {
  assert.equal(matchesItemSearch(baseItem, 'acme/demo-app'), true)
  assert.equal(matchesItemSearch(baseItem, 'team/feat-checkout'), true)
  assert.equal(matchesItemSearch(baseItem, 'feat-checkout'), true)
  assert.equal(matchesItemSearch(baseItem, 'Lead-Bot'), true)
  assert.equal(matchesItemSearch(baseItem, 'Review-Bot'), true)
  assert.equal(matchesItemSearch(baseItem, 'ctx_second_dispatch'), true)
  assert.equal(matchesItemSearch(baseItem, 'acme/demo-app#123'), true)
  assert.equal(matchesItemSearch(baseItem, 'CI verde'), true)
  assert.equal(matchesItemSearch(baseItem, 'Aguardando CI verde no PR #123'), true)
  assert.equal(matchesItemSearch(baseItem, 'inexistente'), false)
})

test('cockpit-search: matchesItemSearch combina query + repoFilter case-insensitive', () => {
  assert.equal(matchesItemSearch(baseItem, 'checkout', 'ACME/DEMO-APP'), true)
  assert.equal(matchesItemSearch(baseItem, 'checkout', 'acme/demo-app'), true)
  assert.equal(matchesItemSearch(baseItem, 'checkout', 'acme/other-app'), false)
  assert.equal(matchesItemSearch(baseItem, '', 'acme/demo-app'), true)
  assert.equal(matchesItemSearch(baseItem, '', 'acme/other-app'), false)
  assert.equal(matchesItemSearch(baseItem, '', 'all'), true)
  assert.equal(matchesItemSearch(baseItem, '', 'ALL'), true)
  assert.equal(matchesItemSearch(baseItem, '', null), true)
  assert.equal(matchesItemSearch(baseItem, '', undefined), true)
  assert.equal(matchesItemSearch(baseItem, '', '   '), true)

  const noRepo = makeItem({ number: 77, title: 'Checkout sem repo' })
  assert.equal(matchesItemSearch(noRepo, 'checkout', 'acme/demo-app'), false)
  assert.equal(matchesItemSearch(noRepo, 'checkout', 'all'), true)
})

const metadataBot = makeBot({
  id: 'bot-docs',
  name: 'Docs-Bot',
  roleLabel: 'Redator técnico',
  fullRoleLabel: 'Redator técnico e revisor de guias',
  folder: 'bots/docs-bot',
  modelLabel: 'vendor/docs-model',
  activeWorkers: [
    makeWorker({
      dispatchId: 'ctx_meta_1',
      parentBotId: 'bot-docs',
      parentBotName: 'Docs-Bot',
      workspaceLabel: 'ws-docs',
      worktreeBranch: 'team/feat-docs',
      title: 'Escreve guia',
      fullTitle: 'Escreve guia completo',
      itemTitle: 'Guia de instalação',
      itemNumber: 88
    })
  ]
})

const leadBot = makeBot({
  id: 'bot-lead',
  activeWorkers: [
    makeWorker({
      dispatchId: 'ctx_worker_7788',
      parentBotId: 'bot-lead',
      parentBotName: 'Lead-Bot',
      workspaceLabel: 'ws-checkout',
      worktreeBranch: 'team/feat-checkout',
      title: 'Executa ajuste no checkout',
      fullTitle: 'Executa ajuste completo no checkout',
      itemTitle: 'Revisão final do checkout',
      itemNumber: 55
    })
  ]
})

const reviewBot = makeBot({
  id: 'bot-review',
  name: 'Review-Bot',
  roleLabel: 'Auditor de qualidade',
  fullRoleLabel: 'Auditor de qualidade e conformidade',
  folder: 'bots/review-bot',
  modelLabel: 'vendor/review-model'
})

const botItems: TaskFlowItem[] = [
  makeItem({
    number: 55,
    title: 'Revisão final do checkout',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Lead-Bot',
    repoName: 'acme/demo-app',
    linkedDispatches: ['ctx_worker_7788'],
    linkedWorkspaceBranch: 'team/feat-checkout',
    linkedWorkspaceLabel: 'ws-checkout',
    linkedPrNumber: 123,
    linkedPrRef: 'acme/demo-app#123'
  }),
  makeItem({
    number: 77,
    title: 'Ajuste no relatório mensal',
    ownerBotId: 'bot-review',
    ownerBotName: 'Review-Bot',
    repoName: 'acme/other-app'
  })
]

test('cockpit-search: matchesBotSearch encontra bot por nome, papel, pasta, modelo e itemNumber', () => {
  assert.equal(matchesBotSearch(metadataBot, botItems, 'Docs-Bot'), true)
  assert.equal(matchesBotSearch(metadataBot, botItems, 'redator tecnico'), true)
  assert.equal(matchesBotSearch(metadataBot, botItems, 'revisor de guias'), true)
  assert.equal(matchesBotSearch(metadataBot, botItems, 'bots/docs-bot'), true)
  assert.equal(matchesBotSearch(metadataBot, botItems, 'vendor/docs-model'), true)
  assert.equal(matchesBotSearch(metadataBot, botItems, '#88'), true)
  assert.equal(matchesBotSearch(metadataBot, botItems, '88'), true)
  assert.equal(matchesBotSearch(metadataBot, botItems, '#880'), false)
  assert.equal(matchesBotSearch(metadataBot, botItems, 'Docs-Bot manual'), false)
  assert.equal(matchesBotSearch(metadataBot, botItems, 'inexistente'), false)
})

test('cockpit-search: matchesBotSearch encontra bot por activeWorkers (dispatch, workspace, branch e título)', () => {
  assert.equal(matchesBotSearch(metadataBot, botItems, 'ctx_meta_1'), true)
  assert.equal(matchesBotSearch(metadataBot, botItems, 'ws-docs'), true)
  assert.equal(matchesBotSearch(metadataBot, botItems, 'team/feat-docs'), true)
  assert.equal(matchesBotSearch(metadataBot, botItems, 'guia completo'), true)
  assert.equal(matchesBotSearch(metadataBot, botItems, 'guia de instalacao'), true)
})

test('cockpit-search: matchesBotSearch encontra bot por item e restringe pelo repoFilter ativo', () => {
  assert.equal(matchesBotSearch(leadBot, botItems, 'revisao'), true)
  assert.equal(matchesBotSearch(leadBot, botItems, 'ctx_worker_7788'), true)
  assert.equal(matchesBotSearch(leadBot, botItems, 'acme/demo-app'), true)
  assert.equal(matchesBotSearch(leadBot, botItems, 'acme/other-app'), false)
  assert.equal(matchesBotSearch(reviewBot, botItems, 'relatorio'), true)
  assert.equal(matchesBotSearch(reviewBot, botItems, 'checkout'), false)
  assert.equal(matchesBotSearch(leadBot, botItems, ''), true)
  assert.equal(matchesBotSearch(reviewBot, botItems, ''), true)

  assert.equal(matchesBotSearch(leadBot, botItems, '', 'ACME/DEMO-APP'), true)
  assert.equal(matchesBotSearch(leadBot, botItems, '', 'acme/other-app'), false)
  assert.equal(matchesBotSearch(leadBot, botItems, 'checkout', 'acme/demo-app'), true)
  assert.equal(matchesBotSearch(leadBot, botItems, 'ctx_worker_7788', 'acme/demo-app'), true)
  assert.equal(matchesBotSearch(reviewBot, botItems, '', 'acme/demo-app'), false)
  assert.equal(matchesBotSearch(reviewBot, botItems, '', 'acme/other-app'), true)
  assert.equal(matchesBotSearch(reviewBot, botItems, 'auditor', 'acme/other-app'), false)
  assert.equal(matchesBotSearch(reviewBot, botItems, 'auditor', 'all'), true)
  assert.equal(matchesBotSearch(metadataBot, botItems, '', 'acme/demo-app'), false)
  assert.equal(matchesBotSearch(metadataBot, botItems, 'docs-bot', 'all'), true)
  assert.equal(matchesBotSearch(metadataBot, botItems, 'docs-bot', 'acme/demo-app'), false)
})

test('cockpit-search: renderSearchBarHtml em pt-BR e en traz data attributes, atalhos e seleção', () => {
  const repos = [
    { name: 'acme/demo-app', openCount: 2 },
    { name: 'Beta-App', openCount: 1 }
  ]
  const ptEmpty = renderSearchBarHtml({ query: '', repoFilter: 'all', repos })
  assert.ok(ptEmpty.startsWith('<div class="search-bar">'))
  assert.ok(ptEmpty.endsWith('</div>'))
  assert.ok(ptEmpty.includes('<input type="search" class="search-input"'))
  assert.ok(ptEmpty.includes('data-search-input="1"'))
  assert.ok(ptEmpty.includes('value=""'))
  assert.ok(ptEmpty.includes('placeholder="Buscar #item, PR, repo, branch, bot… (/ ou Ctrl+K)"'))
  assert.ok(ptEmpty.includes('aria-label="Buscar itens, PRs, repositórios e bots"'))
  assert.ok(ptEmpty.includes('data-clear-search="1"'))
  const emptyClear = /<button[^>]*data-clear-search="1"[^>]*>/.exec(ptEmpty)?.[0] ?? ''
  assert.ok(emptyClear.includes('hidden'))
  assert.ok(ptEmpty.includes('data-repo-filter="1"'))
  assert.ok(ptEmpty.includes('<select class="repo-select"'))
  assert.ok(ptEmpty.includes('<option value="all" selected>Todos os repos</option>'))
  assert.ok(ptEmpty.includes('<option value="acme/demo-app">acme/demo-app (2)</option>'))
  assert.ok(ptEmpty.includes('<option value="Beta-App">Beta-App (1)</option>'))

  const ptActive = renderSearchBarHtml({
    query: 'checkout',
    repoFilter: 'BETA-APP',
    repos,
    totalMatches: 1
  })
  assert.ok(ptActive.includes('value="checkout"'))
  const activeClear = /<button[^>]*data-clear-search="1"[^>]*>/.exec(ptActive)?.[0] ?? ''
  assert.equal(activeClear.includes('hidden'), false)
  assert.ok(ptActive.includes('<option value="all">Todos os repos</option>'))
  assert.ok(ptActive.includes('<option value="Beta-App" selected>Beta-App (1)</option>'))
  assert.ok(ptActive.includes('1 resultado'))

  const repoOnly = renderSearchBarHtml({ query: '', repoFilter: 'acme/demo-app', repos })
  const repoOnlyClear = /<button[^>]*data-clear-search="1"[^>]*>/.exec(repoOnly)?.[0] ?? ''
  assert.equal(repoOnlyClear.includes('hidden'), false)
  assert.ok(repoOnly.includes('<option value="acme/demo-app" selected>acme/demo-app (2)</option>'))

  const en = renderSearchBarHtml({ query: '', repoFilter: 'all', repos }, 'en')
  assert.ok(en.includes('placeholder="Search #item, PR, repo, branch, bot… (/ or Ctrl+K)"'))
  assert.ok(en.includes('aria-label="Search items, PRs, repositories, and bots"'))
  assert.ok(en.includes('aria-label="Filter by repository"'))
  assert.ok(en.includes('<option value="all" selected>All repos</option>'))
  assert.ok(en.includes('data-search-input="1"'))
  assert.ok(en.includes('data-clear-search="1"'))
  assert.ok(en.includes('data-repo-filter="1"'))

  const enCount = renderSearchBarHtml(
    { query: '', repoFilter: 'all', repos: [], totalMatches: 0 },
    'en'
  )
  assert.ok(enCount.includes('0 matches'))
})

test('cockpit-search: renderSearchBarHtml escapa HTML contra XSS em query e repo.name', () => {
  const evilQuery = `"><script>alert('x')</script>&`
  const evilRepo = `<img src=x onerror="alert('x')">&`
  const html = renderSearchBarHtml({
    query: evilQuery,
    repoFilter: 'all',
    repos: [{ name: evilRepo, openCount: 3 }]
  })
  assert.equal(html.includes('<script>'), false)
  assert.equal(html.includes('<img'), false)
  assert.equal(html.includes('onerror="alert'), false)
  assert.ok(html.includes('value="&quot;&gt;&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;&amp;"'))
  assert.ok(html.includes('value="&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;&amp;"'))
  assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;&amp; (3)'))
})
