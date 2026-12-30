# Team Flow Cockpit

![Team Flow Cockpit cover](assets/cover.png)

[Landing Page](https://athosroque.github.io/team-flow-cockpit/) · [Install in Orca](https://orca.dev/plugins/athosroque.team-flow-cockpit?catalog=community) · [GitHub](https://github.com/athosroque/team-flow-cockpit) · [English](#english) · [Português (BR)](#português-br)

Real-time, read-only multi-bot cockpit for Orca: bot cards, live workers, human-gate items, and pipeline status across Windows, macOS, and Linux.

> **Public showcase:** explore the interactive landing page at <https://athosroque.github.io/team-flow-cockpit/> — built from [`site/`](site/index.html) with fictional demo data, zero external dependencies, and an English / Português (BR) toggle.

---

## English

### Install

- **Orca Plugin Directory:** [Open in Orca](https://orca.dev/plugins/athosroque.team-flow-cockpit?catalog=community)
- **Orca CLI:**

```sh
orca plugin install athosroque.team-flow-cockpit
```

After installing, open the **Team Flow** (`activity`) icon in Orca's sidebar.

### What's new in 1.3.0+ (master)

- **Clean single-line topbar:** one compact topbar with collapsible **Filters** and **Pipeline** drawers, while the system chip shows RAM and CPU side by side with independent amber/red severity.
- **Pipeline views:** switch between **List**, **Kanban**, **Backlog**, and **Completed** views, follow the live **Activity** feed, and browse completed history on demand (`24h / 7d / 30d / All`, `Done / Cancelled`).
- **Interactive item drawer:** vertical **DAG graph** (SVG, CSP-safe) with a `Graph / List` toggle, multi-wave **Gantt** (`W1..Wn` with `ctx X%`), on-demand **Inspector**, **Audit Bento** open by default with clickable readers, real participants/handoffs, and smart PR resolution (no false pending PR).
- **Multi-bot handoffs:** purple parent-chat connector, persisted wave accordion, compact completed waves, real delegation counts, and multiple handoffs per bot without losing the owner card hierarchy.
- **Live Tasks checklist:** multi-actor task groups (`todowrite` / `update_steps`) showing owner, handoff, worker, and validator progress in one checklist.
- **Tokens & Cost fidelity:** round-by-round `Base + Δ` context charts, real OpenCode cost with verifiable public pricing (no invented rates), Antigravity tokens/estimate with an isolated Home, and transparent coverage.
- **Real local telemetry (OpenCode + Antigravity):** bot cards and worker rows read each round's real telemetry from the local transcript (`transcript.jsonl`), using the model's real context ceiling, percentage-based colors, cache-miss detection, and immediate `/clear` reset.
- **Rounds, tokens, and time:** per-worker and per-item time, input/output tokens per bot, worker, and item, plus delegated workers and handoffs in the item drawer.
- **Fixed Home + per-worker dropdown:** the Home card stays pinned at the top and each worker or chat opens an inline dropdown with isolated metrics and a round count.
- **Stable `By activity` filter:** bots working at the same time no longer swap positions on every refresh.
- **Subcard Option A + flicker-free refresh:** compact single-line footer with `Worker #N`, quick copy of `ctx_...`, clickable item badge, and DOM reconciliation that preserves open tooltips, dropdowns, `<details>`, and the drawer during live updates.
- **Agent card v2 + Terminal button:** live short model and effort on the agent card, worker tool on its own line, and the Terminal peek offered only to real PTY workers.
- **Surgical Focus Mode (Proposta A):** a discreet switch in the bots header highlights running bots, collapses idle bots with open items into a single compact line, and gathers resting bots in a clickable footer drawer with an avatar stack. Recorded in [`assets/demo-focus-mode.gif`](assets/demo-focus-mode.gif).
- **Clean top without the oversized Needs you card:** the giant pending card was removed from the top of the panel; pending work stays visible in bot cards, pipeline views, and alerts.
- **CI as a PR gate:** `Team Flow Cockpit CI` runs plugin `validate`, `test`, and `check` on every pull request.

### What's new in 1.2.2

- **Completed tab filters:** removed the duplicate `Todos` button from the filter bar; the period filter (`24h / 7d / 30d / Todos`) and the outcome filters (`Concluídos / Cancelados`) remain.

### What's new in 1.2.1

- **Simplified top bar:** removed the search bar and the `PR / CI` quick filters; the `State` and `Engine` filters, `Snooze 30m`, and the selected-bot banner remain.
- **Completed tab refinements:** the `Refresh` button now spins only the `↻` glyph, and the completed list/drawer shows all real item data (description, done criteria, close note, assignee, issue, linked workspace, dispatches/timeline, session title, and BRT timestamps) without overriding the real description with the close note.
- **System chip:** shows RAM and CPU side by side with independent amber/red severity (CPU amber from 70%, red from 88%) and the button border reflects the highest severity.

### What's new in 1.2.0

- **Completed tab on demand:** browse finished items with `24h / 7d / 30d / All` windows and `Done / Cancelled` outcome filters, served from a 5-minute cache and reusing the existing item drawer (no extra buttons).
- **PR / CI quick filters:** `CI failing`, `Ready to merge`, `CI running`, and `No PR` with strict anti-false-positive classification, plus a safe `Open Checks ↗` link for valid GitHub PRs only.
- **Opt-in Desktop Alerts:** `notifyOnWorkerFailure` and `notifyOnStaleWorker` (both off by default) with anti-false-positive safeguards: initial baseline, 2-consecutive-poll hysteresis, post-suspend/clock-jump protection, retention under degraded data, a 15-minute cooldown, and a discreet `Snooze 30m` button.

### What's new in 1.1.1

- `STRUCTWORKER_<UUID>` senders are humanized instead of showing the raw technical handle.
- `worker_done` returns are labeled **Reply** in the mail block (localized in English and pt-BR).

### What's new in 1.1.0

- Live Terminal Peek per worker with a Focus Terminal action.
- Quick Search (`/` and `Ctrl+K` / `Cmd+K`) and a Repository filter.
- Bridge Health Popover with Cache Reset, plus Sanitized Diagnostics JSON export (`files.saveAs`).
- Bot Handoffs/Delegations strip and configurable RAM/Stale thresholds (settings and local overlay).

### Demo Gallery

> **Note:** The cover, screenshots, and demo clips below are rendered using **100% fictional demo data** (*Team Lead*, *Frontend*, *QA*, *Docs* working on *Alpha App* and *Core API*).

![Team Flow Cockpit cover (fictional demo data)](assets/cover.png)

**Screenshots (Dark & Light)**

| Dark theme | Light theme |
| --- | --- |
| ![Team Flow Cockpit dark theme (demo data)](assets/screenshot-dark.png) | ![Team Flow Cockpit light theme (demo data)](assets/screenshot-light.png) |

**Demo clips**

| Pipeline & Kanban | DAG & Gantt Drawer |
| --- | --- |
| ![Pipeline demo: List, Kanban, Backlog, and Completed views with the activity feed](assets/demo-pipeline.gif) | ![Item drawer demo: vertical DAG graph, multi-wave Gantt, Inspector, and Audit Bento](assets/demo-drawer-dag-gantt.gif) |
| **Handoffs & Tasks** | **Tokens & Cost** |
| ![Handoffs demo: purple parent-chat connector, collapsible wave accordion, and live task checklist](assets/demo-handoffs-tasks.gif) | ![Tokens and cost demo: Base + Δ round-by-round charts, OpenCode cost, and Antigravity tokens](assets/demo-tokens-cost.gif) |

**Surgical Focus Mode (Proposta A)**

![Surgical Focus Mode demo: discreet header switch, compact one-line idle row, and clickable rest drawer with avatar stack](assets/demo-focus-mode.gif)

> **Focus Mode:** the header switch highlights running bots, collapses idle bots with open items into one compact line, and gathers resting bots in a clickable footer drawer with an avatar stack.

The [landing page](https://athosroque.github.io/team-flow-cockpit/) adds interactive tabs for all six clips, a Dark/Light toggle, keyboard navigation (`ArrowLeft` / `ArrowRight`), and deep links such as `#tab=pipeline`.

### Quick Start

1. **Plug & Play with your existing bots:** Open the **Team Flow** panel. The plugin automatically discovers your local Orca bots, open items, live workers, and active chats—no configuration or environment variables required.
2. **Start with 1 starter bot (`templates/bots/team-lead/`):** If you have 0 bots yet, the empty-state onboarding card gives you a 1-click copy command for a portable starter **Team Lead** bot, paired with the ready-to-use [`templates/bots/team-lead/SOUL.md`](templates/bots/team-lead/SOUL.md):

```sh
orca bot create --offer --name 'Team Lead' --purpose 'Coordinate tasks, keep items organized with clear done criteria, and propose specialist bots on demand via orca bot create --offer.'
```

### Cross-OS & Paired Servers

- **Windows, macOS, and Linux ready:**
  - Automatically detects Orca's own CLI executable first, then falls back cleanly per platform: `orca.exe` on Windows (`win32`), `orca` / `orca-ide` on macOS and Linux.
  - Optional `cliPath` setting (`"Auto-detect"` by default) lets you pin a custom CLI binary path if needed.
  - Every subprocess runs via `execFile` with `shell: false` (never `shell: true`, never bare `orca` via shell on Windows).
  - **Zero mandatory environment variables.**
- **Paired servers strictly opt-in:**
  - `targetEnvironment` defaults strictly to `"local"` (no remote CLI calls and no SSH spawns unless you explicitly opt in via Settings or the empty-state onboarding card).
  - No hardcoded hostnames, IPs, or personal paths anywhere in the plugin.
- **Optional local overlay (`localOverlayPath`):**
  - Disabled/empty by default (reads nothing from disk when empty).
  - When set (for example `~/.orca/team-flow-cockpit.local.json`), safely expands `~` using `os.homedir()` + `path.join()` on Windows, macOS, and Linux.

### Settings

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `cliPath` | string | `""` (`Auto-detect`) | Optional path to the Orca CLI binary (`orca.exe` on Windows, `orca` / `orca-ide` on POSIX). |
| `language` | enum (`auto`, `en`, `pt-BR`) | `"auto"` | Panel language (`Follow Orca`, `English`, `Português (BR)`). |
| `localOverlayPath` | string | `""` | Optional local customization JSON path. Disabled when empty; expands `~` cross-OS. |
| `targetEnvironment` | string | `"local"` | Strictly `"local"` by default. Set a paired Orca environment selector to opt in to remote bots. |
| `includeLocalBots` | boolean | `true` | Include local bots alongside an opted-in paired server, deduplicated. |
| `remoteLabel` | string | `""` | Optional friendly display label for an opted-in paired environment (e.g. `Workstation`). |
| `ownerName` | string | `""` | Optional human operator name displayed in human-gate items. |
| `refreshIntervalSeconds` | integer (5–120) | `15` | Background safety refresh interval after first panel use. |
| `notifyOnNeedsYou` | boolean | `true` | Show a desktop notification when a new item enters `Needs you`. |
| `showDoneHours` | integer (1–168) | `24` | How long completed/cancelled items remain visible. |
| `memoryWarnPct` | integer (50–95) | `75` | Host memory usage percentage that starts the amber warning state. |
| `memoryDangerPct` | integer (60–99) | `88` | Host memory usage percentage that starts the red danger state. |
| `staleOutputSeconds` | integer (30–1800) | `180` | Seconds without new output before a live worker is flagged as stale. |
| `notifyOnWorkerFailure` | boolean | `false` | Opt-in desktop notification when a worker enters real failure (`failed`) or a permission block (`permissionBlocked`). |
| `notifyOnStaleWorker` | boolean | `false` | Opt-in desktop notification when a live PTY worker produces no output above the stale threshold for 2 consecutive polls. |

### Permissions & Privacy

Team Flow Cockpit uses the `trusted-worker` ("Full access") execution profile because its Node.js worker reads local Orca metadata (`~/.orca/bots/*/bot.json` and optional `avatar.png` read-only) and invokes the local Orca CLI (`orca ... --json`) via `execFile(..., { shell: false })`.

Exact capabilities declared in [`orca-plugin.json`](orca-plugin.json):

| Capability | Exact purpose |
| --- | --- |
| `workspace:read` | Read workspace/worktree list (`workspace.list`) and subscribe to workspace events to resolve hosts and open linked workspaces. |
| `agent:read` | Subscribe to `agent.status.changed` and aggregate read-only bot/worker status. |
| `terminal:read` | Read the latest output of a workspace terminal (`terminal.read`) only when the **Terminal** peek button on a PTY worker is clicked; structured sessions (`structworker_*`) never offer the button. |
| `notifications:show` | Show optional desktop notifications when a new item enters **Needs you**. |
| `settings:own` | Read plugin settings (`cliPath`, `language`, `localOverlayPath`, `targetEnvironment`, refresh interval) and update `targetEnvironment` only when you click to opt in to a paired server. |
| `workspace:write` | Used **only** on explicit user clicks to focus/navigate in Orca: `bot.open`, `workspace.open`, and `commands.run` (`worktree.history.back`) in `src/data/open-actions.ts`. Never modifies files, workspaces, or bots. |

Privacy guarantees:

- **Zero telemetry, zero analytics, zero tracking.**
- **Zero network requests in the HTML panel** (strict CSP `default-src 'none'; script-src 'self'; connect-src 'none'`).
- **Zero automatic writes to `~/.orca/bots/`** — bot creation always goes through user-copied `orca bot create --offer` commands.
- **Original MIT assets only** — plugin icon, geometric engine badges (`assets/agent-icons/*.png`), and geometric bot avatars (`assets/bot-mascots/*.svg`) are original MIT artwork with no third-party trademarks.

### Development & Validation

```sh
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin inspect . --json
```

- Deliveries go through a PR to `master`; the **Team Flow Cockpit CI** workflow runs `orca plugin validate/test/check` once per PR (no `push` trigger).
- Merge requires CI green on the same PR head SHA; with CI green the reviewer does not mechanically re-run the suite (only if CI is red, missing, or suspicious).
- Live validation is behavioral/visual only: minimal smoke + screenshots; the delivery validator never re-runs suites.

### Public Landing Page (Static Build)

The public showcase lives in [`site/`](site/index.html) with zero external dependencies (system fonts, semantic HTML, modern CSS, and vanilla JS). Build a self-contained bundle in `dist-site/` — it copies `site/*` plus every referenced public asset and rewrites `../assets/` to `./assets/`:

```sh
node scripts/build-showcase-site.mjs
```

- Custom output directory: `node scripts/build-showcase-site.mjs --out .tmp-dist-site`
- Subfolder deploy (for example `portfolio-sites/team-flow-cockpit/` on GitHub Pages): `node scripts/build-showcase-site.mjs --base-path /team-flow-cockpit/`
- The build validates every referenced asset, accepts `assets/demo-focus-mode.gif` as optional, and writes `.nojekyll` plus a local `.gitignore` inside the output folder so it stays out of git.
- Local preview: serve the repository root with any static file server and open `/site/`, or serve `dist-site/` directly.

### License

[MIT](./LICENSE) © 2026 athosroque

---

## Português (BR)

### Instalação

- **Diretório de Plugins do Orca:** [Open in Orca](https://orca.dev/plugins/athosroque.team-flow-cockpit?catalog=community)
- **CLI do Orca:**

```sh
orca plugin install athosroque.team-flow-cockpit
```

Após instalar, abra o ícone **Team Flow** (`activity`) na barra lateral do Orca.

### Novidades da 1.3.0+ (master)

- **Topbar limpa em uma linha:** uma barra compacta com gavetas recolhíveis **Filtros** e **Esteira**, enquanto o chip de sistema exibe RAM e CPU lado a lado com severidade âmbar/vermelha independente.
- **Vistas da esteira:** alterne entre **Lista**, **Kanban**, **Backlog** e **Finalizados**, acompanhe o feed de **Atividade** ao vivo e consulte o histórico de finalizados sob demanda (`24h / 7d / 30d / Todos`, `Concluídos / Cancelados`).
- **Drawer de item interativo:** **grafo DAG vertical** (SVG, compatível com CSP) com alternância `Grafo / Lista`, **Gantt multi-ondas** (`W1..Wn` com `ctx X%`), **Inspetor** sob demanda, **Auditoria Bento** aberta por padrão com leitores clicáveis, participantes/handoffs reais e resolução inteligente de PR (sem falso PR pendente).
- **Múltiplos handoffs:** conector roxo de chat-pai, acordeão de ondas persistido, ondas concluídas compactas, contagem real de delegações e vários handoffs por bot sem perder a hierarquia do card dono.
- **Checklist de Tarefas ao vivo:** grupos de tarefas multi-ator (`todowrite` / `update_steps`) mostrando dono, handoff, worker e validador no mesmo checklist.
- **Fidelidade de Tokens & Custo:** gráficos de contexto `Base + Δ` rodada a rodada, custo real do OpenCode com tarifa pública verificável (sem tarifas inventadas), tokens/estimativa do Antigravity com Home isolada e cobertura transparente.
- **Telemetria local real (OpenCode + Antigravity):** cards de bots e linhas de worker leem a telemetria real de cada rodada direto do transcript local (`transcript.jsonl`), com teto real do modelo, cores por porcentagem, cache miss e `/clear` zerando o card na hora.
- **Rodadas, tokens e tempo:** tempo por worker e por item, tokens de entrada/saída por bot, worker e item, além de workers delegados e handoffs no drawer do item.
- **Home fixo + dropdown por worker:** o card do Home fica fixo no topo e cada worker ou chat abre um dropdown integrado com métricas isoladas e contagem de rodadas.
- **Filtro `Por atividade` com ordem estável:** bots trabalhando ao mesmo tempo não trocam mais de posição a cada atualização.
- **Subcard Opção A + refresh sem piscar:** rodapé compacto em uma linha com `Worker #N`, cópia rápida do `ctx_...`, badge clicável do item e reconciliação do DOM que preserva balões, dropdowns, `<details>` abertos e o drawer durante atualizações ao vivo.
- **Card do agente v2 + botão Terminal:** modelo curto ao vivo e esforço no card, ferramenta do worker em linha própria e o Terminal oferecido somente para workers com PTY real.
- **Modo Foco Cirúrgico (Proposta A):** um switch discreto no cabeçalho dos bots destaca os bots rodando, colapsa bots ociosos com itens em uma única linha compacta e reúne os bots em repouso em uma gaveta clicável no rodapé com avatar stack. Gravado em [`assets/demo-focus-mode.gif`](assets/demo-focus-mode.gif).
- **Topo limpo sem o card gigante de Pendências:** o card gigante de pendências foi removido do topo do painel; o trabalho pendente continua visível nos cards dos bots, nas vistas da esteira e nos alertas.
- **CI como gate de PR:** o workflow `Team Flow Cockpit CI` roda `validate`, `test` e `check` do plugin em todo pull request.

### Novidades da 1.2.2

- **Filtros de Finalizados:** removido o botão `Todos` duplicado da barra de filtros; permanecem o filtro de período (`24h / 7d / 30d / Todos`) e o subfiltro de desfecho (`Concluídos / Cancelados`).

### Novidades da 1.2.1

- **Barra superior simplificada:** removidas a barra de busca e os filtros rápidos `PR / CI`; permanecem os filtros `Estado` e `Motor`, o botão `Silenciar 30m` e o banner de filtro por bot selecionado.
- **Ajustes em Finalizados:** o botão `Atualizar` agora gira apenas o glifo `↻`, e a lista/drawer de finalizados exibe todos os dados reais do item (descrição, critério de pronto, nota de fechamento, atribuído a, issue, workspace vinculado, dispatches/timeline, título da sessão e datas em BRT) sem sobrescrever a descrição real com a nota de fechamento.
- **Chip de sistema:** exibe RAM e CPU lado a lado com severidade âmbar/vermelha independente (CPU âmbar a partir de 70%, vermelha a partir de 88%) e a borda do botão reflete a maior severidade.

### Novidades da 1.2.0

- **Aba Finalizados sob demanda:** navegue pelos itens concluídos com janelas `24h / 7d / 30d / Todos` e subfiltro `Concluídos / Cancelados`, em cache de 5 minutos e reutilizando o drawer atual de item (sem botões extras).
- **Filtros rápidos PR / CI:** `CI falhando`, `Pronto p/ merge`, `CI rodando` e `Sem PR` com classificação estrita anti-falso-positivo, além do link seguro `Abrir Checks ↗` apenas para PRs válidos do GitHub.
- **Alertas Desktop opt-in:** `notifyOnWorkerFailure` e `notifyOnStaleWorker` (ambos desligados por padrão) com proteções anti-falso-positivo: baseline inicial, histerese de 2 polls consecutivos, proteção pós-suspensão/salto de relógio, retenção em degradação, cooldown de 15 min e botão discreto `Silenciar 30m`.

### Novidades da 1.1.1

- Remetentes `STRUCTWORKER_<UUID>` agora são humanizados, sem expor o handle técnico bruto.
- Retornos `worker_done` recebem o rótulo **Retorno** no bloco de pedido (localizado em pt-BR e inglês).

### Novidades da 1.1.0

- Live Terminal Peek por worker com ação de focar o terminal.
- Quick Search (`/` e `Ctrl+K` / `Cmd+K`) e filtro por repositório.
- Bridge Health Popover com reset de cache, além de exportação de diagnóstico JSON sanitizado (`files.saveAs`).
- Faixa de handoffs/delegações entre bots e thresholds configuráveis de RAM/staleness (settings e overlay local).

### Galeria de demonstração

> **Nota:** A capa, os screenshots e os clipes abaixo foram gerados com **dados 100% fictícios de demonstração** (*Team Lead*, *Frontend*, *QA*, *Docs* trabalhando em *Alpha App* e *Core API*).

![Team Flow Cockpit — capa com dados fictícios de demonstração](assets/cover.png)

**Screenshots (Dark & Light)**

| Tema escuro | Tema Light |
| --- | --- |
| ![Team Flow Cockpit no tema escuro (dados de demonstração)](assets/screenshot-dark.png) | ![Team Flow Cockpit no tema Light (dados de demonstração)](assets/screenshot-light.png) |

**Clipes de demonstração**

| Esteira & Kanban | Drawer DAG & Gantt |
| --- | --- |
| ![Demonstração da esteira: vistas Lista, Kanban, Backlog e Finalizados com feed de atividade](assets/demo-pipeline.gif) | ![Demonstração do drawer de item: grafo DAG vertical, Gantt multi-ondas, Inspetor e Auditoria Bento](assets/demo-drawer-dag-gantt.gif) |
| **Handoffs & Tarefas** | **Tokens & Custo** |
| ![Demonstração de handoffs: conector roxo de chat-pai, acordeão de ondas recolhível e checklist de tarefas ao vivo](assets/demo-handoffs-tasks.gif) | ![Demonstração de tokens e custo: gráficos Base + Δ rodada a rodada, custo OpenCode e tokens Antigravity](assets/demo-tokens-cost.gif) |

**Modo Foco Cirúrgico (Proposta A)**

![Demonstração do Modo Foco Cirúrgico: switch discreto no cabeçalho, linha compacta de ociosos com itens e gaveta clicável de repouso com avatar stack](assets/demo-focus-mode.gif)

> **Modo Foco:** o switch no cabeçalho destaca os bots rodando, colapsa bots ociosos com itens em uma linha compacta e reúne bots em repouso em uma gaveta clicável no rodapé com avatar stack.

A [landing page](https://athosroque.github.io/team-flow-cockpit/) adiciona abas interativas para os seis clipes, alternância Dark/Light, navegação por teclado (`ArrowLeft` / `ArrowRight`) e deep links como `#tab=pipeline`.

### Início Rápido (Quick Start)

1. **Plug & Play com seus bots atuais:** Abra o painel **Team Flow**. O plugin descobre automaticamente seus bots locais do Orca, itens abertos, workers ativos e chats vivos—sem configuração ou variáveis de ambiente obrigatórias.
2. **Comece com 1 bot padrão (`templates/bots/team-lead/`):** Quando há 0 bots no ambiente, o card de onboarding no estado vazio oferece cópia em 1 clique do comando para criar um **Team Lead** portátil, acompanhado de [`templates/bots/team-lead/SOUL.md`](templates/bots/team-lead/SOUL.md):

```sh
orca bot create --offer --name 'Team Lead' --purpose 'Coordinate tasks, keep items organized with clear done criteria, and propose specialist bots on demand via orca bot create --offer.'
```

### Cross-OS e Servidores Pareados

- **Compatível com Windows, macOS e Linux:**
  - Auto-detecta primeiro o CLI do próprio host Orca e faz fallback por plataforma: `orca.exe` no Windows (`win32`), `orca` / `orca-ide` em macOS e Linux.
  - Configuração opcional `cliPath` (padrão `"Auto-detect"`) para apontar um executável customizado.
  - Todos os subprocessos rodam via `execFile` com `shell: false` (nunca `shell: true`, nunca `orca` sem `.exe` via shell no Windows).
  - **Zero variáveis de ambiente obrigatórias.**
- **Servidores pareados estritamente opt-in:**
  - `targetEnvironment` tem padrão estritamente `"local"` (nenhuma chamada remota ou SSH até você ativar explicitamente nas Configurações ou no onboarding).
  - Nenhum host, IP ou caminho pessoal embutido no código.
- **Overlay local opcional (`localOverlayPath`):**
  - Desligado/vazio por padrão (não lê nenhum arquivo do disco quando vazio).
  - Quando preenchido (ex.: `~/.orca/team-flow-cockpit.local.json`), expande `~` de forma segura com `os.homedir()` + `path.join()` em Windows, macOS e Linux.

### Configurações

| Chave | Tipo | Padrão | Descrição |
| --- | --- | --- | --- |
| `memoryWarnPct` | integer (50–95) | `75` | Percentual de uso de memória do host que inicia o estado de alerta âmbar. |
| `memoryDangerPct` | integer (60–99) | `88` | Percentual de uso de memória do host que inicia o estado de perigo vermelho. |
| `staleOutputSeconds` | integer (30–1800) | `180` | Segundos sem nova saída antes de marcar um worker ativo como stale. |
| `notifyOnWorkerFailure` | boolean | `false` | Notificação desktop opt-in quando um worker entra em falha real (`failed`) ou bloqueio de permissão (`permissionBlocked`). |
| `notifyOnStaleWorker` | boolean | `false` | Notificação desktop opt-in quando um worker PTY ativo passa do limite de stale sem saída por 2 polls consecutivos. |

As demais configurações seguem a mesma tabela da seção [Settings](#settings), com os mesmos defaults.

### Permissões e Privacidade

O Team Flow Cockpit usa o perfil `trusted-worker` ("Acesso completo") porque o worker Node.js lê metadados locais do Orca (`~/.orca/bots/*/bot.json` e `avatar.png` opcional em modo somente leitura) e consulta o CLI local do Orca via `execFile(..., { shell: false })`.

Tabela exata de capabilities em [`orca-plugin.json`](orca-plugin.json):

| Capability | Uso exato |
| --- | --- |
| `workspace:read` | Ler lista de workspaces/worktrees (`workspace.list`) e escutar eventos de workspace para resolver hosts e abrir workspaces vinculados. |
| `agent:read` | Escutar `agent.status.changed` e agregar telemetria somente leitura de bots e workers. |
| `terminal:read` | Ler as últimas linhas do terminal do workspace (`terminal.read`) somente quando o botão **Terminal** de um worker PTY é clicado; sessões estruturadas (`structworker_*`) não oferecem o botão. |
| `notifications:show` | Mostrar notificação desktop opcional quando um item novo entra em **Needs you**. |
| `settings:own` | Ler configurações do plugin (`cliPath`, `language`, `localOverlayPath`, `targetEnvironment`, intervalo) e gravar `targetEnvironment` apenas quando você opta por ativar um servidor pareado. |
| `workspace:write` | Usada **somente** em cliques explícitos do usuário para navegar/focar no Orca: `bot.open`, `workspace.open` e `commands.run` (`worktree.history.back`) em `src/data/open-actions.ts`. Nunca altera arquivos, workspaces ou bots. |

Garantias de privacidade:

- **Zero telemetria, zero analytics, zero rastreamento.**
- **Zero rede no painel HTML** (CSP restritiva `default-src 'none'; script-src 'self'; connect-src 'none'`).
- **Zero escrita automática em `~/.orca/bots/`** — a criação de bots sempre acontece por comandos `orca bot create --offer` copiados e executados por você.
- **Apenas assets originais sob licença MIT** — ícone do plugin, badges geométricos de motor (`assets/agent-icons/*.png`) e avatares geométricos (`assets/bot-mascots/*.svg`) sem logotipos de terceiros.

### Desenvolvimento e Validação

- Entregas via PR para `master`; o workflow **Team Flow Cockpit CI** roda `orca plugin validate/test/check` uma vez por PR (sem gatilho `push`).
- Merge exige CI verde no mesmo head_sha do PR; com CI verde o revisor não repete mecanicamente a suíte (só se o CI estiver vermelho, ausente ou suspeito).
- Validação no ar é comportamental/visual: smoke mínimo + prints; o validador de entrega não reexecuta suítes.

### Landing Page Pública (Build Estático)

A vitrine pública fica em [`site/`](site/index.html) com zero dependências externas (fontes do sistema, HTML semântico, CSS moderno e JS leve). Gere um bundle autocontido em `dist-site/` — o script copia `site/*` + os assets públicos referenciados e reescreve `../assets/` para `./assets/`:

```sh
node scripts/build-showcase-site.mjs
```

- Diretório de saída customizado: `node scripts/build-showcase-site.mjs --out .tmp-dist-site`
- Deploy em subpasta (ex.: `portfolio-sites/team-flow-cockpit/` no GitHub Pages): `node scripts/build-showcase-site.mjs --base-path /team-flow-cockpit/`
- O build valida todos os assets referenciados, aceita `assets/demo-focus-mode.gif` como opcional e grava `.nojekyll` + um `.gitignore` local dentro da pasta de saída para não sujar o git.
- Prévia local: sirva a raiz do repositório com qualquer servidor estático e abra `/site/`, ou sirva `dist-site/` diretamente.

### Licença

[MIT](./LICENSE) © 2026 athosroque
