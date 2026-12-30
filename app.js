(function () {
  "use strict";

  var I18N = {
    "meta.title": {
      en: "Team Flow Cockpit — Read-only multi-bot cockpit for Orca",
      pt: "Team Flow Cockpit — Cockpit multi-bot somente leitura para o Orca"
    },
    "meta.description": {
      en: "Real-time, read-only Orca plugin for multi-bot orchestration: live workers, pipeline Kanban, vertical DAG, Gantt, handoffs, live tasks, and token and cost fidelity.",
      pt: "Plugin Orca somente leitura em tempo real para orquestração multi-bot: workers ativos, pipeline Kanban, DAG vertical, Gantt, handoffs, tarefas ao vivo e fidelidade de tokens e custo."
    },
    "skip": { en: "Skip to content", pt: "Pular para o conteúdo" },
    "nav.primary": { en: "Primary", pt: "Principal" },
    "nav.mobile": { en: "Mobile", pt: "Menu móvel" },
    "nav.features": { en: "Features", pt: "Recursos" },
    "nav.install": { en: "Install", pt: "Instalar" },
    "nav.changelog": { en: "Changelog", pt: "Changelog" },
    "nav.contributing": { en: "Contributing", pt: "Contribuindo" },
    "lang.label": { en: "Language", pt: "Idioma" },
    "header.githubLabel": { en: "Team Flow Cockpit on GitHub", pt: "Team Flow Cockpit no GitHub" },
    "cta.install": { en: "Install in Orca", pt: "Instalar no Orca" },
    "cta.github": { en: "View on GitHub", pt: "Ver no GitHub" },
    "menu.open": { en: "Open menu", pt: "Abrir menu" },
    "menu.close": { en: "Close menu", pt: "Fechar menu" },
    "hero.eyebrow": {
      en: "Read-only Orca plugin · Open source · MIT",
      pt: "Plugin Orca somente leitura · Código aberto · MIT"
    },
    "hero.title": {
      en: "Every bot, every item, one calm cockpit.",
      pt: "Todos os bots, todos os itens, um só cockpit."
    },
    "hero.subtitle": {
      en: "Watch your Orca bots, live workers, handoffs, and pipeline in real time — with round-by-round tokens, real costs, and an interactive vertical DAG, all in one read-only panel.",
      pt: "Acompanhe seus bots do Orca, workers ativos, handoffs e a esteira em tempo real — com tokens rodada a rodada, custos reais e um grafo DAG vertical interativo, tudo em um único painel somente leitura."
    },
    "hero.micro.os": { en: "Works on Windows · macOS · Linux", pt: "Funciona no Windows · macOS · Linux" },
    "hero.micro.readonly": { en: "Read-only Orca Plugin", pt: "Plugin Orca somente leitura" },
    "tabs.label": { en: "Cockpit showcase", pt: "Vitrine do cockpit" },
    "tab.fleet": { en: "Orchestrate fleet", pt: "Orquestrar frota" },
    "tab.pipeline": { en: "Pipeline & Kanban", pt: "Esteira & Kanban" },
    "tab.dag": { en: "DAG & Gantt Drawer", pt: "Drawer DAG & Gantt" },
    "tab.handoffs": { en: "Handoffs & Tasks", pt: "Handoffs & Tarefas" },
    "tab.tokens": { en: "Tokens & Cost", pt: "Tokens & Custo" },
    "tab.focus": { en: "Focus Mode", pt: "Modo Foco" },
    "tag.fleet": { en: "Live cockpit", pt: "Cockpit vivo" },
    "video.fleet": {
      en: "30 fps demo video of the Team Flow Cockpit live fleet with fictional demo bots",
      pt: "Vídeo demo 30 fps do cockpit ao vivo do Team Flow Cockpit com bots fictícios de demonstração"
    },
    "video.pipeline": {
      en: "30 fps demo video of the Team Flow Cockpit pipeline in List, Kanban, and Activity views",
      pt: "Vídeo demo 30 fps da esteira do Team Flow Cockpit nas vistas Lista, Kanban e Atividade"
    },
    "video.dag": {
      en: "30 fps demo video of the item drawer with vertical DAG graph, multi-wave Gantt, and Inspector",
      pt: "Vídeo demo 30 fps do drawer de item com grafo DAG vertical, Gantt multi-ondas e Inspetor"
    },
    "video.handoffs": {
      en: "30 fps demo video of multi-bot handoffs and the live task checklist",
      pt: "Vídeo demo 30 fps de handoffs multi-bot e do checklist de tarefas ao vivo"
    },
    "video.tokens": {
      en: "30 fps demo video of the tokens and cost charts with Base + Δ context and cost breakdown",
      pt: "Vídeo demo 30 fps dos gráficos de tokens e custo com contexto Base + Δ e detalhamento de custos"
    },
    "video.focus": {
      en: "30 fps demo video of Surgical Focus Mode with header switch, compact pending row, and rest drawer",
      pt: "Vídeo demo 30 fps do Modo Foco Cirúrgico com switch no cabeçalho, linha compacta pendente e gaveta de repouso"
    },
    "tag.pipeline": { en: "Pipeline", pt: "Pipeline" },
    "tag.dag": { en: "Drawer", pt: "Drawer" },
    "tag.handoffs": { en: "Handoffs", pt: "Handoffs" },
    "tag.tokens": { en: "Tokens & Cost", pt: "Tokens & Custo" },
    "tag.focus": { en: "Focus", pt: "Foco" },
    "panel.fleet.caption": {
      en: "A clean single-line topbar, collapsible Filters and Pipeline drawers, and bot cards with live workers, real model and effort, and independent RAM/CPU severity.",
      pt: "Topbar limpa em uma linha, gavetas recolhíveis de Filtros e Esteira, e cards de bots com workers ativos, modelo e esforço reais e severidade independente de RAM/CPU."
    },
    "chip.fleet.1": { en: "1-line topbar", pt: "Topbar em 1 linha" },
    "chip.fleet.2": { en: "Collapsible Filters & Pipeline drawers", pt: "Gavetas Filtros & Esteira recolhíveis" },
    "chip.fleet.3": { en: "RAM + CPU severity chip", pt: "Chip de severidade RAM + CPU" },
    "chip.fleet.4": { en: "Dark & Light themes", pt: "Temas Dark & Light" },
    "panel.pipeline.caption": {
      en: "Follow every item across List, Kanban, Backlog, and Completed views, with a live activity feed and on-demand completed history.",
      pt: "Acompanhe cada item nas vistas Lista, Kanban, Backlog e Finalizados, com feed de atividade ao vivo e histórico de finalizados sob demanda."
    },
    "chip.pipeline.1": { en: "List · Kanban · Backlog · Completed", pt: "Lista · Kanban · Backlog · Finalizados" },
    "chip.pipeline.2": { en: "Activity feed", pt: "Feed de atividade" },
    "chip.pipeline.3": { en: "On-demand completed history", pt: "Histórico de finalizados sob demanda" },
    "panel.dag.caption": {
      en: "Open any item for an interactive vertical DAG, a multi-wave Gantt, an on-demand Inspector, and an Audit Bento with clickable readers.",
      pt: "Abra qualquer item para ver um grafo DAG vertical interativo, um Gantt multi-ondas, o Inspetor sob demanda e uma Auditoria Bento com leitores clicáveis."
    },
    "chip.dag.1": { en: "Vertical DAG graph", pt: "Grafo DAG vertical" },
    "chip.dag.2": { en: "Multi-wave Gantt", pt: "Gantt multi-ondas" },
    "chip.dag.3": { en: "On-demand Inspector", pt: "Inspetor sob demanda" },
    "chip.dag.4": { en: "Audit Bento", pt: "Auditoria Bento" },
    "panel.handoffs.caption": {
      en: "Follow multi-bot handoffs through a purple parent-chat connector and collapsible wave accordion, with live multi-actor task checklists.",
      pt: "Acompanhe handoffs entre múltiplos bots com conector roxo de chat-pai e acordeão de ondas recolhível, além de checklists de tarefas multi-ator ao vivo."
    },
    "chip.handoffs.1": { en: "Purple parent-chat connector", pt: "Conector roxo de chat-pai" },
    "chip.handoffs.2": { en: "Collapsible wave accordion", pt: "Acordeão de ondas recolhível" },
    "chip.handoffs.3": { en: "Live task checklist", pt: "Checklist de tarefas ao vivo" },
    "chip.handoffs.4": { en: "todowrite / update_steps", pt: "todowrite / update_steps" },
    "panel.tokens.caption": {
      en: "Round-by-round Base + Δ context charts, real OpenCode cost, and Antigravity tokens with estimates — isolated Home and transparent coverage.",
      pt: "Gráficos de contexto Base + Δ rodada a rodada, custo real do OpenCode e tokens do Antigravity com estimativas — Home isolada e cobertura transparente."
    },
    "chip.tokens.1": { en: "Base + Δ round-by-round", pt: "Base + Δ rodada a rodada" },
    "chip.tokens.2": { en: "Real OpenCode cost", pt: "Custo real OpenCode" },
    "chip.tokens.3": { en: "Antigravity tokens & estimate", pt: "Tokens & estimativa Antigravity" },
    "chip.tokens.4": { en: "Isolated Home", pt: "Home isolada" },
    "panel.focus.caption": {
      en: "A discreet header switch keeps running bots highlighted, collapses idle bots with items into a single compact line, and tucks resting bots into a clickable footer drawer with an avatar stack.",
      pt: "Um switch discreto no cabeçalho mantém os bots rodando em destaque, colapsa bots ociosos com itens em uma única linha compacta e recolhe os bots em repouso em uma gaveta clicável no rodapé com avatar stack."
    },
    "chip.focus.1": { en: "Header focus switch", pt: "Switch de foco no cabeçalho" },
    "chip.focus.2": { en: "Compact line for idle bots with items", pt: "Linha compacta para ociosos com itens" },
    "chip.focus.3": { en: "Rest drawer with avatar stack", pt: "Gaveta de repouso com avatar stack" },
    "player.pauseAria": { en: "Pause demo video", pt: "Pausar vídeo de demonstração" },
    "player.playAria": { en: "Play demo video", pt: "Reproduzir vídeo de demonstração" },
    "player.progressAria": { en: "Demo video progress", pt: "Progresso do vídeo de demonstração" },
    "features.eyebrow": { en: "Features", pt: "Recursos" },
    "features.title": { en: "One cockpit. Full fleet clarity.", pt: "Um cockpit. Clareza total da frota." },
    "features.lead": {
      en: "Everything below ships in the plugin — no extra setup, no background services, no tracking.",
      pt: "Tudo abaixo já vem no plugin — sem configuração extra, sem serviços em segundo plano, sem rastreamento."
    },
    "f1.title": { en: "Clean single-line topbar", pt: "Topbar limpa em uma linha" },
    "f1.body": {
      en: "One compact bar with collapsible Filters and Pipeline drawers, plus a system chip that tracks RAM and CPU with independent severity levels.",
      pt: "Uma barra compacta com gavetas recolhíveis de Filtros e Esteira, além de um chip de sistema que acompanha RAM e CPU com severidades independentes."
    },
    "f2.title": { en: "Pipeline that adapts", pt: "Esteira que se adapta" },
    "f2.body": {
      en: "Switch between List, Kanban, Backlog, and Completed views, follow the live Activity feed, and browse completed history on demand.",
      pt: "Alterne entre as vistas Lista, Kanban, Backlog e Finalizados, acompanhe o feed de Atividade ao vivo e consulte o histórico de finalizados sob demanda."
    },
    "f3.title": { en: "DAG, Gantt & Inspector", pt: "DAG, Gantt & Inspetor" },
    "f3.body": {
      en: "An interactive vertical DAG and multi-wave Gantt for every item, an on-demand Inspector, and an Audit Bento with clickable readers and smart PR resolution.",
      pt: "Um grafo DAG vertical interativo e um Gantt multi-ondas para cada item, Inspetor sob demanda e uma Auditoria Bento com leitores clicáveis e resolução inteligente de PR."
    },
    "f4.title": { en: "Multi-bot handoffs", pt: "Handoffs multi-bot" },
    "f4.body": {
      en: "A purple parent-chat connector, collapsible wave accordion, compact completed waves, and real participants — even when one bot hands off to several others.",
      pt: "Conector roxo de chat-pai, acordeão de ondas recolhível, ondas concluídas compactas e participantes reais — mesmo quando um bot delega para vários outros."
    },
    "f5.title": { en: "Live task checklist", pt: "Checklist de tarefas ao vivo" },
    "f5.body": {
      en: "Multi-actor checklists fed by todowrite and update_steps, grouped by owner, handoff, worker, and validator.",
      pt: "Checklists multi-ator alimentados por todowrite e update_steps, agrupados por dono, handoff, worker e validador."
    },
    "f6.title": { en: "Tokens & cost fidelity", pt: "Fidelidade de tokens & custo" },
    "f6.body": {
      en: "Base + Δ round-by-round charts, real OpenCode cost, and Antigravity tokens with a transparent estimate — isolated Home and clear coverage.",
      pt: "Gráficos Base + Δ rodada a rodada, custo real do OpenCode e tokens do Antigravity com estimativa transparente — Home isolada e cobertura detalhada."
    },
    "f7.title": { en: "Cross-OS & paired servers", pt: "Cross-OS & servidores pareados" },
    "f7.body": {
      en: "Windows, macOS, and Linux ready with execFile and shell: false. Zero telemetry, strict CSP, and paired servers are strictly opt-in.",
      pt: "Pronto para Windows, macOS e Linux com execFile e shell: false. Zero telemetria, CSP restritiva e servidores pareados estritamente opt-in."
    },
    "f8.title": { en: "Surgical Focus Mode", pt: "Modo Foco Cirúrgico" },
    "f8.body": {
      en: "A discreet header switch highlights running bots, collapses idle bots with open items into one compact line, and gathers resting bots in a clickable footer drawer with an avatar stack.",
      pt: "Um switch discreto no cabeçalho destaca bots rodando, colapsa bots ociosos com itens abertos em uma linha compacta e reúne bots em repouso em uma gaveta clicável no rodapé com avatar stack."
    },
    "viz.filters": { en: "Filters", pt: "Filtros" },
    "viz.pipeline": { en: "Pipeline", pt: "Esteira" },
    "viz.zeroTelemetry": { en: "Zero telemetry · strict CSP", pt: "Zero telemetria · CSP restritiva" },
    "viz.focus": { en: "Focus", pt: "Foco" },
    "viz.focus.item": { en: "1 item", pt: "1 item" },
    "viz.focus.drawer": { en: "Rest · Show ▾", pt: "Repouso · Mostrar ▾" },
    "install.eyebrow": { en: "Install", pt: "Instalação" },
    "install.title": { en: "Install in Orca", pt: "Instale no Orca" },
    "install.lead": {
      en: "Add Team Flow Cockpit from the Orca Plugin Directory or run one command. No environment variables, no configuration.",
      pt: "Adicione o Team Flow Cockpit pelo Diretório de Plugins do Orca ou rode um comando. Sem variáveis de ambiente, sem configuração."
    },
    "install.note": {
      en: "After installing, open the Team Flow (activity) icon in Orca's sidebar.",
      pt: "Depois de instalar, abra o ícone Team Flow (activity) na barra lateral do Orca."
    },
    "install.cli.title": { en: "Orca CLI", pt: "CLI do Orca" },
    "install.quick.title": { en: "Quick Start · Team Lead bot", pt: "Início rápido · bot Team Lead" },
    "install.quick.note": {
      en: "Optional: start with a portable Team Lead bot paired with a ready-to-use SOUL.md.",
      pt: "Opcional: comece com um bot Team Lead portátil acompanhado de um SOUL.md pronto para uso."
    },
    "copy.label": { en: "Copy", pt: "Copiar" },
    "copy.copied": { en: "Copied", pt: "Copiado" },
    "copy.aria": { en: "Copy command", pt: "Copiar comando" },
    "copy.live": { en: "Command copied to clipboard", pt: "Comando copiado para a área de transferência" },
    "copy.failed": {
      en: "Could not copy automatically — select the command manually.",
      pt: "Não foi possível copiar automaticamente — selecione o comando manualmente."
    },
    "changelog.eyebrow": { en: "Changelog", pt: "Changelog" },
    "changelog.title": { en: "Recent highlights", pt: "Destaques recentes" },
    "clog.master.tag": { en: "master", pt: "master" },
    "clog.master.title": {
      en: "Surgical Focus Mode, calmer top & flow fidelity",
      pt: "Modo Foco Cirúrgico, topo mais limpo e fidelidade de fluxo"
    },
    "clog.master.body": {
      en: "Surgical Focus Mode with a discreet header switch, one-line compact idle rows, and a clickable rest drawer with avatar stack, plus the clean top without the oversized Needs you card, round-by-round Base + Δ tokens and real cost fidelity, vertical DAG, multi-wave Gantt, Audit Bento, persisted multi-bot handoff accordion, and live multi-actor tasks.",
      pt: "Modo Foco Cirúrgico com switch discreto no cabeçalho, linhas compactas de ociosos com itens e gaveta clicável de repouso com avatar stack, além do topo limpo sem o card gigante de Pendências, tokens Base + Δ rodada a rodada e fidelidade de custo real, DAG vertical, Gantt multi-ondas, Auditoria Bento, acordeão persistido de handoffs multi-bot e tarefas multi-ator ao vivo."
    },
    "clog.122.title": { en: "Completed filters & calmer topbar", pt: "Filtros de finalizados & topbar mais calma" },
    "clog.122.body": {
      en: "Completed item filters refined across 24h / 7d / 30d / All windows and Done / Cancelled outcomes, a simpler topbar, and independent RAM/CPU severity on the system chip.",
      pt: "Filtros de finalizados refinados em janelas 24h / 7d / 30d / Todos e desfechos Concluídos / Cancelados, topbar mais simples e severidade independente de RAM/CPU no chip de sistema."
    },
    "clog.120.title": { en: "Completed tab, PR/CI filters & alerts", pt: "Aba Finalizados, filtros PR/CI & alertas" },
    "clog.120.body": {
      en: "On-demand Completed tab reusing the item drawer, strict anti-false-positive PR/CI quick filters, and opt-in desktop alerts with hysteresis, cooldown, and snooze.",
      pt: "Aba Finalizados sob demanda reutilizando o drawer de item, filtros rápidos PR/CI com classificação estrita anti-falso-positivo e alertas desktop opt-in com histerese, cooldown e silenciar."
    },
    "clog.110.title": { en: "Terminal peek, search & bridge health", pt: "Terminal peek, busca & saúde da bridge" },
    "clog.110.body": {
      en: "Live Terminal Peek per worker, Quick Search, repository filter, Bridge Health popover with cache reset, sanitized diagnostics export, and handoff strips.",
      pt: "Live Terminal Peek por worker, Quick Search, filtro por repositório, popover Bridge Health com reset de cache, exportação de diagnóstico sanitizado e faixas de handoff."
    },
    "privacy.eyebrow": { en: "Privacy & security", pt: "Privacidade & segurança" },
    "privacy.title": { en: "Private by default. Read-only by design.", pt: "Privado por padrão. Somente leitura por design." },
    "p1.title": { en: "Zero telemetry", pt: "Zero telemetria" },
    "p1.text": {
      en: "No analytics, no tracking, no background network calls.",
      pt: "Sem analytics, sem rastreamento, sem chamadas de rede em segundo plano."
    },
    "p2.title": { en: "Strict CSP in the panel", pt: "CSP restritiva no painel" },
    "p2.text": {
      en: "The panel runs with default-src 'none', script-src 'self', and connect-src 'none'.",
      pt: "O painel roda com default-src 'none', script-src 'self' e connect-src 'none'."
    },
    "p3.title": { en: "Read-only by design", pt: "Somente leitura por padrão" },
    "p3.text": {
      en: "Never writes to your bots, workspaces, or files; only focuses views on explicit clicks.",
      pt: "Nunca grava nos seus bots, workspaces ou arquivos; apenas foca telas em cliques explícitos."
    },
    "p4.title": { en: "MIT License", pt: "Licença MIT" },
    "p4.text": {
      en: "Open source with original MIT assets and no third-party trademarks.",
      pt: "Código aberto com assets originais sob MIT e sem marcas de terceiros."
    },
    "contrib.eyebrow": { en: "Contributing", pt: "Contribuindo" },
    "contrib.title": { en: "Built in the open.", pt: "Feito em código aberto." },
    "contrib.lead": {
      en: "Issues, ideas, and pull requests are welcome. Start with the contributing guide, explore the code map, or open an issue.",
      pt: "Issues, ideias e pull requests são bem-vindos. Comece pelo guia de contribuição, explore o mapa do código ou abra uma issue."
    },
    "contrib.guide.title": { en: "Contributing guide", pt: "Guia de contribuição" },
    "contrib.guide.text": { en: "Setup, checks, and PR rules", pt: "Setup, checks e regras de PR" },
    "contrib.map.title": { en: "Codebase map", pt: "Mapa do código" },
    "contrib.map.text": { en: "Where every module and fixture lives", pt: "Onde vive cada módulo e fixture" },
    "contrib.issues.title": { en: "Open an issue", pt: "Abrir uma issue" },
    "contrib.issues.text": { en: "Bug reports and feature requests", pt: "Relatos de bug e pedidos de recurso" },
    "footer.tagline": {
      en: "Read-only multi-bot cockpit for Orca. Live fleet visibility across Windows, macOS, and Linux.",
      pt: "Cockpit multi-bot somente leitura para o Orca. Visibilidade ao vivo da frota em Windows, macOS e Linux."
    },
    "footer.langLabel": { en: "Language", pt: "Idioma" },
    "footer.product": { en: "Product", pt: "Produto" },
    "footer.resources": { en: "Resources", pt: "Recursos" },
    "footer.github": { en: "GitHub repository", pt: "Repositório no GitHub" },
    "footer.contributing": { en: "Contributing guide", pt: "Guia de contribuição" },
    "footer.codebaseMap": { en: "Codebase map", pt: "Mapa do código" },
    "footer.issues": { en: "Issues", pt: "Issues" },
    "footer.directory": { en: "Orca Plugin Directory", pt: "Diretório de Plugins do Orca" },
    "footer.license": { en: "MIT License", pt: "Licença MIT" },
    "footer.authorTitle": { en: "Author", pt: "Autor" },
    "footer.authorNote": { en: "Original MIT assets · No third-party trademarks", pt: "Assets originais sob MIT · Sem marcas de terceiros" },
    "footer.rights": { en: "© 2026 athosroque · MIT License · Built for Orca", pt: "© 2026 athosroque · Licença MIT · Feito para o Orca" },
    "footer.top": { en: "Back to top", pt: "Voltar ao topo" }
  };

  var STORAGE_LANG = "tfc-lang";
  var currentLang = "en";
  var copyTimers = new WeakMap();

  function t(key) {
    var entry = I18N[key];
    if (!entry) return key;
    return entry[currentLang === "pt-BR" ? "pt" : "en"] || entry.en;
  }

  function readStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {}
  }

  function setMeta(selector, value) {
    var node = document.querySelector(selector);
    if (node) node.setAttribute("content", value);
  }

  function applyLanguage(lang) {
    currentLang = lang === "pt-BR" ? "pt-BR" : "en";
    document.documentElement.lang = currentLang;

    var textNodes = document.querySelectorAll("[data-i18n]");
    Array.prototype.forEach.call(textNodes, function (node) {
      node.textContent = t(node.getAttribute("data-i18n"));
    });

    var ariaNodes = document.querySelectorAll("[data-i18n-aria-label]");
    Array.prototype.forEach.call(ariaNodes, function (node) {
      node.setAttribute("aria-label", t(node.getAttribute("data-i18n-aria-label")));
    });

    document.title = t("meta.title");
    setMeta('meta[name="description"]', t("meta.description"));
    setMeta('meta[property="og:title"]', t("meta.title"));
    setMeta('meta[property="og:description"]', t("meta.description"));
    setMeta('meta[name="twitter:title"]', t("meta.title"));
    setMeta('meta[name="twitter:description"]', t("meta.description"));

    var langButtons = document.querySelectorAll("[data-lang-toggle]");
    Array.prototype.forEach.call(langButtons, function (button) {
      var active = button.getAttribute("data-lang-toggle") === currentLang;
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });

    if (stageApi) stageApi.refresh();
    resetCopyFeedback();
    writeStorage(STORAGE_LANG, currentLang);
  }

  function initLanguage() {
    var buttons = document.querySelectorAll("[data-lang-toggle]");
    Array.prototype.forEach.call(buttons, function (button) {
      button.addEventListener("click", function () {
        applyLanguage(button.getAttribute("data-lang-toggle"));
      });
    });
    var stored = readStorage(STORAGE_LANG);
    applyLanguage(stored === "pt-BR" ? "pt-BR" : "en");
  }

  var STAGE_IDS = ["fleet", "pipeline", "dag", "handoffs", "tokens", "focus"];
  var STAGE_META = {
    fleet: {
      caption: "panel.fleet.caption",
      chips: ["chip.fleet.1", "chip.fleet.2", "chip.fleet.3", "chip.fleet.4"]
    },
    pipeline: {
      caption: "panel.pipeline.caption",
      chips: ["chip.pipeline.1", "chip.pipeline.2", "chip.pipeline.3"]
    },
    dag: {
      caption: "panel.dag.caption",
      chips: ["chip.dag.1", "chip.dag.2", "chip.dag.3", "chip.dag.4"]
    },
    handoffs: {
      caption: "panel.handoffs.caption",
      chips: ["chip.handoffs.1", "chip.handoffs.2", "chip.handoffs.3", "chip.handoffs.4"]
    },
    tokens: {
      caption: "panel.tokens.caption",
      chips: ["chip.tokens.1", "chip.tokens.2", "chip.tokens.3", "chip.tokens.4"]
    },
    focus: {
      caption: "panel.focus.caption",
      chips: ["chip.focus.1", "chip.focus.2", "chip.focus.3"]
    }
  };
  var STAGE_CHAPTERS = {
    fleet: [
      { at: 0, en: "Live cockpit & topbar chips", pt: "Cockpit vivo & chips da topbar" },
      { at: 1.9, en: "Filters drawer opens", pt: "Gaveta de filtros abre" },
      { at: 2.5, en: "Light / Dark theme switch", pt: "Troca de tema Light / Dark" },
      { at: 3.7, en: "Active bots & item cards", pt: "Bots ativos & cards de itens" }
    ],
    pipeline: [
      { at: 0, en: "Pipeline drawer opens", pt: "Gaveta da esteira abre" },
      { at: 1.6, en: "List view", pt: "Vista Lista" },
      { at: 2.5, en: "Kanban board", pt: "Quadro Kanban" },
      { at: 5.0, en: "Activity feed", pt: "Feed de atividade" },
      { at: 6.7, en: "Drawer closes", pt: "Gaveta fecha" }
    ],
    dag: [
      { at: 0, en: "Item row opens the drawer", pt: "Linha do item abre o drawer" },
      { at: 1.2, en: "Vertical DAG graph", pt: "Grafo DAG vertical" },
      { at: 3.1, en: "Multi-wave Gantt", pt: "Gantt multi-ondas" },
      { at: 4.5, en: "On-demand Inspector", pt: "Inspetor sob demanda" }
    ],
    handoffs: [
      { at: 0, en: "Multi-bot handoff accordion", pt: "Acordeão de handoffs multi-bot" },
      { at: 1.8, en: "Collapse & expand wave", pt: "Recolher & expandir onda" },
      { at: 3.5, en: "Live task checklist", pt: "Checklist de tarefas ao vivo" },
      { at: 5.3, en: "Tasks update in real time", pt: "Tarefas atualizam em tempo real" }
    ],
    tokens: [
      { at: 0, en: "Home card expands", pt: "Card Home expande" },
      { at: 1.5, en: "Base + Δ round-by-round chart", pt: "Gráfico Base + Δ rodada a rodada" },
      { at: 4.0, en: "Cache-miss round details", pt: "Detalhes da rodada com cache miss" },
      { at: 5.6, en: "Real cost in the item drawer", pt: "Custo real no drawer do item" }
    ],
    focus: [
      { at: 0, en: "Focus Mode switch", pt: "Switch do Modo Foco" },
      { at: 1.8, en: "Running bots only", pt: "Somente bots rodando" },
      { at: 3.0, en: "Compact pending row", pt: "Linha compacta de pendências" },
      { at: 4.7, en: "Rest drawer & avatar stack", pt: "Gaveta de repouso & avatar stack" }
    ]
  };

  var STAGE_TRANSITION_MS = 300;
  var activeStageId = null;
  var stageApi = null;

  function formatClock(seconds) {
    var value = isFinite(seconds) && seconds > 0 ? seconds : 0;
    var whole = Math.floor(value);
    var minutes = Math.floor(whole / 60);
    var rest = whole % 60;
    return minutes + ":" + (rest < 10 ? "0" : "") + rest;
  }

  function setTabHash(id) {
    var hash = "#tab=" + id;
    if (window.location.hash === hash) return;
    try {
      window.history.replaceState(window.history.state, "", hash);
    } catch (error) {
      window.location.hash = "tab=" + id;
    }
  }

  function renderStageMeta(id) {
    var meta = STAGE_META[id];
    if (!meta) return;
    var caption = document.querySelector("[data-stage-caption]");
    if (caption) {
      caption.setAttribute("data-i18n", meta.caption);
      caption.textContent = t(meta.caption);
    }
    var chips = document.querySelector("[data-stage-chips]");
    if (chips) {
      chips.textContent = "";
      meta.chips.forEach(function (key) {
        var item = document.createElement("li");
        item.setAttribute("data-i18n", key);
        item.textContent = t(key);
        chips.appendChild(item);
      });
    }
  }

  function initStage() {
    var list = document.querySelector('[role="tablist"]');
    var stage = document.querySelector("[data-stage]");
    if (!list || !stage) return;
    var tabs = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
    var indicator = list.querySelector("[data-tab-indicator]");
    var layers = {};
    var videos = {};
    tabs.forEach(function (tab) {
      var id = tab.getAttribute("data-tab");
      var panel = document.getElementById(tab.getAttribute("aria-controls"));
      layers[id] = panel;
      videos[id] = panel ? panel.querySelector("video") : null;
    });
    var stepEl = document.querySelector("[data-stage-step]");
    var timeEl = document.querySelector("[data-stage-time]");
    var progressEl = document.querySelector("[data-stage-progress]");
    var fillEl = document.querySelector("[data-stage-progress-fill]");
    var toggleBtn = document.querySelector("[data-video-toggle]");
    var pauseTimer = null;
    var indicatorFrame = null;

    function reducedMotion() {
      return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }

    function tabFor(id) {
      for (var i = 0; i < tabs.length; i += 1) {
        if (tabs[i].getAttribute("data-tab") === id) return tabs[i];
      }
      return null;
    }

    function updateIndicator() {
      if (!indicator || !activeStageId) return;
      var tab = tabFor(activeStageId);
      if (!tab) return;
      indicator.style.width = tab.offsetWidth + "px";
      indicator.style.transform = "translateX(" + tab.offsetLeft + "px)";
    }

    function nudgeTabIntoView(tab) {
      if (!tab) return;
      var left = tab.offsetLeft;
      var right = left + tab.offsetWidth;
      if (left < list.scrollLeft) list.scrollLeft = Math.max(0, left - 4);
      else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth + 4;
    }

    function updateChapter() {
      var id = activeStageId;
      if (!id) return;
      var video = videos[id];
      var meta = STAGE_META[id];
      if (meta) {
        var caption = document.querySelector("[data-stage-caption]");
        if (caption && caption.getAttribute("data-i18n") !== meta.caption) renderStageMeta(id);
      }
      var time = video && isFinite(video.currentTime) ? video.currentTime || 0 : 0;
      var duration = video && isFinite(video.duration) ? video.duration || 0 : 0;
      var chapters = STAGE_CHAPTERS[id] || [];
      var activeChapter = chapters[0] || null;
      for (var i = 0; i < chapters.length; i += 1) {
        if (time + 0.04 >= chapters[i].at) activeChapter = chapters[i];
      }
      if (stepEl && activeChapter) {
        stepEl.textContent = currentLang === "pt-BR" ? activeChapter.pt : activeChapter.en;
      }
      if (timeEl) timeEl.textContent = formatClock(time) + " / " + formatClock(duration);
      var pct = duration > 0 ? Math.min(100, Math.max(0, (time / duration) * 100)) : 0;
      if (fillEl) fillEl.style.width = pct.toFixed(2) + "%";
      if (progressEl) progressEl.setAttribute("aria-valuenow", String(Math.round(pct)));
    }

    function syncToggle() {
      if (!toggleBtn) return;
      var video = activeStageId ? videos[activeStageId] : null;
      var paused = !video || video.paused || video.ended;
      toggleBtn.classList.toggle("is-paused", paused);
      var key = paused ? "player.playAria" : "player.pauseAria";
      toggleBtn.setAttribute("data-i18n-aria-label", key);
      toggleBtn.setAttribute("aria-label", t(key));
    }

    function pauseInactive() {
      Object.keys(videos).forEach(function (id) {
        var video = videos[id];
        if (!video || id === activeStageId) return;
        video.autoplay = false;
        video.pause();
      });
    }

    function schedulePauseInactive() {
      if (pauseTimer) {
        window.clearTimeout(pauseTimer);
        pauseTimer = null;
      }
      if (reducedMotion()) {
        pauseInactive();
        return;
      }
      pauseTimer = window.setTimeout(function () {
        pauseTimer = null;
        pauseInactive();
      }, STAGE_TRANSITION_MS + 40);
    }

    function activate(id, options) {
      if (!layers[id]) return;
      options = options || {};
      var initial = options.initial === true;
      var previousId = activeStageId;
      if (!initial && previousId === id) {
        if (options.hash) setTabHash(id);
        return;
      }
      var video = videos[id];
      activeStageId = id;
      tabs.forEach(function (tab) {
        var tabId = tab.getAttribute("data-tab");
        var active = tabId === id;
        tab.setAttribute("aria-selected", active ? "true" : "false");
        tab.tabIndex = active ? 0 : -1;
        if (options.focus && active) tab.focus();
        var layer = layers[tabId];
        if (layer) {
          layer.classList.toggle("is-active", active);
          layer.setAttribute("aria-hidden", active ? "false" : "true");
          if ("inert" in layer) layer.inert = !active;
        }
      });
      renderStageMeta(id);
      updateIndicator();
      nudgeTabIntoView(tabFor(id));
      if (pauseTimer) {
        window.clearTimeout(pauseTimer);
        pauseTimer = null;
      }
      if (initial) pauseInactive();
      else schedulePauseInactive();
      if (video) {
        video.preload = "auto";
        try {
          video.currentTime = 0;
        } catch (error) {}
        var shouldPlay = !(initial && reducedMotion());
        video.autoplay = shouldPlay;
        if (shouldPlay) {
          var promise = video.play();
          if (promise && typeof promise.catch === "function") promise.catch(function () {});
        } else if (!video.paused) {
          video.pause();
        }
      }
      updateChapter();
      syncToggle();
      if (options.hash) setTabHash(id);
    }

    Object.keys(videos).forEach(function (id) {
      var video = videos[id];
      if (!video) return;
      video.addEventListener("timeupdate", function () {
        if (id === activeStageId) updateChapter();
      });
      video.addEventListener("loadedmetadata", function () {
        if (id === activeStageId) updateChapter();
      });
      video.addEventListener("durationchange", function () {
        if (id === activeStageId) updateChapter();
      });
      video.addEventListener("play", function () {
        if (id === activeStageId) syncToggle();
      });
      video.addEventListener("pause", function () {
        if (id === activeStageId) syncToggle();
      });
    });

    tabs.forEach(function (tab) {
      tab.addEventListener("click", function () {
        activate(tab.getAttribute("data-tab"), { hash: true });
      });
    });

    list.addEventListener("keydown", function (event) {
      var key = event.key;
      var currentIndex = tabs.indexOf(document.activeElement);
      if (currentIndex === -1) {
        tabs.some(function (tab, index) {
          if (tab.getAttribute("aria-selected") === "true") {
            currentIndex = index;
            return true;
          }
          return false;
        });
      }
      if (currentIndex === -1) return;
      var nextIndex = null;
      if (key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
      else if (key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
      else if (key === "Home") nextIndex = 0;
      else if (key === "End") nextIndex = tabs.length - 1;
      else return;
      event.preventDefault();
      var target = tabs[nextIndex];
      activate(target.getAttribute("data-tab"), { focus: true, hash: true });
      if (typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });

    if (toggleBtn) {
      toggleBtn.addEventListener("click", function () {
        var video = activeStageId ? videos[activeStageId] : null;
        if (!video) return;
        if (video.paused || video.ended) {
          var promise = video.play();
          if (promise && typeof promise.catch === "function") promise.catch(function () {});
        } else {
          video.pause();
        }
      });
    }

    function scheduleIndicator() {
      if (indicatorFrame) window.cancelAnimationFrame(indicatorFrame);
      indicatorFrame = window.requestAnimationFrame(function () {
        indicatorFrame = null;
        updateIndicator();
      });
    }

    window.addEventListener("resize", scheduleIndicator);
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(scheduleIndicator).observe(list);
    }

    window.addEventListener("hashchange", function () {
      var match = /^#tab=([a-z0-9-]+)$/i.exec(window.location.hash || "");
      if (!match) return;
      var next = match[1];
      if (layers[next] && next !== activeStageId) activate(next, {});
    });

    var initialMatch = /^#tab=([a-z0-9-]+)$/i.exec(window.location.hash || "");
    var initialId = initialMatch && layers[initialMatch[1]] ? initialMatch[1] : STAGE_IDS[0];
    activate(initialId, { initial: true });
    if (indicator) {
      window.requestAnimationFrame(function () {
        updateIndicator();
        indicator.classList.add("is-ready");
      });
    }

    stageApi = {
      refresh: function () {
        if (!activeStageId) return;
        renderStageMeta(activeStageId);
        updateChapter();
        syncToggle();
        updateIndicator();
      },
      getActiveId: function () {
        return activeStageId;
      }
    };
  }

  function legacyCopy(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (error) {
      ok = false;
    }
    document.body.removeChild(area);
    return ok;
  }

  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text).then(
        function () {
          return true;
        },
        function () {
          return legacyCopy(text);
        }
      );
    }
    return Promise.resolve(legacyCopy(text));
  }

  function resetCopyFeedback() {
    var buttons = document.querySelectorAll("[data-copy-target]");
    Array.prototype.forEach.call(buttons, function (button) {
      var timer = copyTimers.get(button);
      if (timer) {
        window.clearTimeout(timer);
        copyTimers.delete(button);
      }
      button.classList.remove("is-copied");
      var label = button.querySelector("[data-copy-label]");
      if (label) label.textContent = t("copy.label");
      button.setAttribute("aria-label", t("copy.aria"));
    });
  }

  function showCopied(button, live) {
    var existing = copyTimers.get(button);
    if (existing) window.clearTimeout(existing);
    var label = button.querySelector("[data-copy-label]");
    button.classList.add("is-copied");
    if (label) label.textContent = t("copy.copied");
    if (live) live.textContent = t("copy.live");
    var timer = window.setTimeout(function () {
      button.classList.remove("is-copied");
      var labelNode = button.querySelector("[data-copy-label]");
      if (labelNode) labelNode.textContent = t("copy.label");
      copyTimers.delete(button);
    }, 2000);
    copyTimers.set(button, timer);
  }

  function initCopyButtons() {
    var buttons = document.querySelectorAll("[data-copy-target]");
    var live = document.getElementById("copy-live");
    Array.prototype.forEach.call(buttons, function (button) {
      button.addEventListener("click", function () {
        var target = document.getElementById(button.getAttribute("data-copy-target"));
        if (!target) return;
        var text = target.textContent.trim();
        copyText(text).then(function (result) {
          if (result === false) {
            if (live) live.textContent = t("copy.failed");
            return;
          }
          showCopied(button, live);
        });
      });
    });
  }

  function initMenu() {
    var button = document.querySelector("[data-menu-toggle]");
    var menu = document.getElementById("mobile-menu");
    if (!button || !menu) return;

    function setOpen(open) {
      menu.hidden = !open;
      button.setAttribute("aria-expanded", open ? "true" : "false");
      button.setAttribute("data-i18n-aria-label", open ? "menu.close" : "menu.open");
      button.setAttribute("aria-label", t(open ? "menu.close" : "menu.open"));
    }

    button.addEventListener("click", function () {
      setOpen(menu.hidden);
    });

    menu.addEventListener("click", function (event) {
      var target = event.target;
      if (target && typeof target.closest === "function" && target.closest("a")) {
        setOpen(false);
      }
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !menu.hidden) {
        setOpen(false);
        button.focus();
      }
    });

    var media = window.matchMedia("(min-width: 860px)");
    function handleChange(event) {
      if (event.matches) setOpen(false);
    }
    if (typeof media.addEventListener === "function") media.addEventListener("change", handleChange);
    else if (typeof media.addListener === "function") media.addListener(handleChange);

    setOpen(false);
  }

  function boot() {
    initStage();
    initCopyButtons();
    initMenu();
    initLanguage();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
