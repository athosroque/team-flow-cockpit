# Team Flow Cockpit

[English](#english) · [Português (BR)](#português-br) · [Orca Plugin Directory](https://orca.dev/plugins/athosroque.team-flow-cockpit?catalog=community) · [GitHub](https://github.com/athosroque/team-flow-cockpit)

Orca plugin that shows, in real time and read-only, the state of a multi-bot workflow: bots, live workers, items waiting for a human decision, and per-host execution.

---

## English

### Overview

Team Flow Cockpit is an Orca plugin (`manifestVersion: 2`, `pluginApi: 1`, `execution: "trusted-worker"`) that renders a read-only cockpit for a multi-bot Orca workspace:

- HTML panel **Team Flow** (`mission-control`): KPIs and filters, human-gate cards, a generic pipeline (`Autor + Worker` → `Revisão` → `Integração` → `Liderança`), bot cards with live workers/sessions, and an item drawer with timeline, PR, workspace and origin details.
- Status bar item **Flow**: pending human items and active workers; clicking it refreshes the snapshot.
- Optional desktop notification when a new item enters **Needs you**.

The plugin is completely generic by default: no bot names, IDs, personal paths, hosts or projects are embedded. Everything is discovered at runtime from Orca's CLI and `~/.orca/bots`. An optional local overlay can customize roles, colors, stage mappings, labels, avatars and the human operator name without modifying the repository.

### Install

From the Orca Plugin Directory:

<https://orca.dev/plugins/athosroque.team-flow-cockpit?catalog=community>

Or via the Orca CLI:

```sh
orca plugin install athosroque/team-flow-cockpit
```

After installing, open the **Team Flow** (activity) icon in Orca's sidebar. Review and approve the plugin at your discretion.

### Architecture

```text
src/worker.ts                 trusted-worker entrypoint (aggregation, cache, status bar)
src/panel.html / panel-frame.ts / panel.css  browser-only HTML panel UI (pt-BR)
src/data/bot-fs-reader.ts     reads ~/.orca/bots/*/bot.json + avatar.png
src/data/remote-bot-avatars.ts optional SSH reader for a paired environment
src/data/bot-registry.ts      deterministic mascot/accent selection (hash)
src/data/local-overlay.ts     optional local JSON overlay loader
src/data/orca-cli-bridge.ts   cached/coalesced `orca ... --json` bridge
src/data/graph-builder.ts     pure reconciliation: bots + items + workers -> snapshot
src/data/view-helpers.ts      pure browser-safe formatting helpers
src/data/opencode-config.ts   reads global OpenCode model (~/.config/opencode)
```

### Data sources (local-first)

1. **Local disk:** `~/.orca/bots/<folder>/bot.json` and optional `avatar.png`. The PNG is downscaled to ≤64 px in the worker using a small built-in PNG codec (`node:zlib`) and sent as a `data:` URL.
2. **Orca CLI JSON bridge:** `orca bot list --json`, `orca bot item list --bot '<name>' --json`, `orca bot chats --bot '<name>' --json` (only for bots with live sessions), `orca orchestration worker-list --json`, `orca orchestration run-list --json`, `orca worktree ps --since 7d --json`, and `orca orchestration worker-show --dispatch <id> --full --json` (only for active dispatches, capped). Calls use `execFile` with argument arrays, `shell: false`, timeouts, TTL caches and coalescing.
3. **Host events:** `agent.status.changed` and `workspace.*` with debounce/coalescing.

No network requests are made by the panel. The panel HTML uses a strict Content Security Policy with `connect-src 'none'` (see `src/panel.html` / Orca HTML panel sandbox). The first snapshot is only built on first use (panel request, event, command, or safety timer), so activating the worker does not spawn the CLI.

### Privacy

- **Zero network in the panels:** no `fetch`, `XMLHttpRequest`, WebSocket or remote images; images come from `data:` URLs or bundled assets.
- **Local-first:** bot files, items and workers are read from the local Orca runtime via CLI/disk.
- **SSH strictly opt-in:** remote reads only happen when the user explicitly sets `targetEnvironment` (in settings, or in the local overlay when the setting is empty) to a paired environment (any value other than empty or `local`). By default the plugin runs in local-only mode and spawns no SSH.
- **Optional local overlay:** personal customization lives outside the repo in `~/.orca/team-flow-cockpit.local.json` (or the path set in `localConfigPath`) and is never sent anywhere.
- **No telemetry.**

### Why `trusted-worker` and five capabilities

`execution: "trusted-worker"` is required because the worker is a Node.js host process that:

- reads local files with `node:fs` (`~/.orca/bots`, `~/.config/opencode/opencode.jsonc`, optional local overlay/avatar files);
- spawns the Orca CLI with `node:child_process.execFile` to query bots, items, workers and worktrees, and optionally spawns `ssh` only when `targetEnvironment` is configured.

Capabilities requested in `orca-plugin.json`:

| Capability | Why it is needed |
| --- | --- |
| `workspace:read` | Read workspace/worktree context (`worktree ps`, workspace list) to resolve hosts and open workspaces. |
| `agent:read` | Read bot/agent metadata, chats, workers and items to build the read-only snapshot. |
| `notifications:show` | Show an optional desktop notification when a new item enters `Needs you`. |
| `settings:own` | Read the plugin's own settings (refresh interval, show-done window, target environment, labels, overlay path). |
| `workspace:write` | Only for explicit user actions: open a bot/chat (`bot.open`) or a linked workspace (`workspace.open`) from the drawer/cards. |

The plugin does not modify bots, items, tasks or workspaces automatically. `storage:own` is not requested because the worker does not persist remote plugin storage (panel UI preferences use `localStorage` only).

### Settings

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `refreshIntervalSeconds` | integer (5–120) | `15` | Safety refresh timer after first panel use. |
| `notifyOnNeedsYou` | boolean | `true` | Desktop notification for new human-gate items. |
| `showDoneHours` | integer (1–168) | `24` | How long completed/cancelled items stay visible. |
| `targetEnvironment` | string | `""` | Paired Orca environment id/name for `--environment` CLI calls. Empty or `local` = local-only (no remote CLI, no SSH); when empty, the local overlay `targetEnvironment` is used if present. |
| `includeLocalBots` | boolean | `true` | When a remote environment is configured, also include local bots, deduplicated. |
| `remoteLabel` | string | `""` | Friendly display name for the configured remote environment (e.g. `Workstation`). |
| `ownerName` | string | `""` | Human operator name shown in human-gate/pedido labels instead of `você`. |
| `localConfigPath` | string | `""` | Optional path to a local overlay JSON. Empty = `~/.orca/team-flow-cockpit.local.json` when present. |

### Local customization overlay (optional)

Create `~/.orca/team-flow-cockpit.local.json` (or set `localConfigPath`) to customize the plugin locally without changing tracked files:

```json
{
  "ownerName": "Operator",
  "remoteLabel": "Workstation",
  "targetEnvironment": "my-remote-host",
  "botRoles": {
    "bot-folder": "Coordenação · Spec · Release"
  },
  "botAccents": {
    "bot-folder": "#0f766e"
  },
  "botStages": {
    "Reviewer Bot": "auditor"
  },
  "stageLabels": {
    "integration": "3·Integração"
  },
  "botAvatars": {
    "bot-folder": "/absolute/path/to/avatar.png"
  }
}
```

- `targetEnvironment` in the overlay is only used when the `targetEnvironment` setting is empty; an explicit setting (including `local`) always wins. Use a generic placeholder such as `my-remote-host` in examples and tests.
- Keys in `botRoles`, `botAccents` and `botAvatars` may be the bot folder, ID or display name (case-insensitive).
- `botStages` maps a bot folder/ID/name to a stage key: `spec`, `autor`, `review-local`, `auditor`, `integration`, `release`, `human-gate`.
- `botAvatars` paths are resolved relative to the overlay file and downscaled via the PNG codec to `data:` URLs; invalid/missing files are silently ignored.
- Missing file, invalid JSON or invalid fields are ignored; the plugin never crashes because of the overlay.

By default, stage derivation uses generic heuristics (PR link, title/done-means keywords such as review/merge/release) and deterministic mascot/accent selection by hash of bot id/name.

### Stage derivation & progress

- `needs-you` → `human-gate`; `waiting` → `waiting`; `done`/`cancelled` filtered by `showDoneHours`; active dispatch → `in-progress`; successful dispatch by an `antigravity` owner → `reviewing`; failed last dispatch → `blocked`.
- Generic stages: `spec` / `autor` / `review-local` (Autor + Worker), `auditor` (Revisão), `integration` (Integração), `release` (Liderança), `human-gate` (Decisão humana). Overlay `botStages` overrides heuristics.
- Progress base per stage: spec 10, autor 35, review-local 50, auditor 65, integration 80, release 92, human-gate 60; done → 100; blocked ≤ 55; reviewing ≥ 70; in-progress +5.
- Host classification is structural (`Local` vs `SSH` by `hostId` / remote POSIX path on Windows), without hardcoded host names.

### Assets & credits

- `assets/icon.png` — original 256×256 plugin icon (dark background, connected nodes/flow geometry), generated for this project.
- `assets/bot-mascots/*.svg` — generic mascot set bundled for deterministic bot avatars.
- `assets/agent-icons/*.png` — agent engine brand icons (OpenCode, Antigravity, Gemini, Claude/OpenClaude, Copilot, Cursor) used to identify engines in the UI; trademarks belong to their respective owners.
- No personal avatars or project-specific images are bundled.

### Development & validation

```sh
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin inspect . --json
```

### License

[MIT](./LICENSE) © 2026 athosroque

---

## Português (BR)

### Visão geral

Team Flow Cockpit é um plugin do Orca (`manifestVersion: 2`, `pluginApi: 1`, `execution: "trusted-worker"`) que mostra, em tempo real e somente leitura, o fluxo de um time multi-bot no Orca:

- Painel HTML **Team Flow** (`mission-control`): KPIs e filtros, faixa de pendências humanas, esteira genérica (`Autor + Worker` → `Revisão` → `Integração` → `Liderança`), cards de bots com workers/sessões vivas e drawer do item com timeline, PR, workspace e origem.
- Item na barra de status **Flow**: pendências humanas e workers ativos; clicar atualiza o snapshot.
- Notificação desktop opcional quando um item novo entra em **Needs you**.

O plugin é 100% genérico por padrão: nenhum nome de bot, ID, caminho pessoal, host ou projeto privado embutido. Tudo é descoberto em tempo de execução pelo CLI do Orca e por `~/.orca/bots`. Um overlay local opcional permite customizar papéis, cores, estágios, rótulos, avatares e o nome do operador humano sem alterar o repositório.

### Instalação

Pelo diretório de plugins do Orca:

<https://orca.dev/plugins/athosroque.team-flow-cockpit?catalog=community>

Ou pelo CLI do Orca:

```sh
orca plugin install athosroque/team-flow-cockpit
```

Depois de instalar, abra o ícone **Team Flow** (activity) na barra lateral do Orca. A revisão e aprovação do plugin ficam a seu critério.

### Arquitetura

```text
src/worker.ts                 entrada trusted-worker (agregação, cache, barra de status)
src/panel.html / panel-frame.ts / panel.css  UI do painel HTML (browser-only, pt-BR)
src/data/bot-fs-reader.ts     lê ~/.orca/bots/*/bot.json + avatar.png
src/data/remote-bot-avatars.ts leitor SSH opcional de ambiente pareado
src/data/bot-registry.ts      seleção determinística de mascote/acento (hash)
src/data/local-overlay.ts     carregador opcional do overlay JSON local
src/data/orca-cli-bridge.ts   ponte `orca ... --json` com cache/coalescing
src/data/graph-builder.ts     reconciliação pura: bots + itens + workers -> snapshot
src/data/view-helpers.ts      helpers puros browser-safe de formatação
src/data/opencode-config.ts   lê modelo global do OpenCode (~/.config/opencode)
```

### Fontes de dados (local-first)

1. **Disco local:** `~/.orca/bots/<pasta>/bot.json` e `avatar.png` opcional. O PNG é reduzido para ≤64 px no worker com codec PNG próprio (`node:zlib`) e enviado como `data:` URL.
2. **CLI JSON bridge:** `orca bot list --json`, `orca bot item list --bot '<nome>' --json`, `orca bot chats --bot '<nome>' --json` (só para bots com sessão viva), `orca orchestration worker-list --json`, `orca orchestration run-list --json`, `orca worktree ps --since 7d --json` e `orca orchestration worker-show --dispatch <id> --full --json` (só para dispatches ativos, com teto). Chamadas via `execFile` com array de argumentos, `shell: false`, timeouts, cache por TTL e coalescing.
3. **Eventos do host:** `agent.status.changed` e `workspace.*` com debounce/coalescing.

Nenhuma requisição de rede é feita pelo painel. O HTML do painel usa política de conteúdo restritiva com `connect-src 'none'`. O primeiro snapshot só é montado no primeiro uso (request de painel, evento, comando ou timer de segurança), então a ativação do worker não chama o CLI.

### Privacidade

- **Zero rede nos painéis:** sem `fetch`, `XMLHttpRequest`, WebSocket ou imagens remotas; imagens via `data:` URL ou assets empacotados.
- **Local-first:** arquivos de bots, itens e workers vêm do runtime local do Orca via CLI/disco.
- **SSH estritamente opt-in:** leituras remotas só ocorrem quando o usuário define `targetEnvironment` (nas configurações ou no overlay local quando a configuração está vazia) para um ambiente pareado (qualquer valor diferente de vazio ou `local`). No padrão o plugin roda somente local e não executa SSH.
- **Overlay local opcional:** customizações pessoais ficam fora do repositório em `~/.orca/team-flow-cockpit.local.json` (ou no caminho definido em `localConfigPath`) e nunca são enviadas a lugar nenhum.
- **Sem telemetria.**

### Por que `trusted-worker` e as cinco capabilities

`execution: "trusted-worker"` é necessário porque o worker é um processo Node.js no host que:

- lê arquivos locais com `node:fs` (`~/.orca/bots`, `~/.config/opencode/opencode.jsonc`, arquivos opcionais de overlay/avatar);
- executa o CLI do Orca com `node:child_process.execFile` para consultar bots, itens, workers e worktrees, e opcionalmente executa `ssh` somente quando `targetEnvironment` está configurado.

Capabilities declaradas em `orca-plugin.json`:

| Capability | Para que é usada |
| --- | --- |
| `workspace:read` | Ler contexto de workspaces/worktrees (`worktree ps`, lista de workspaces) para resolver hosts e abrir workspaces. |
| `agent:read` | Ler metadados de bots/agentes, chats, workers e itens para montar o snapshot read-only. |
| `notifications:show` | Exibir notificação desktop opcional quando um item novo entra em `Needs you`. |
| `settings:own` | Ler as configurações do próprio plugin (intervalo, janela de concluídos, ambiente remoto, rótulos, caminho do overlay). |
| `workspace:write` | Apenas em ações explícitas do usuário: abrir bot/chat (`bot.open`) ou workspace vinculado (`workspace.open`) pelo drawer/cards. |

O plugin não modifica bots, itens, tarefas ou workspaces automaticamente. `storage:own` não é solicitada porque o worker não persiste storage remoto do plugin (preferências da UI usam apenas `localStorage`).

### Configurações

| Chave | Tipo | Padrão | Descrição |
| --- | --- | --- | --- |
| `refreshIntervalSeconds` | inteiro (5–120) | `15` | Timer de segurança de refresh após o primeiro uso do painel. |
| `notifyOnNeedsYou` | booleano | `true` | Notificação desktop para novos itens em human-gate. |
| `showDoneHours` | inteiro (1–168) | `24` | Por quanto tempo itens concluídos/cancelados ficam visíveis. |
| `targetEnvironment` | string | `""` | Id/nome do ambiente pareado para `--environment` no CLI. Vazio ou `local` = somente local (sem CLI remoto e sem SSH); quando vazio, usa o `targetEnvironment` do overlay local se existir. |
| `includeLocalBots` | booleano | `true` | Com ambiente remoto configurado, inclui também bots locais, sem duplicar. |
| `remoteLabel` | string | `""` | Nome amigável do ambiente remoto configurado (ex.: `Estação de trabalho`). |
| `ownerName` | string | `""` | Nome do operador humano exibido em pendências/pedidos no lugar de `você`. |
| `localConfigPath` | string | `""` | Caminho opcional de um JSON de overlay local. Vazio = `~/.orca/team-flow-cockpit.local.json` quando existir. |

### Overlay local de customização (opcional)

Crie `~/.orca/team-flow-cockpit.local.json` (ou defina `localConfigPath`) para customizar o plugin localmente sem alterar arquivos versionados:

```json
{
  "ownerName": "Operador",
  "remoteLabel": "Estação de trabalho",
  "targetEnvironment": "my-remote-host",
  "botRoles": {
    "pasta-do-bot": "Coordenação · Spec · Release"
  },
  "botAccents": {
    "pasta-do-bot": "#0f766e"
  },
  "botStages": {
    "Bot Revisor": "auditor"
  },
  "stageLabels": {
    "integration": "3·Integração"
  },
  "botAvatars": {
    "pasta-do-bot": "/caminho/absoluto/avatar.png"
  }
}
```

- O `targetEnvironment` do overlay só é usado quando a configuração `targetEnvironment` está vazia; um valor explícito nas configurações (inclusive `local`) sempre vence. Use apenas placeholders genéricos como `my-remote-host` em exemplos e testes.
- As chaves de `botRoles`, `botAccents` e `botAvatars` podem ser pasta, ID ou nome do bot (case-insensitive).
- `botStages` associa pasta/ID/nome de bot a uma chave de estágio: `spec`, `autor`, `review-local`, `auditor`, `integration`, `release`, `human-gate`.
- Caminhos em `botAvatars` são resolvidos relativos ao arquivo de overlay e reduzidos via codec PNG para `data:` URL; arquivos inválidos/ausentes são ignorados silenciosamente.
- Arquivo ausente, JSON inválido ou campos inválidos são ignorados; o plugin nunca quebra por causa do overlay.

No padrão, a derivação de estágio usa heurísticas genéricas (link de PR, palavras-chave de título/critério como revisão/merge/release) e mascote/acento determinísticos por hash do id/nome do bot.

### Derivação de estágio e progresso

- `needs-you` → `human-gate`; `waiting` → `waiting`; `done`/`cancelled` filtrados por `showDoneHours`; dispatch ativo → `in-progress`; dispatch concluído com dono `antigravity` → `reviewing`; último dispatch falho → `blocked`.
- Estágios genéricos: `spec` / `autor` / `review-local` (Autor + Worker), `auditor` (Revisão), `integration` (Integração), `release` (Liderança), `human-gate` (Decisão humana). O `botStages` do overlay sobrescreve heurísticas.
- Progresso base por estágio: spec 10, autor 35, review-local 50, auditor 65, integration 80, release 92, human-gate 60; done → 100; blocked ≤ 55; reviewing ≥ 70; in-progress +5.
- Classificação de host é estrutural (`Local` vs `SSH` por `hostId`/caminho POSIX remoto no Windows), sem nomes fixos de host.

### Assets e créditos

- `assets/icon.png` — ícone original 256×256 do plugin (fundo escuro com geometria de nós/fluxo conectado), gerado para este projeto.
- `assets/bot-mascots/*.svg` — conjunto genérico de mascotes empacotado para avatares determinísticos.
- `assets/agent-icons/*.png` — ícones de marca dos motores de agente (OpenCode, Antigravity, Gemini, Claude/OpenClaude, Copilot, Cursor) para identificar o motor na UI; marcas pertencem aos respectivos donos.
- Nenhum avatar pessoal ou imagem de projeto privado está empacotado.

### Desenvolvimento e validação

```sh
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin inspect . --json
```

### Licença

[MIT](./LICENSE) © 2026 athosroque
