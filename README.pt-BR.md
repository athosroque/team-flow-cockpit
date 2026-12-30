# Team Flow Cockpit

[Vitrine Interativa ↗](https://athosroque.github.io/team-flow-cockpit/) · [Instalar no Orca](https://orca.dev/plugins/athosroque.team-flow-cockpit?catalog=community) · [English](README.md)

![Demonstração do Team Flow Cockpit — dados fictícios de demonstração](assets/demo-showcase.gif)

> **Assista às seis demos em vídeo 30 fps Full HD+ (1920×1200)** — Orquestrar frota, Esteira & Kanban, Drawer DAG & Gantt, Handoffs & Tarefas, Tokens & Custo e Modo Foco Cirúrgico — na [Vitrine Interativa](https://athosroque.github.io/team-flow-cockpit/).

## Instalação

- **Diretório de Plugins do Orca:** [Open in Orca](https://orca.dev/plugins/athosroque.team-flow-cockpit?catalog=community)
- **CLI do Orca:**

```sh
orca plugin install athosroque.team-flow-cockpit
```

Após instalar, abra o ícone **Team Flow** (`activity`) na barra lateral do Orca.

## Destaques

- **Topbar limpa em uma linha:** gavetas recolhíveis de Filtros e Pipeline, além de chips de RAM e CPU com severidade independente.
- **Esteira, Kanban & Atividade:** vistas Lista, Kanban, Backlog e Finalizados com feed de Atividade ao vivo e histórico sob demanda.
- **DAG, Gantt & Drawer:** grafo DAG vertical interativo, Gantt multi-ondas, Inspetor sob demanda, Auditoria Bento e resolução inteligente de PR.
- **Handoffs & Tarefas ao vivo:** conector roxo de chat-pai, acordeão de ondas persistido e checklists multi-ator via `todowrite` / `update_steps`.
- **Tokens & Custo (real vs. estimado):** gráficos de contexto `Base + Δ` rodada a rodada, custo real do OpenCode e tokens do Antigravity com estimativa transparente.
- **Modo Foco Cirúrgico:** switch discreto no cabeçalho que destaca bots rodando, colapsa bots ociosos com itens em uma linha compacta e reúne bots em repouso em uma gaveta clicável no rodapé.

## Contribuindo

Quer contribuir ou rodar localmente? Veja o guia [CONTRIBUTING.md](.github/CONTRIBUTING.md) e o [CODEBASE_MAP.md](docs/CODEBASE_MAP.md) para um mapa do código.

<a href="https://github.com/athosroque/team-flow-cockpit/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=athosroque/team-flow-cockpit&max=500&columns=30" alt="Contribuidores do Team Flow Cockpit" />
</a>

## Início Rápido

1. **Plug & play:** abra o painel **Team Flow**. Bots locais, itens abertos, workers ativos e chats são descobertos automaticamente — sem configuração e sem variáveis de ambiente obrigatórias.
2. **Bot inicial opcional:** crie um **Team Lead** portátil a partir de [`templates/bots/team-lead/SOUL.md`](templates/bots/team-lead/SOUL.md):

```sh
orca bot create --offer --name 'Team Lead' --purpose 'Coordinate tasks, keep items organized with clear done criteria, and propose specialist bots on demand via orca bot create --offer.'
```

## Configurações

| Chave | Tipo | Padrão | Descrição |
| --- | --- | --- | --- |
| `cliPath` | string | `""` (`Auto-detect`) | Caminho opcional do binário do Orca CLI (`orca.exe` no Windows, `orca` / `orca-ide` no POSIX). |
| `language` | enum (`auto`, `en`, `pt-BR`) | `"auto"` | Idioma do painel (`Seguir o Orca`, `English`, `Português (BR)`). |
| `localOverlayPath` | string | `""` | Caminho opcional de JSON local de customização. Desligado quando vazio; expande `~` em qualquer SO. |
| `targetEnvironment` | string | `"local"` | Estritamente `"local"` por padrão. Ative um servidor pareado para optar por bots remotos. |
| `includeLocalBots` | boolean | `true` | Inclui bots locais junto de um servidor pareado opt-in, com deduplicação. |
| `remoteLabel` | string | `""` | Rótulo amigável opcional para o ambiente pareado opt-in. |
| `ownerName` | string | `""` | Nome opcional do operador exibido em itens de decisão humana. |
| `refreshIntervalSeconds` | integer (5–120) | `15` | Intervalo de atualização de segurança em segundo plano. |
| `notifyOnNeedsYou` | boolean | `true` | Notificação desktop quando um item novo entra em `Needs you`. |
| `showDoneHours` | integer (1–168) | `24` | Por quanto tempo itens concluídos/cancelados ficam visíveis. |
| `memoryWarnPct` | integer (50–95) | `75` | Percentual de memória do host que inicia o alerta âmbar. |
| `memoryDangerPct` | integer (60–99) | `88` | Percentual de memória do host que inicia o alerta vermelho. |
| `staleOutputSeconds` | integer (30–1800) | `180` | Segundos sem saída antes de sinalizar um worker ativo como stale. |
| `notifyOnWorkerFailure` | boolean | `false` | Notificação desktop opt-in para falha real (`failed`) ou bloqueio de permissão (`permissionBlocked`). |
| `notifyOnStaleWorker` | boolean | `false` | Notificação desktop opt-in quando um worker PTY ativo fica acima do limite de stale por 2 polls consecutivos. |

## Cross-OS e Servidores Pareados

- **Windows, macOS e Linux:** o CLI do Orca é detectado automaticamente (`orca.exe` no Windows; `orca` / `orca-ide` em macOS e Linux). Use `cliPath` para fixar um binário customizado.
- **Subprocessos seguros:** todo processo roda via `execFile` com `shell: false`; zero variáveis de ambiente obrigatórias.
- **Servidores pareados estritamente opt-in:** `targetEnvironment` começa em `"local"` (sem chamadas remotas ou SSH) e nenhum host, IP ou caminho pessoal fica embutido no código.
- **Overlay local opcional:** `localOverlayPath` fica desligado quando vazio e expande `~` com `os.homedir()` + `path.join()` em Windows, macOS e Linux.

## Permissões e Privacidade

O Team Flow Cockpit usa o perfil `trusted-worker` porque o worker Node.js lê metadados locais do Orca (`~/.orca/bots/*/bot.json` e `avatar.png` opcional, somente leitura) e chama o CLI local do Orca via `execFile(..., { shell: false })`.

| Capability | Uso exato |
| --- | --- |
| `workspace:read` | Ler workspaces e eventos de workspace para resolver hosts e workspaces vinculados. |
| `agent:read` | Escutar `agent.status.changed` e agregar status somente leitura de bots e workers. |
| `terminal:read` | Ler a saída do terminal apenas quando o botão Terminal de um worker PTY real é clicado. |
| `notifications:show` | Mostrar notificação desktop opcional quando um item entra em Needs you. |
| `settings:own` | Ler configurações do plugin e gravar `targetEnvironment` somente em opt-in explícito. |
| `workspace:write` | Usada apenas em cliques explícitos para focar/navegar no Orca (`bot.open`, `workspace.open`, `worktree.history.back`); nunca altera arquivos, bots ou workspaces. |

Garantias de privacidade:

- Zero telemetria, zero analytics e zero chamadas de rede em segundo plano.
- CSP restritiva no painel: `default-src 'none'; script-src 'self'; connect-src 'none'`.
- Apenas assets originais sob licença MIT — sem marcas de terceiros.
- Capa, posters e screenshots usam somente dados fictícios: [Cover](assets/cover.png) · [Dark](assets/screenshot-dark.png) · [Light](assets/screenshot-light.png).

## Desenvolvimento e Validação

```sh
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
node scripts/ui-audit.mjs
node scripts/build-showcase-site.mjs --base-path /team-flow-cockpit/
```

Entregas passam por PR para `master`; o workflow **Team Flow Cockpit CI** roda `validate`, `test` e `check` e precisa ficar verde no mesmo head SHA. Leia o [CONTRIBUTING.md](.github/CONTRIBUTING.md) antes de abrir um PR.

## Changelog

Todo o histórico de versões (`v1.1.0` até `v1.3.0+`) foi movido para [docs/CHANGELOG.md](docs/CHANGELOG.md).

## Licença

[MIT](./LICENSE) © 2026 athosroque
