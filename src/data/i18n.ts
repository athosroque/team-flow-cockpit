// Camada i18n browser-safe (pt-BR e en) para o Team Flow Cockpit.
// Mantém 100% dos textos pt-BR originais intactos e traduz as superfícies principais +
// Onboarding de estado vazio quando o idioma ativo for `en`.
import type { PanelLanguageSetting } from '../types'
import { PT_BR, type PanelLocale, type PanelStrings } from './i18n/strings-ptbr'
import { EN, EXACT_EN_MAP } from './i18n/strings-en'

export function resolvePanelLocale(
  setting: PanelLanguageSetting | undefined,
  runtimeLocale?: string | null
): PanelLocale {
  if (setting === 'en') return 'en'
  if (setting === 'pt-BR') return 'pt-BR'
  if (setting === undefined) return 'pt-BR'
  const candidate =
    (runtimeLocale ?? '').trim() ||
    (typeof navigator !== 'undefined' && typeof navigator.language === 'string'
      ? navigator.language
      : '')
  const lowered = candidate.toLowerCase()
  if (lowered.startsWith('pt')) return 'pt-BR'
  if (lowered.startsWith('en')) return 'en'
  return 'en'
}

export function getPanelStrings(locale: PanelLocale): PanelStrings {
  return locale === 'en' ? EN : PT_BR
}

const EXACT_EN_LOOKUP = new Map<string, string>(EXACT_EN_MAP)

/** Traduz textos principais renderizados de pt-BR para inglês sem alterar o template base. */
export function translateUiTextToEnglish(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return text
  const exact = EXACT_EN_LOOKUP.get(trimmed)
  if (exact) return text.replace(trimmed, exact)
  return text
    .replace(/^(\s*)\?\s+(\d+)\s+Você$/, '$1? $2 You')
    .replace(/^(\s*)(\d+)\s+Você$/, '$1$2 You')
    .replace(/^(\d+)\s+Ativo$/, '$1 Active')
    .replace(/^(\d+)\s+ativo$/, '$1 active')
    .replace(/^(\d+)\s+ativos$/, '$1 active')
    .replace(/^(\d+)\s+Espera$/, '$1 Waiting')
    .replace(/^⚙\s+Filtros(\s*\(\d+\))?(\s*[▴▾▸])?$/, '⚙ Filters$1$2')
    .replace(/^📋\s+Esteira$/, '📋 Pipeline')
    .replace(/^Todos\s*\((\d+)\)$/, 'All ($1)')
    .replace(/^Itens\s*\((\d+)\)$/, 'Items ($1)')
    .replace(/^Ativos\s*\((\d+)\)$/, 'Active ($1)')
    .replace(/^(\d+)\s+no backlog$/, '$1 in backlog')
    .replace(/^Revisão\s*\((\d+)\)$/, 'Review ($1)')
    .replace(/^Não ociosos\s*\((\d+)\)$/, 'Non-idle ($1)')
    .replace(/^Bloq\.\s*\((\d+)\)$/, 'Blocked ($1)')
    .replace(/^(\d+)\s+aberto\(s\)$/, '$1 open')
    .replace(/^(\d+)\s+aberto\(s\) em Ativos · Sem itens no filtro atual\.$/, '$1 open in Active · No items match the current filter.')
    .replace(/^(\d+)\s+no backlog · Sem itens no filtro atual\.$/, '$1 in backlog · No items match the current filter.')
    .replace(/^Abrir Backlog \((\d+)\) →$/, 'Open Backlog ($1) →')
    .replace(/^(\d+)\s+ocultos?$/, '$1 hidden')
    .replace(/^(\d+)\s+rodando$/, '$1 running')
    .replace(/^(\d+)\s+com pendência$/, '$1 with pending')
    .replace(/^(\d+)\s+em repouso$/, '$1 resting')
    .replace(/^(\d+)\s+bots?\s+em repouso$/, (_match, count: string) => {
      const total = Number(count)
      return total === 1 ? '1 bot resting' : `${count} bots resting`
    })
    .replace(/^(\d+)\s+de\s+(\d+)\s+visíveis\s+·\s+(\d+)\s+itens abertos$/, '$1 of $2 visible · $3 open items')
    .replace(/^●\s+Pendências que dependem de\s+você$/i, '● Waiting on you')
    .replace(/^●\s+Pendências que dependem de\s+(.+)$/, '● Waiting on $1')
    .replace(
      /^Itens que dependem de (.+) · clique para filtrar\/focar Needs you$/,
      'Items waiting on $1 · click to filter/focus Needs you'
    )
    .replace(
      /^Precisa de você: (\d+) item · clique para abrir o item em Needs you$/,
      'Needs you: $1 item · click to open the item'
    )
    .replace(
      /^Precisa de você: (\d+) itens · clique para abrir o item em Needs you$/,
      'Needs you: $1 items · click to open the item'
    )
    .replace(/^Precisa de você: (\d+)$/, 'Needs you: $1')
    .replace(/^Próximo passo:\s*/, 'Next step: ')
    .replace(/^Medir Orca & (.+)$/, 'Measure Orca & $1')
    .replace(/^Última leitura\s+/, 'Last reading ')
    .replace(/^Atualizar agora$/, 'Refresh now')
    .replace(/^Editando\s+·\s+/, 'Editing · ')
    .replace(/^Buscando\s+·\s+/, 'Searching · ')
    .replace(/^Lendo\s+·\s+/, 'Reading · ')
    .replace(/^Subagente\s+·\s+/, 'Subagent · ')
    .replace(/\s·\s(\d+)\sespera$/, ' · $1 waiting')
    .replace(/\s·\s(\d+)\sitens$/, ' · $1 items')
    .replace(/\s·\s(\d+)\splanejado(s?)$/, ' · $1 planned')
    .replace(/^Último chat · (\d+) rodada$/, 'Latest chat · $1 round')
    .replace(/^Último chat · (\d+) rodadas$/, 'Latest chat · $1 rounds')
    .replace(/^Home · (\d+) rodada$/, 'Home · $1 round')
    .replace(/^Home · (\d+) rodadas$/, 'Home · $1 rounds')
    .replace(/^○ Agora$/, '○ Just now')
    .replace(/^○ Há (\d+)([smhd])$/, '○ $1$2 ago')
    .replace(/^○ Sem atividade$/, '○ No activity')
    .replace(/^● Executando · /, '● Working · ')
    .replace(/^● Executando$/, '● Working')
    .replace(/· Há (\d+)([smhd])/g, '· $1$2 ago')
    .replace(/· há (\d+)([smhd])(?!\s*\(inativa\))/g, '· $1$2 ago')
    .replace(/· Agora\b/g, '· Just now')
    .replace(/· agora\b/g, '· now')
    .replace(/· sem atividade\b/g, '· no activity')
    .replace(/^Abrir Home de (.+)$/, 'Open $1 Home')
    .replace(/^Filtrar por ambiente (.+)$/, 'Filter by environment $1')
    .replace(/^Abrir chat de origem: (.+)$/, 'Open origin chat: $1')
    .replace(/^Abrir chat do bot$/, 'Open bot chat')
    .replace(/^Passado por /, 'Sent by ')
    .replace(/(^| · )Abrir chat de /g, '$1Open chat of ')
    .replace(/^Subcards paralelos do bot: /, 'Parallel bot subcards: ')
    .replace(/cache \(reaproveitado\)/g, 'cache (reused)')
    .replace(/^ativo agora$/, 'active now')
    .replace(/(\d+)\s+workers ativos\b/g, '$1 active workers')
    .replace(/(\d+)\s+worker ativo\b/g, '$1 active worker')
    .replace(/(\d+)\s+chats paralelos\b/g, '$1 parallel chats')
    .replace(/(\d+)\s+chat paralelo\b/g, '$1 parallel chat')
    .replace(/^Abrir chat (\S+) de (.+) no Orca$/, 'Open chat $1 of $2 in Orca')
    .replace(/^Abrir Item #(\d+) no drawer$/, 'Open Item #$1 in drawer')
    .replace(/ · Abrir drawer do item$/g, ' · Open item in drawer')
    .replace(/^Abrir workspace do worker:\s*/, 'Open worker workspace: ')
    .replace(/^Copiar ID técnico: /, 'Copy technical ID: ')
    .replace(/ · última atividade /g, ' · last activity ')
    .replace(/ · modelo /g, ' · model ')
    .replace(/ · sessão /g, ' · session ')
    .replace(/^Última atividade real do chat: /, 'Last activity of chat: ')
    .replace(/do teto efetivo /g, 'of effective cap ')
    .replace(/· 0 rodadas\b/g, '· 0 rounds')
    .replace(/^▸ Gráfico$/, '▸ Chart')
    .replace(/^▾ Gráfico$/, '▾ Chart')
    .replace(/^\+(\d+)\s+etapas$/, '+$1 more steps')
    .replace(/^Workers acionados \((\d+)\)$/, 'Workers dispatched ($1)')
    .replace(/^Perfil ([PMG])$/, 'Profile $1')
    .replace(/^Scout: Usado$/, 'Scout: Used')
    .replace(/^Scout: Dispensado$/, 'Scout: Skipped')
    .replace(/^Scout: Não informado$/, 'Scout: Unknown')
    .replace(/^Estágio (\d+)$/, 'Stage $1')
    .replace(/^Estágio (\d+)\/(\d+)\b/, 'Stage $1/$2')
    .replace(/^Estágio (\d+)\b/, 'Stage $1')
    .replace(/^Bot principal( · .+)?$/, 'Main bot$1')
    .replace(/Bot principal \((\d+)\)/g, 'Main bot ($1)')
    .replace(/^Coordenador( · .+)?$/, 'Coordinator$1')
    .replace(/^Validador( \(R\d+\))?$/, 'Validator$1')
    .replace(/^Auditor( \(R\d+\))?$/, 'Auditor$1')
    .replace(/^(Validador|Auditor) \(R(\d+)\)$/, (_match, role: string, round: string) => `${role === 'Auditor' ? 'Auditor' : 'Validator'} (R${round})`)
    .replace(/^Sessão de validação(?: de (.+))?$/, (_match, name?: string) => `Validation session${name ? ` of ${name}` : ''}`)
    .replace(/^Sessão de auditoria(?: de (.+))?$/, (_match, name?: string) => `Audit session${name ? ` of ${name}` : ''}`)
    .replace(/^Abrir chat de (.+) no Orca$/, 'Open chat of $1 in Orca')
    .replace(/^Tokens do chat de validação na janela do item$/, 'Validation chat tokens for the item window')
    .replace(/^Cache hit do chat de validação na janela do item$/, 'Validation chat cache hit for the item window')
    .replace(/^Contexto por rodada do chat de validação$/, 'Validation chat context per round')
    .replace(/^Janela da validação em BRT: /, 'Validation window in BRT: ')
    .replace(/^Tokens do chat de handoff na janela do item$/, 'Handoff chat tokens for the item window')
    .replace(/^Cache hit do chat de handoff na janela do item$/, 'Handoff chat cache hit for the item window')
    .replace(/^Contexto por rodada do chat de handoff$/, 'Handoff chat context per round')
    .replace(/^Janela do handoff em BRT: /, 'Handoff window in BRT: ')
    .replace(/^Modelo da sessão: /, 'Session model: ')
    .replace(/^Sem tokens locais desta sessão de validação$/, 'No local tokens for this validation session')
    .replace(/^Chat sem sessão$/, 'No session chat')
    .replace(/^há (\d+)([smhd])$/, '$1$2 ago')
    .replace(/^(\d+)\s+bots?\s+em repouso\s+·\s+(.+?)\s+e\s+\+(\d+)$/, (_match, count: string, names: string, extra: string) => {
      const total = Number(count)
      const header = total === 1 ? '1 bot resting' : `${count} bots resting`
      return `${header} · ${names} and +${extra}`
    })
    .replace(/^(\d+)\s+bots?\s+em repouso\s+·\s+(.+)$/, (_match, count: string, names: string) => {
      const total = Number(count)
      const header = total === 1 ? '1 bot resting' : `${count} bots resting`
      return `${header} · ${names}`
    })
    .replace(/^Estratégia: (.+)$/, 'Strategy: $1')
    .replace(/^Modelo real: (.+)$/, 'Actual model: $1')
    .replace(/^Pico de contexto: (.+)$/, 'Context peak: $1')
    .replace(/^● Home ativa$/, '● Home active')
    .replace(/^● Novo chat ativo$/, '● Active chat')
    .replace(/^● Handoff ativo$/, '● Active handoff')
    .replace(/^⚡\s+1 worker ativo$/, '⚡ 1 active worker')
    .replace(/^⚡\s+(\d+)\s+workers ativos$/, '⚡ $1 active workers')
    .replace(/^● ativo( · .+)?$/, '● active$1')
    .replace(/^● rodando( · .+)?$/, '● running$1')
    .replace(/^Home · há (.+) \(inativa\)$/, 'Home · $1 ago (idle)')
    .replace(/^Home \(inativa\)$/, 'Home (idle)')
    .replace(/^Recente:/, 'Recent:')
    .replace(/\bTarefas (\d+)\/(\d+)\b/g, 'Tasks $1/$2')
    .replace(/^Pendentes: (.+)$/, (_match, labels: string) => {
      const translated = labels
        .split(' · ')
        .map((label) => translateUiTextToEnglish(label.trim()))
        .join(' · ')
      return `Pending: ${translated}`
    })
    .replace(
      /^Fatiamento: (\d+) (?:estágio|estágios) (?:detectado|detectados) · (\d+) (?:worker|workers) (?:acionado|acionados) · sem manifesto formal$/,
      (_match, stages: string, workers: string) => {
        const stagesPart = Number(stages) === 1 ? '1 stage detected' : `${stages} stages detected`
        const workersPart = Number(workers) === 1 ? '1 worker launched' : `${workers} workers launched`
        return `Slicing: ${stagesPart} · ${workersPart} · no formal manifesto`
      }
    )
    .replace(/^Delegação ativa: /, 'Active delegation: ')
    .replace(/^Em execução via$/, 'Running via')
    .replace(/^Em execução via /, 'Running via ')
    .replace(/^● Em execução · (.+)$/, '● Running · $1')
    .replace(/^Criado /, 'Created ')
    .replace(/(^| · )Ativo /g, '$1Active ')
    .replace(/(^| · )Fechado(?= |$)/g, '$1Closed')
    .replace(/(^| · )Concluído(?= |$)/g, '$1Done')
    .replace(/\(há (\d+)([smhd])\)/g, '($1$2 ago)')
    .replace(/^(\d+) critérios$/, '$1 criteria')
    .replace(/^(\d+) critério$/, '$1 criterion')
    .replace(/^(\d+) workers ativos$/, '$1 active workers')
    .replace(/^1 worker ativo$/, '1 active worker')
    .replace(/^PR pendente$/, 'PR pending')
    .replace(/^ao vivo$/, 'live')
    .replace(/^parcial$/, 'partial')
    .replace(/^Pronto quando \((\d+) critérios\)$/, 'Ready when ($1 criteria)')
    .replace(/^Pronto quando \((\d+) critério\)$/, 'Ready when ($1 criterion)')
    .replace(/💬 chat ativo/g, '💬 active chat')
    .replace(/Home \(ociosa\)/g, 'Home (idle)')
    .replace(/\b(\d+) rodadas\b/g, '$1 rounds')
    .replace(/\b(\d+) rodada\b/g, '$1 round')
    .replace(/^Há (\d+)([smhd])$/, '$1$2 ago')
    .replace(/→\s*agora\b/g, '→ now')
    .replace(/^Agora$/, 'Just now')
}

interface TranslatableDomNode {
  childNodes?: Iterable<{ nodeType: number; nodeValue: string | null }>
  getAttribute?: (name: string) => string | null
  setAttribute?: (name: string, value: string) => void
}

/** Aplica tradução `en` nos cabeçalhos, chips, estados e botões principais no DOM renderizado. */
export function translatePanelDomToEnglish(container: {
  matches?: (selector: string) => boolean
  querySelectorAll: (selector: string) => Iterable<TranslatableDomNode>
}): void {
  const selector =
    '.tac-chip, .tac-group-label, .fbtn, .pa-seg, .bots-host-filter, .bots-host-btn, .bots-host-btn-label, .pa-belt-empty-text, .pa-belt-link, .pa-belt-expand, .pa-belt-collapse, .section-title, .sub, .pipe-head span, .stage-badge, .gate-next, .pill, .tool-pill-text, .bot-role, .empty-hint, .bot-order-mode-btn, .leg-item, .mini-btn, .pipe-backlog-btn, .kb-backlog-btn, .drawer-backlog-btn, .backlog-bring-btn, .bot-recency, .bot-scope-count, .bot-legend-item, .sys-popover-title, .sys-popover-at, .sys-meter-label, .sys-measure-hint, .pipe-view-btn, .kb-needs-badge, .kb-needs-cta, .kb-col-label, .kb-col-vert, .kb-col-empty, .act-filter, .act-badge, .bot-chart-toggle, .bot-chart-scope, .bot-chart-summary strong, .bot-state-tag, .bot-home-name, .bot-activity-head, .bot-activity-pill, .bot-secondary-chat-row, .bot-secondary-chat-origin, .bot-secondary-chat-link, .bot-secondary-chat-static, .bot-secondary-chat-tag, .bot-secondary-chat-title, .bot-secondary-chat-arrow, .bot-secondary-chat-meta, .bot-secondary-chat-state, .bot-secondary-chat-time, .chat-origin-avatar, .bot-worker-sub-line, .bot-worker-sub-tag, .bot-worker-sub-pct, .bot-worker-sub-open, .bot-worker-sub-status, .bot-home-collapse-toggle, .bot-recent-collapse-toggle, .bot-delegation-target-name, .bot-delegation-multi-label, .bot-delegation-live-short, .thread-title-link, .thread-title-static, .thread-worker-name, .thread-copy-id, .task-checklist-head, .task-checklist-label, .task-checklist-current, .task-checklist-count, .task-checklist-text, .task-checklist-more, .task-checklist-head-right, .insights-block-title, .insights-loading, .insights-empty, .insights-empty-line, .insights-worker-stage, .insights-duration, .insights-model-pill, .insights-ctx-pill, .insights-alert-pill, .insights-profile-badge, .insights-scout-badge, .insights-strategy, .insights-stage-index, .insights-stage-title, .insights-stage-status, .insights-skill-name, .insights-skill-status, .insights-badge-trunc, .insights-badge-partial, .insights-skill-count, .insights-note, .insights-subhead, .insights-long-path, .insights-long-size, .insights-long-count, .insights-long-sources, .insights-slicing-line, .insights-audit-title, .insights-audit-summary, .insights-audit-action, .insights-time-pending, .insights-time-label, .insights-time-value, .drawer-flow-bot, .drawer-done-title, .drawer-done-preview, .drawer-collapse-toggle, .drawer-next-banner, .drawer-next-label, .drawer-live-chip, .drawer-meta-label, .drawer-telemetry-badge, .drawer-status-running, .drawer-done-num, .drawer-kpi-sub, .drawer-stamps, .exec-handoff-name, .exec-insight-meta, .exec-view-btn, .exec-graph-node, .exec-graph-node-name, .exec-graph-node-sub, .exec-graph-node-badge, .exec-graph-edge-label, .exec-graph-legend-item, .exec-graph-empty, .exec-inspector-title, .exec-inspector-kind, .prop-label, .top-drawer-btn, .top-drawer-label, .top-drawer-cnt, .top-drawer-arrow, .top-header-needs'
  const translateLabel = (value: string): string => {
    const direct = translateUiTextToEnglish(value)
    if (direct !== value) return direct
    const prefixed = /^([↗▸▾]\s+)(.+)$/.exec(value)
    if (!prefixed) return value
    const inner = translateUiTextToEnglish(prefixed[2])
    return inner === prefixed[2] ? value : `${prefixed[1]}${inner}`
  }
  const targets: TranslatableDomNode[] = []
  if (typeof container.matches === 'function' && container.matches(selector)) targets.push(container)
  for (const el of container.querySelectorAll(selector)) targets.push(el)
  for (const el of targets) {
    if (el.childNodes) {
      for (const node of el.childNodes) {
        if (node.nodeType === 3 && node.nodeValue) {
          const translated = translateLabel(node.nodeValue)
          if (translated !== node.nodeValue) node.nodeValue = translated
        }
      }
    }
    const title = el.getAttribute?.('title')
    if (title === 'Atualizar agora') {
      el.setAttribute?.('title', 'Refresh now')
      el.setAttribute?.('aria-label', 'Refresh now')
    } else if (title) {
      const translatedTitle = translateLabel(title)
      if (translatedTitle !== title) el.setAttribute?.('title', translatedTitle)
    }
    const ariaLabel = el.getAttribute?.('aria-label')
    if (ariaLabel) {
      const translated = translateLabel(ariaLabel)
      if (translated !== ariaLabel) el.setAttribute?.('aria-label', translated)
    }
  }
}

export type { PanelLocale, PanelStrings }
