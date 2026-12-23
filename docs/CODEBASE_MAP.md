# Mapa do Código — Team Flow Cockpit

Plugin Orca `athosroque.team-flow-cockpit` (versão `1.3.0`, `trusted-worker`, painel HTML `mission-control` na sidebar como **Team Flow**). O worker Node (`src/worker.ts`) agrega bots, itens e workers; o painel browser-safe (`src/panel-frame.ts`) renderiza o snapshot recebido do worker.

## 1. Mapa de módulos em `src/`

Arquivos de teste (`*.test.ts` e `*.dom.test.ts`) ficam ao lado dos módulos e são executados por `orca plugin test . --json`.

| Arquivo | Responsabilidade | Símbolos / tipos principais |
| --- | --- | --- |
| `src/worker.ts` | Worker trusted-worker: ativação, coleta local/CLI, push do snapshot, status bar, alertas, ações e histórico de finalizados. | `activate`, `deactivate`, `gather`, `publishSnapshot`, `prepareSnapshotCandidate`, `readSettings`, `collectDoneHistory`, `MAX_POST_BYTES`, `MAX_WORKER_SHOWS`, `MAX_BOT_CHATS` |
| `src/panel-frame.ts` | Painel HTML: render, reconciliação DOM, abas, filtros, cards, subcards, Drawer, feed e eventos. | `render`, `patchTelemetryDom`, `topBar`, `botsSection`, `pipeline`, `kanbanBoard`, `activityFeedHtml`, `renderDrawer`, `workerThread`, `botChartHtml`, `workerToolLogPanelHtml` |
| `src/panel.html` | Documento do iframe com CSP restritiva; `#root`, `#drawer`, `#drawer-backdrop`. | CSP `default-src 'none'` / `connect-src 'none'`; carrega `panel-frame.ts` |
| `src/panel.css` | Estilos do tema claro/escuro, grid de bots, gráfico, badges, Kanban e Drawer. | `.bot-card`, `.thread`, `.bot-chart-area`, `.kb-board`, `.drawer` |
| `src/protocol.ts` | Contrato tipado painel ↔ worker. | augmentação `PluginRequests` (`snapshot:initial`, `snapshot:refresh`, `action:*`, `settings:activate-paired-server`, `hosts:list-paired`) e `PluginPanelEvents` (`snapshot`) |
| `src/types.ts` | Tipos JSON do snapshot, bots, itens, workers, telemetria e ações. | `TelemetrySnapshot`, `BotNode`, `TaskFlowItem`, `WorkerExecution`, `TokenRoundSeries`, `LocalUsageSnapshot`, `ActivityFeedEvent`, `ActivityFeedOutcome`, `WorkerToolLogState` |
| `src/data/activity-feed.ts` | Feed Temporal read-only dos últimos 25 eventos em BRT, sem inferir bot por pasta/horário. | `buildActivityFeed`, `readActivityFeed`, `truncateFeedText`, `formatActivityDetail`, `MAX_ACTIVITY_FEED_EVENTS = 25` |
| `src/data/activity-view.ts` | Filtros, contagens e formatação browser-safe do feed (tom/rótulo semântico e ator/destino separados). | `filterActivityFeed`, `countActivityFilters`, `loadSavedActivityFilter`, `saveActivityFilter`, `ACTIVITY_FILTERS`, `activityBadgeLabel`, `activityBadgeTone`, `activityActorParts`, `resolveActivityEventOpenTarget`, `ACTIVITY_FILTER_STORAGE_KEY` |
| `src/data/agent-icons.ts` | Mapeia motor/agente para ícone em `assets/agent-icons`. | `agentIconFor`, `agentIconFileFor` |
| `src/data/agent-mail.ts` | Parseia pedidos/mensagens de agent mail e resolve remetente (dono, worker, bot, sessão). | `parseAgentMail`, `resolveAgentMailSenderSession`, `resolveAgentMailSenderWorker`, `findAgentMailSenderBot`, `isStructWorkerHandle` |
| `src/data/antigravity-telemetry.ts` | Lê `transcript.jsonl` do Antigravity (somente leitura, cache por `nativeId` e `mtimeMs:size`). | `readAntigravityTranscript`, `parseAntigravityTranscript`, `resolveAntigravitySessionsDir`, `clearAntigravityTelemetryCache` |
| `src/data/backlog-esteira.ts` | Backlog local da esteira em `localStorage`; `planned` sem worker ativo entra automaticamente. | `loadBacklogState`, `saveBacklogState`, `reconcileBacklogState`, `decideBacklogPlacement`, `moveItemToBacklog`, `bringItemToActive`, `BACKLOG_STORAGE_KEY` |
| `src/data/bot-drag.ts` | Regras browser-safe do drag-and-drop de cards de bot pelo grip. | `armBotCardFromTarget`, `canStartBotDrag`, `BOT_CARD_DRAG_SELECTOR`, `BOT_DRAG_GRIP_SELECTOR` |
| `src/data/bot-fs-reader.ts` | Lê `~/.orca/bots/*/bot.json` e avatar; normaliza motor/modelo e papéis. | `loadBotRecords`, `mergeBotRecords`, `modelLabelFor`, `modelStatusFor`, `resolveAvatarSource`, `clearAvatarCache`, `launchFieldsFromBotConfig` |
| `src/data/bot-registry.ts` | Identidade determinística de bots (mascote e cor por hash estável). | `MASCOT_CODES`, `deterministicMascotFor`, `deterministicAccentFor`, `mascotAssetFor`, `slugifyBotName`, `normalizeBotKey` |
| `src/data/bot-view.ts` | Filtros de estado dos bots, ordenação `Por atividade`/manual e persistência segura. | `filterBotsByState`, `sortBotsByActivity`, `resolveDisplayedBots`, `reorderBotIds`, `loadSavedBotOrder`, `BOT_ORDER_STORAGE_KEY` |
| `src/data/brt-time.ts` | Formatação de relógio/data em `America/Sao_Paulo` (BRT, GMT-3) com fallback fixo. | `formatBrtClockParts` |
| `src/data/cockpit-search.ts` | Busca e filtros auxiliares de itens/bots/repositórios. | `normalizeSearchQuery`, `extractRepoOptions`, `matchesItemSearch`, `matchesBotSearch`, `renderSearchBarHtml` |
| `src/data/demo-fixture.ts` | Fixture 100% fictício para demos e screenshots. | `buildDemoSnapshot` |
| `src/data/diagnostics-export.ts` | Gera diagnóstico JSON sanitizado (segredos redigidos) e dossiê Markdown legado. | `buildSanitizedDiagnosticsJson`, `renderDiagnosticsPopoverHtml`, `buildItemDossierMarkdown`, `formatCliCommandForPlatform` |
| `src/data/dom-patch.ts` | Reconciliação leve de DOM sem bibliotecas, preservando foco, hover, `<details>` e Drawer. | `patchContainerHtml`, `morphChildren`, `morphElement`, `syncElementAttributes`, `domKeyOf` |
| `src/data/done-history.ts` | Normalização/filtro de finalizados por janela e desfecho; converte item para o Drawer. | `normalizeDoneHistoryItems`, `filterDoneHistoryItems`, `doneHistoryItemToDrawerItem` |
| `src/data/drawer-text.ts` | Formatador browser-safe dos blocos do Drawer (próximo passo, pronto quando, descrição). | `escapeHtml`, `splitNextStep`, `splitDoneCriteria`, `parseDescriptionBlocks`, `renderDescriptionHtml`, `renderDoneMeans`, `renderNextStepFlow` |
| `src/data/esteira-classificacao.ts` | Classificação determinística da esteira por sinais reais do snapshot. | `classifyTaskFlowItem`, `classifyEsteiraSignals`, `effectiveStageForItem`, `withEffectiveStage`, `handoffTargetKindOf`, `normalizePrSignalState` |
| `src/data/graph-builder.ts` | Funções puras que montam o snapshot e compactam pelo orçamento de bytes. | `buildSnapshot`, `compactSnapshotToByteBudget`, `deriveStage`, `deriveStatus`, `deriveNextStep`, `buildItemTimeline`, `buildSessionBotMap`, `utf8ByteLength`, `MAX_FULL_FIELD_CHARS` |
| `src/data/handoff-view.ts` | Monta cards de handoffs/delegações e pills de vínculo. | `buildHandoffCards`, `renderHandoffsBarHtml`, `renderHandoffLinkPillHtml`, `findActiveHandoffForItem`, `handoffRelatedBotIds` |
| `src/data/i18n.ts` | Camada i18n pt-BR/en do painel e tradução do DOM. | `resolvePanelLocale`, `getPanelStrings`, `translateUiTextToEnglish`, `translatePanelDomToEnglish`, `PanelStrings` |
| `src/data/item-delegations.ts` | Resolve cadeia item → handoff → sessões/workers delegados (puro, sem Node). | `createItemDelegationResolver`, `resolveItemDelegation`, `parseModelWithEffort`, `modelLabelForModelSource`, `mergeDispatchLinksWithUsage`, `MAX_DELEGATION_DEPTH` |
| `src/data/json-snapshot.ts` | Fronteira JSON do snapshot (remove `undefined`/valores não finitos). | `toJsonSnapshot` |
| `src/data/kanban-esteira.ts` | Agrupamento do Kanban pelos estágios reais e persistência do modo de visualização. | `groupItemsByStage`, `needsYouItems`, `loadSavedPipelineViewMode`, `savePipelineViewMode`, `KANBAN_STAGE_ORDER`, `PIPELINE_VIEW_STORAGE_KEY` |
| `src/data/local-overlay.ts` | Overlay local opcional (`localOverlayPath`, desligado por padrão) para papéis, cores e rótulos. | `loadLocalOverlay`, `parseLocalOverlay`, `applyOverlayToBotRecords`, `defaultLocalOverlayPath`, `expandHomePath`, `LOCAL_OVERLAY_FILENAME` |
| `src/data/local-runtime.ts` | Resolve caminhos cross-OS dos bancos locais e timestamps UTC. | `resolveLocalUsagePaths`, `parseUtcTimestampMs`, `LocalUsageDbPaths` |
| `src/data/local-usage.ts` | Leitura read-only de tempo/tokens/rodadas/modelos/finalizados nas fontes locais. | `readLocalUsage`, `emptyLocalUsageSnapshot`, `MAX_ROUNDS_PAYLOAD = 32` |
| `src/data/model-context.ts` | Lê o teto de contexto real do modelo no cache `models.json` do OpenCode. | `readModelContextLimits`, `contextLimitForModelSource`, `resolveOpencodeModelsCachePath`, `parseModelContextCatalog` |
| `src/data/open-actions.ts` | Ações de navegação no Orca (`bot.open`, `workspace.open`, `worktree.history.back`). | `openBot`, `openWorkspace`, `goHomeBack`, `matchesBotWorkspace`, `botFallback`, `workspaceFallback` |
| `src/data/open-feedback.ts` | Feedback de sucesso/falha das ações de abertura. | `openSuccessFeedback`, `openFailureFeedback`, `openErrorFeedback`, `workspaceEndedExecutionNotice` |
| `src/data/opencode-config.ts` | Lê modelo global do OpenCode (`opencode.jsonc`/`.json`) com parser JSONC e cache. | `parseJsonc`, `readOpencodeGlobalModel`, `opencodeConfigPaths`, `clearOpencodeConfigCache` |
| `src/data/orca-cli-bridge.ts` | Ponte com `orca ... --json`: `execFile` com `shell: false`, cache TTL, coalescing e degradação. | `OrcaCliBridge`, `createBridge`, `resolveOrcaCommand`, `mapWithConcurrency`, `environmentArgs`, `parseCliJson` |
| `src/data/orca-session.ts` | Normaliza IDs `orca_session_id`/`ORCA_SESSION_ID`. | `normalizeOrcaSessionId`, `extractOrcaSessionId`, `extractOrcaSessionIds`, `isOrcaSessionUuid` |
| `src/data/pedido-text.ts` | Limpeza/seleção do texto de pedido do worker. | `cleanPedidoText`, `cleanPedidoTooltip`, `selectPedidoText` |
| `src/data/png.ts` | Codec PNG mínimo em Node puro para reduzir `avatar.png` a thumbnail. | `decodePng`, `encodePng`, `downscale`, `pngToDataUrl` |
| `src/data/pr-ci-filters.ts` | Classificação anti-falso-positivo de PR/CI e URL segura de checks. | `buildPrCiContext`, `classifyItemPrCi`, `matchesPrCiFilter`, `countPrCiFilters`, `prChecksUrlFor` |
| `src/data/remote-bot-avatars.ts` | Lê bots/avatares do host remoto via SSH com cache de 120s e timeout curto. | `loadRemoteBotRecords`, `parseRemoteBotMetadata`, `parseRemoteAvatarPayload`, `remoteSshExecutable`, `isSafeSshTarget` |
| `src/data/subcard-view.ts` | Rótulos amigáveis do subcard (`Worker #N`), item vinculado e pill de revisão. | `buildWorkerOrdinalIndex`, `friendlyWorkerLabel`, `friendlyDispatchLabel`, `resolveLinkedItemForWorker`, `reviewStatusForItem` |
| `src/data/system-metrics.ts` | Coleta CPU/RAM do host/processo e diagnóstico de memória. | `createSystemMetricsCollector`, `computeSystemMetrics`, `buildMemoryDiagnosticsResult`, `parseDiagnosticsMemory`, `aggregateCpuTicks` |
| `src/data/terminal-peek.ts` | Peek/foco do terminal via Host API, com sanitização ANSI/XSS. | `peekWorkerTerminal`, `focusWorkerTerminal`, `stripAnsi`, `sanitizeTerminalLines` |
| `src/data/terminal-peek-view.ts` | Decide quando oferecer o Terminal (só PTY real) e renderiza o peek. | `shouldOfferTerminalPeek`, `isStructuredWorkerHandle`, `isTerminalCapabilityError`, `renderTerminalPeekHtml` |
| `src/data/usage-enrich.ts` | Enriquece snapshot/finalizados com tokens, tempo, rodadas, feed e mini-log. | `applyLocalUsageToDoneHistory`, `buildItemUsage`, `publicDispatchUsage`, `chatTokensFor`, `chatRoundsFor`, `workerToolLogFor` |
| `src/data/usage-format.ts` | Formatação browser-safe de tokens e durações. | `formatTokenCount`, `formatTokenUsageBreakdown`, `formatDurationPrecise`, `formatDispatchDuration`, `summarizeDispatchDurations` |
| `src/data/usage-rounds.ts` | Faixas de cor do contexto, pills/tooltips e cache hit das rodadas. | `contextTier`, `botContextHealth`, `effectiveContextCap`, `detectCacheMissRound`, `cacheHitRate`, `BOT_CONTEXT_GREEN_MAX_PCT = 45`, `BOT_CONTEXT_YELLOW_MAX_PCT = 60`, `BOT_CONTEXT_ORANGE_MAX_PCT = 90` |
| `src/data/view-helpers.ts` | Formatação/apresentação compartilhada, inclusive datas BRT e thresholds. | `formatBrasiliaDateTime`, `formatBrasiliaClock`, `formatUtcTimesToBrasilia`, `resolveThresholds`, `stageLongLabel`, `workerStateLabel`, `classifyWorkerAttention` |
| `src/data/worker-alerts.ts` | Alertas desktop opt-in (`notifyOnWorkerFailure`, `notifyOnStaleWorker`) com histerese e cooldown. | `WorkerAlertTracker`, `WorkerAlertSettings`, `WORKER_ALERT_COOLDOWN_MS`, `POLL_CLOCK_JUMP_MS` |
| `src/data/worker-report-reader.ts` | Lê relatório final/metadados do worker em `orchestration.db` e `bot-items.sqlite`. | `readWorkerReport` |
| `src/data/worker-report-view.ts` | Renderiza o relatório do worker no Drawer com fallback copiável. | `renderWorkerReportHtml`, `workerShowCommand` |
| `src/data/worker-tool-log.ts` | Mini-log read-only das últimas 5 tools (OpenCode `part` e Antigravity `transcript.jsonl`). | `readWorkerToolLogs`, `composeWorkerToolLog`, `mergeLiveActionIntoToolLog`, `parseOpencodeToolParts`, `parseAntigravityToolTranscript`, `MAX_WORKER_TOOL_LOG_ENTRIES = 5` |

## 2. Fontes de dados locais (read-only)

- **Bancos do Orca**: `resolveLocalUsagePaths` resolve o diretório Orca por SO (`%APPDATA%\orca` ou `%APPDATA%\Orca` no Windows; `~/Library/Application Support/orca|Orca` no macOS; `~/.config/orca|Orca`, `$XDG_DATA_HOME/orca`, `~/.orca` no POSIX) e escolhe o primeiro que contém `orchestration.db`. Arquivos: `orchestration.db`, `bot-items.sqlite`, `agent-session-domain.db`.
- **Tabelas lidas**: `bot-items.sqlite` (`items`, `item_links`, `item_events`); `orchestration.db` (`dispatch_contexts`, `messages`, `worker_dispatches`, `worker_dock_facts`, `worker_presence`, `worker_dock_delegations`, `tasks`); `agent-session-domain.db` (`agent_session_records`, campo `record_json` com provider/model/effort/`providerContextBoundary`); `opencode.db` (`session`, `message`, `part`).
- **OpenCode**: `opencode.db` é procurado em `$XDG_DATA_HOME/opencode/opencode.db`, `~/.local/share/opencode/opencode.db`, `%APPDATA%/opencode/opencode.db`, `~/Library/Application Support/opencode/opencode.db` e `~/.opencode/opencode.db`. O teto de contexto vem de `models.json` (`$XDG_CACHE_HOME/opencode/models.json`, `~/.cache/opencode/models.json`, `~/Library/Caches/opencode/models.json` ou `%LOCALAPPDATA%/opencode/models.json`).
- **Antigravity**: diretório `agy-sessions` em `orcaDataDir`, `%APPDATA%/orca|Orca/agy-sessions`, `~/Library/Application Support/orca|Orca/agy-sessions`, `~/.config/orca|Orca/agy-sessions`, `$XDG_DATA_HOME/orca/agy-sessions` ou `~/.orca/agy-sessions`; o transcript é `<hash>/brain/<nativeId>/.system_generated/logs/transcript.jsonl` (linhas `source: MODEL`, `type: PLANNER_RESPONSE`).
- **Acesso**: SQLite via `node:sqlite` (`DatabaseSync`) com `{ readOnly: true, timeout: 1000 }`; DB ausente/corrompido degrada para vazio sem lançar. Também lê `~/.orca/bots/*/bot.json` e `avatar.png` (read-only), overlay local somente se `localOverlayPath` estiver definido, e o CLI `orca ... --json` pelo bridge (`bot list`, `bot item list --bot`, `bot chats --all`, `worktree ps --since 7d`, `worker list`, `worker show`, `host list`, `agent list`).
- **Teto de snapshot**: `MAX_POST_BYTES = 256 * 1024` em `src/worker.ts`. `prepareSnapshotCandidate` chama `compactSnapshotToByteBudget` (`graph-builder.ts`); `publishSnapshot` mede bytes UTF-8 com `utf8ByteLength` e só faz `panels.post('snapshot', ...)` se couber. Se estourar após compactação, registra aviso, atualiza a status bar para warning, mantém o último snapshot em cache e adia a atualização em tempo real; a compactação trunca textos longos (`MAX_FULL_FIELD_CHARS = 4_000`) e poda `sessionBots`, timeline, itens, edges, feed e mini-log.

## 3. Superfícies de UI

- **Abas de itens**: `Ativos (N) | Backlog (N) | Finalizados`; na aba Ativos há o toggle `Lista | Kanban | Atividade` (`team-flow-cockpit:pipeline-view:v1`, persistido em `localStorage` com tolerância a erro).
- **Top bar e filtros**: chips `N Você`, `N Ativo`, `N Espera`, `Local N`, `SSH N`; botão `Filtros` expande `Estado` (`Todos`, `Ativos`, `Revisão`, `Não ociosos`, `Bloq.`) e `Motor` (`Antigravity`, `OpenCode Go`), além de `Snooze 30m`; banner de filtro por bot; `sysChip` de RAM/CPU com popover de diagnóstico de memória; botão `↻` de refresh.
- **Cards de bot**: Home no topo com `Home ↗`; agent card v2 com modelo curto e esforço, ferramenta do worker em linha; última atividade real multi-chat (`lastActivityAtMs`, sem `Somente Home`); card ocioso compacto (`botCompactCard`), Modo Foco (`SOUL.md` oculta no corpo e integral no `title`, ocultando inativos/ociosos sem atividade recente mesmo com telemetria histórica), ordenação `Por atividade`/manual e drag-and-drop; badge `Local` oculto nos cards (`SSH` preservado); badges (`needs you`, `Permissão`, `Sem crédito`, `Erro`, `Pausado`, `filtro ativo`) e pills `ctx`/tokens/cache; bolinha/borda/rótulo/gráfico usam a mesma fonte de estado.
- **Gráfico de 4 cores e subcards**: `botChartHtml` segue o chat mais recente com telemetria (`bot.telemetryChat`, rótulos `Home · N rodadas` ou `Último chat · N rodadas`), mostra as últimas 16 rodadas (`DEFAULT_ROUND_BARS`), autoescala pelo pico e faixas por teto real (`contextTier`: verde até 45%, amarelo 60%, laranja 90%, vermelho acima); barras empilhadas cache/novo/miss; bot ocioso nasce recolhido com `▸/▾ Gráfico` (`expandedBotCharts` preservado no `patchTelemetryDom`) e bot ativo expande automaticamente.
- **Métricas dentro do Gráfico (item 141)**: a pílula `ctx` permanece na linha principal do card (`botContextPill`); `cache hit` (`cacheHitPillHtml`) e os contadores `↑/↻/↓` (`botTokensPill`) ficam no cabeçalho interno `.bot-chart-telemetry` apenas quando o gráfico está expandido (via `options.telemetryHtml` de `botChartHtml`), com `flex-wrap`, tooltips e classes semânticas preservadas; estados sem cache hit/tokens não renderizam pílula vazia nem separador órfão. `workerThread` renderiza subcards de workers/chats (Home não duplicada): `Worker #N`, cópia do `ctx_...`, badge do item, revisão, métricas expansíveis, `Terminal` (PTY) e mini-log `Tools` (até 5 entradas, `MAX_WORKER_TOOL_LOG_ENTRIES = 5`).
- **Kanban**: colunas na ordem real do funil `spec → autor → review-local → auditor → integration → release → human-gate` (`KANBAN_STAGE_ORDER`), faixa `Needs you`, funil de contagens, cards com stage badge, PR/CI e menu `⋯` de Backlog; colunas vazias colapsam.
- **Backlog e Finalizados**: `Mover p/ Backlog` / `Trazer p/ Ativos` no card/linha/`⋯`/Drawer; Backlog em `localStorage`. Finalizados filtra `24h / 7d / 30d / Todos` e `Concluídos / Cancelados`, com cache de 5 minutos e reuso do Drawer.
- **Atividade**: `Atividade recente (BRT)`, até 25 eventos, filtros `Todos | Handoffs | Workers | Itens` (`team-flow-cockpit:activity-filter:v1`) com contagem por filtro, separadores de data em BRT, badges semânticos com cores distintas por desfecho/tom (`Concluído`, `Cancelado`, `Erro`, `Handoff`, `Pergunta`, `Resposta` etc., tema claro/escuro), origem/destino separados (`→ <destino>` sem corte), detalhe expansível e botão `Abrir worker/chat ↗`. Com a aba `Atividade` selecionada, a faixa `Ativos / Backlog / Finalizados` fica oculta (reaparecendo em `Lista` e `Kanban`); cada linha da `Atividade` expande em accordion inline (`▸`/`▾` com contraste reforçado no hover/expandido) com `Abrir Item #N` e `Abrir worker/chat ↗` (PR #34).
- **Drawer do item**: `ITEM #`, badges de origem/repo/host, ações `Abrir Worktree ↗`, `Abrir Chat ↗`, `Home ↗` e menu `⋯` de Backlog; tabela de propriedades (Status + stepper, Estágio, Tempo, Tokens, Dono, Atribuído a, Pull Request + checks, Dispatches com cópia de `orca orchestration worker-show --dispatch ...`, Último worker, Sessão, Issue), blocos de Pergunta, Nota de fechamento, Motivo da espera, Próximo passo, Pronto quando, Descrição, Soneca, execuções/timeline, relatório do worker e rodapé.
- **Demais elementos**: cards de `humanGate` (`needs-you`), faixa de handoffs, popover de legenda, popover de diagnóstico com `Exportar diagnóstico JSON` sanitizado via `orca.files.saveAs`, card de onboarding (comando `orca bot create --offer` do Team Lead, reload e ativação opt-in de servidor pareado), tema claro/escuro do Orca e idiomas pt-BR/en.

## 4. Invariantes obrigatórias

- **Preservar `assets/`**: `assets/icon.png` (256×256, ≤256 KB), `assets/cover.png` (1600×1000, ≤1 MB), `assets/screenshot-dark.png` e `assets/screenshot-light.png` (≥1280×800, ≤1,5 MB cada), `assets/agent-icons/*.png` e `assets/bot-mascots/*.svg`; total de imagens ≤8 MB (verificado em `src/manifest.test.ts`).
- **Sem `Exportar MD` nem botões Exportar/Importar**: `panel-frame.test.ts` afirma ausência de `Exportar MD` no painel, Drawer e histórico; `i18n.ts` ainda contém chaves legadas `exportMd`, e `diagnostics-export.ts` mantém `buildItemDossierMarkdown`, mas nenhum botão de exportar/importar Markdown é renderizado. O único export visível é o diagnóstico JSON sanitizado.
- **Sem alerta/invenção de modelo**: o modelo só aparece quando confirmado pelo host/`bot.json`/`agent-session-domain.db`; `modelStatusFor` só marca `standard` com modelo explícito e retorna `unspecified` sem modelo, sem alerta de modelo fora do padrão (comentário em `bot-fs-reader.ts` e teste de regressão em `panel-frame.test.ts`).
- **Zero `node:*` no bundle do painel/iframe**: `src/data/browser-imports.test.ts` percorre o grafo de imports de runtime a partir de `panel-frame.ts` e falha se alcançar builtins Node (com ou sem prefixo `node:`) ou módulos Node-only (`bot-fs-reader`, `graph-builder`, `orca-cli-bridge`, `png`, `terminal-peek`); há checagem opcional de bundle com esbuild.
- **Datas e horas sempre em BRT**: `brt-time.ts` usa `America/Sao_Paulo` com fallback fixo GMT-3; `view-helpers.ts` expõe `formatBrasiliaDateTime`, `formatBrasiliaClock` e `formatUtcTimesToBrasilia`; feed, Drawer, tool-log e relatórios exibem sufixo `BRT`, sem UTC cru.
- **UTF-8 sem BOM + LF**: arquivos de texto em UTF-8 sem BOM com quebra LF; `.gitattributes` usa `* -text` e qualquer arquivo novo deve ser gravado em UTF-8 sem BOM e `\n`.
- **Sem stubs em `node_modules/orca`**: os testes importam `orca/testing` e `orca/worker`; `orca plugin test` resolve `orca` para os arquivos que o Orca distribui, e `node_modules/` está no `.gitignore` — não criar `node_modules/orca`.
- **Privacidade e read-only**: CSP do painel tem `default-src 'none'` e `connect-src 'none'`; nenhum banco é aberto para escrita; não há escrita automática em `~/.orca/bots/`; `workspace:write` só é usado em clique explícito (`open-actions.ts`).

## 5. Limitações factuais

- **`orca bot item set/done/cancel` exige a sessão do bot dono**: esses comandos operam na sessão do bot dono do item (como o `orca bot item --help` descreve: itens do próprio bot/dono); o cockpit é somente leitura e não os invoca.
- **Backlog só em `localStorage` local**: persistido em `team-flow-cockpit:backlog:v1` e `team-flow-cockpit:backlog-active-overrides:v1`; não altera o status do item no Orca, não sincroniza entre máquinas/hosts e se perde ao limpar o storage (falha de storage não derruba o painel).
- **Teto de 256 KB**: snapshot que excede `MAX_POST_BYTES` mesmo após compactação não é publicado; o cockpit mantém o último snapshot em cache, registra warning e adia a atualização em tempo real.
- **Degradação silenciosa**: ausência de `node:sqlite`, DB inexistente/corrompido ou schema diferente resulta em dados vazios/fallback, nunca em exceção; sem `transcript.jsonl` do Antigravity o card mostra `sem telemetria local` e o mini-log mostra aviso em vez de “0 ações”.
- **Escopos e tetos**: `MAX_WORKER_SHOWS = 6`, `MAX_BOT_CHATS = 24`, `MAX_ROUNDS_PAYLOAD = 32`, feed com 25 eventos e orçamento de detalhe de 20 000 bytes, mini-log com 5 tools, e sem inferência de bot por pasta/horário no feed (só timestamps reais).
- **Servidores pareados**: `targetEnvironment` é `local` por padrão (remoto só por opt-in); ações em ambiente pareado podem retornar comando de fallback em vez de abrir; avatares remotos usam SSH com cache de 120 s e timeout de 6 s.
- **Terminal**: o peek só é oferecido para worker com PTY real; sessões e workers estruturados (`structworker_*`) nunca exibem o botão.
- **Abrir chat específico**: Host API 1.10 só expõe `workspace.open({ workspaceId })`, sem `bot.open`/`bots.chats.open`; cards mantêm `Home ↗` funcional.
- **Sem `package.json`/build**: o repositório não tem `package.json` nem etapa de build; arquivos `.ts/.tsx/.mts/.jsx` são carregados diretamente pelo Orca e a validação oficial é feita pelo CLI (ver abaixo).

## 6. Comandos oficiais (Windows/PowerShell)

Não há scripts npm/lint/typecheck/build no repositório; os comandos abaixo vêm do README, de `orca.yaml` (`orca plugin types .`) e do workflow `.github/workflows/ci.yml`.

```powershell
$orca = "C:\Users\athos\AppData\Local\Programs\orca\resources\bin\orca.exe"

& $orca plugin types .                 # regenera tipagens em .orca/types
& $orca plugin validate . --json       # valida manifesto e pasta (offline)
& $orca plugin test . --json           # executa a suíte de testes (node:test)
& $orca plugin check . --json          # valida + renderiza o painel + checagens estáticas
& $orca plugin inspect . --json        # mostra contribuições, acessos e content hash
& $orca plugin dev load . --json       # carrega como plugin de desenvolvimento
& $orca plugin dev reload              # recarrega plugins de desenvolvimento
& $orca plugin dev watch .             # carrega e acompanha logs/reloads
```

- `dev load` pode exigir `--approve <fingerprint>`; o Orca recarrega automaticamente ao mudar arquivos, e `dev reload` força a recarga quando necessário. Não existe comando `plugin build` nem `npm run build` neste repositório: o carregamento de `.ts` dispensa build.
- No CI (`Team Flow Cockpit CI`, `windows-latest`, Node 24, Orca `1.4.313`), o gate de PR roda `plugin types`, `plugin validate --json`, `plugin test --json` e `plugin check --json` em `pull_request` para `master`/`main` (sem gatilho `push`).
