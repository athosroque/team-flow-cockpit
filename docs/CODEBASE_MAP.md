# Mapa do Código — Team Flow Cockpit

Plugin Orca público `team-flow-cockpit` (v1.3.0, `trusted-worker`, painel HTML `mission-control` como **Team Flow**). `src/worker.ts` agrega o snapshot read-only; `src/panel-frame.ts` renderiza no iframe browser-safe. Índice enxuto com âncoras conferidas no código atual.

## Entrada e painel

- `src/worker.ts` — worker trusted-worker: `export default activate(orca)`, `deactivate`, `readSettings`, `gather`, `signatureOf`, `prepareSnapshotCandidate`, `publishSnapshot`, `collectDoneHistory`; tetos `MAX_POST_BYTES = MAX_SNAPSHOT_BYTES` (256 KiB), `MAX_WORKER_SHOWS = 6`, `MAX_BOT_CHATS = 24`.
- `src/panel-frame.ts` — render e eventos do painel: `render`, `renderDrawer`, `botCard`, `botCompactCard`, `workerThread`, `botsSection`, `pipeline`, `kanbanBoard`, `activityFeedHtml`, `botChartHtml`, `dispatchUsageHtml`, `patchTelemetryDom`, `updateBotCardActivityDom`; importa `insightWorkerDisplay`/`insightWorkerMetaHtml`/`renderItemInsightsHtml` de `item-insights-view.ts` e `patchContainerHtml` de `dom-patch.ts`.
- `src/panel.html` — iframe com CSP restritiva e `#root`/`#drawer`/`#drawer-backdrop`.
- `src/panel.css` — estilos claro/escuro.
- `src/protocol.ts` — contrato tipado painel↔worker.
- `src/types.ts` — tipos JSON do snapshot e execuções.
- Contratos de chat/Home (itens 145/148/158): **Opção C** com **Home limpa** sem rótulo, `recentNonHomeChat` e link `bot-secondary-chat-link`; `chat-origin.ts` (`resolveChatOrigin`) com rótulos `Passado por`/`Sent by`.
- Polimento #162: `truncatePedidoText`/`MAX_CARD_PEDIDO_CHARS` em `pedido-text.ts`, `hasLocalBotCardActivity` em `bot-card-activity.ts`, `friendlyWorkerTag` (`⚡ WORKER #N`) em `subcard-view.ts`; delegação deduplica execução e usa `botCardHandoffChatLabel`; gráficos internos de thread (`expandedThreadCharts`) nascem recolhidos e resetam com os da Home em `visibilitychange`/`pagehide`.

## Dados críticos (âncoras exatas)

- `src/data/bot-card-activity.ts` — `deriveBotCardActivity`, `deriveBotCardRecentCollapse`, `deriveBotCardHomeCollapse`, `formatHomeDonutScopeText`, `sanitizeBotCardInlineText`, `normalizeBotCardLocale`, `isRunningExecution`; tipos `BotCardActivity`, `BotCardPriorityTone`.
- `src/data/bot-card-delegation.ts` — `deriveBotActiveDelegations`, `MAX_VISIBLE_DELEGATION_TARGETS = 2`; tipos `BotActiveDelegationSummary`, `BotDelegationTargetSummary`, `BotDelegationLiveLine`, `BotDelegationDropdownEntry`, `BotCardDelegationInput`.
- `src/data/item-insights-view.ts` — `insightWorkerDisplay`, `insightWorkerMetaHtml`, `renderItemInsightsHtml`; tipos `ItemInsightsViewState`, `InsightWorkerDisplay`.
- `src/data/item-flow.ts` — `matchBotByExactToken`, `findBotByIdentity`, `extractBotFolderFromPath`, `resolveHandoffTargetBot`, `resolveItemFlowBots`; tipos `BotIdentityLike`, `ItemFlowBotRef`, `ItemFlowBots`, `HandoffTargetBotHints`.
- `src/data/i18n.ts` — `resolvePanelLocale`, `getPanelStrings`, `translateUiTextToEnglish`, `translatePanelDomToEnglish`; `PanelStrings`, `PanelLocale`.
- `src/data/dom-patch.ts` — `patchContainerHtml`, `morphChildren`, `morphElement`, `syncElementAttributes` (parse em `<template>` inerte sob CSP).
- `scripts/ui-audit-fixtures.mjs` — `loadScenarios()` determinístico com 8 IDs para `--scenario <id>`: `clean-home-idle`, `worker-plus-chat-running`, `parallel-chat-running`, `home-active-with-chart`, `narrow-vs-wide`, `light-theme-and-en`, `drawer-item-insights`, `bot-card-visibility`; constantes `NOW_ISO`, `NOW_MS`, `NARROW_WIDTH`, `DRAWER_MID_WIDTH`, `WIDE_WIDTH`, `SNAPSHOT_BYTE_LIMIT`.
- `scripts/test-file.mjs` — runner focado `npm run test:file -- <arquivo>`; exports `ORCA_TEST_REGISTER_ENV`, `REGISTER_RELATIVE_PATHS`, `USAGE`, `discoverOrcaExecutables`, `resourceRootsFromExecutable`, `candidateRegisterPaths`, `resolveTestRegister`, `validateTestFiles`, `buildNodeTestArgs`, `runTestFile`.
- `scripts/ui-audit.mjs` — harness local; exports `parseArgs`, `selectScenarios`, `compilePanelBundle`, `createAuditServer`, `runAudit`. Flags `--out-dir <dir>`, `--scenario <id>`/`--scenario=<id>` (focado: 1 cenário, sem mosaico); sem `--scenario` roda os 8 + mosaico.

## Outros módulos de `src/data/` (Node puro)

- Snapshot/infra: `graph-builder.ts` (`buildSnapshot`, `compactSnapshotToByteBudget`), `json-snapshot.ts` (`toJsonSnapshot`), `local-runtime.ts` (`resolveLocalUsagePaths`), `brt-time.ts` (`formatBrtClockParts`), `view-helpers.ts` (`formatBrasiliaDateTime`, `resolveThresholds`, `workerStateLabel`).
- Bots/telemetria: `bot-fs-reader.ts`, `bot-registry.ts`, `bot-view.ts` (filtros/ordem/host), `bot-drag.ts`, `model-context.ts`, `local-usage.ts`, `local-overlay.ts`, `usage-enrich.ts`, `usage-format.ts`, `usage-rounds.ts`, `opencode-config.ts`, `remote-bot-avatars.ts`, `agent-icons.ts`, `demo-fixture.ts`.
- Workers/itens: `item-delegations.ts`, `item-insights-parser.ts`, `item-insights-reader.ts`, `handoff-view.ts`, `worker-report-reader.ts`, `worker-report-view.ts`, `worker-tool-log.ts`, `subcard-view.ts`, `agent-mail.ts`, `pedido-text.ts`, `chat-origin.ts`, `terminal-peek.ts`, `terminal-peek-view.ts`, `open-actions.ts`, `open-feedback.ts`, `orca-cli-bridge.ts`, `orca-session.ts`, `diagnostics-export.ts`, `drawer-text.ts`, `task-checklist-view.ts`, `session-tasks.ts`.
- Esteira/feed/busca: `esteira-classificacao.ts`, `kanban-esteira.ts`, `backlog-esteira.ts`, `done-history.ts`, `pr-ci-filters.ts`, `activity-feed.ts`, `activity-view.ts`, `cockpit-search.ts`, `system-metrics.ts`, `worker-alerts.ts`, `png.ts`.

## Scripts auxiliares

- `scripts/ui-audit-checks.mjs` — 4 baterias puras (`BATTERY_IDS`: `anti-duplication`, `click-contract`, `css-geometry`, `i18n-payload`), `evaluateAntiDuplication`, `evaluateClickContract`, `evaluateCssGeometry`, `evaluateI18nPayload`, `getClickProbes`, `formatBrtDateTime`, `utf8ByteLength`.
- `scripts/ui-audit-mosaic.mjs` — `MOSAIC_WIDTH = 1800`, `planMosaicRows`, `buildMosaicHtml`, `renderMosaicPng`, `readPngDimensions`.
- `scripts/ui-audit-report.mjs` — `buildMarkdownReport`; `scripts/ui-audit-bridge.mjs` — `buildBridgeScript`; `scripts/ui-audit-deps.mjs` — `loadEsbuild`, `loadPlaywrightCore`, `loadUiAuditDeps`; `scripts/ui-audit-chromium.mjs` — `resolveChromiumExecutable`.

## Testes

- `src/**/*.test.ts` e `src/**/*.dom.test.ts` — suíte (`node:test`) executada por `orca plugin test .`; cobre módulos puros, DOM do painel, manifesto e browser-imports.
- `src/ui-audit.test.ts` — fixtures/mosaico/baterias do harness; `src/ui-audit-scenario.test.ts` — parser/filtro de `--scenario` sem abrir Chromium.
- `scripts/test-file.test.ts` — cobre `scripts/test-file.mjs`: exit 0 em teste verde, exit ≠ 0 em falha intencional e sem argumentos, descoberta do register e validação de argumentos.

## Invariantes críticas

- **Proibido `?query` em imports dinâmicos de teste** (quebra o runner do CI `orca plugin test`).
- **CSP e `patchContainerHtml`**: `panel.html` usa `default-src 'none'`, `script-src 'self'`, `connect-src 'none'`; proibido `onclick`/handler inline que viole CSP — usar `<template>` inerte/DOM seguro e delegação de eventos com `addEventListener`; `patchContainerHtml` reconcilia in-place preservando foco, hover, `<details>` e Drawer.
- **Datas em BRT**: `America/Sao_Paulo` (GMT-3) via `brt-time.ts`/`view-helpers.ts`, sem UTC cru.
- **UTF-8 sem BOM + LF** em todos os arquivos; `.gitattributes` usa `* -text`.
- **Preservar `assets/`** (ícones, capas, screenshots, agente/mascotes) — verificado em `src/manifest.test.ts`.
- **Plugin público sem caminhos locais/privados** em código, testes ou docs.
- **Zero `node:*` no bundle do painel** (`src/data/browser-imports.test.ts`); não criar `node_modules/orca`.
- **Snapshot ≤ 256 KiB** após compactação; dados read-only, sem escrita em bancos ou `~/.orca/bots/`.

## Comandos rápidos

- Iteração: `npm run test:file -- <arquivo.test.ts>`; UI focada: `node scripts/ui-audit.mjs --scenario <id>`.
- Gate final (1×, sem pipes que mascarem exit code): `orca plugin validate .`, `orca plugin test .`, `orca plugin check .`.
