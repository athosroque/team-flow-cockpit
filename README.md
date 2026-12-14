# Team Flow Cockpit

Plugin Orca (`trusted-worker`, `manifestVersion: 2`, `pluginApi: 1`) que mostra, em tempo real e
somente leitura, o fluxo do time multi-bot: avatares reais, motor/modelo, workers por host,
próximos passos e as pendências que dependem do Athos (**Needs you**).

## O que tem

- **Painel HTML `mission-control` (Team Flow):** cockpit completo, em pt-BR, com as 4 zonas da
  especificação — KPIs clicáveis e filtros; faixa âmbar de pendências humanas (avatar, bot, título,
  pergunta/motivo, próximo passo); esteira `Autor + Worker → Auditor-3D → Repo-Xeon → Team lead-3D`
  com chips, `%` e próximo passo; grid de bots com workers filhos (ícone real do agente, mini-avatar
  do bot pai, host, workspace, modelo) e drawer de detalhes.
- **Painel components `flow-status` (Team Flow — Status):** resumo compacto nativo (KPIs, top
  `Needs you`, workers ativos). É o alvo de `orca plugin check` (o check não renderiza painéis HTML).
- **Item na barra de status `human-gates`:** `Pendências: N · Ativos: M`, com cor/tooltip; clicar
  atualiza o snapshot (comando `team-flow.refresh`).
- **Notificação desktop** quando um item novo entra em `Needs you` (configurável).

## Fontes de dados (tudo local, sem rede nos painéis)

1. **Disco:** `~/.orca/bots/<pasta>/bot.json` + `avatar.png`; o PNG 512×512 é reduzido para ≤64 px no
   worker (codec PNG próprio, `node:zlib`) e enviado como `data:` URL. Quando a pasta local não
   existe (bots do Xeon vistos do Windows), usa `assets/bot-avatars/<pasta>.png` (6 avatares 64×64
   empacotados) e, para os demais, o mapa de mascotes `assets/bot-mascots/*.svg`; por último,
   iniciais. Ícones de agente saem de `assets/agent-icons/*.png`.
2. **CLI JSON bridge** (`orca ... --json`, timeout 8 s, cache por TTL e coalescing):
   `bot list`, `bot item list --bot '<nome>'` (por bot), `bot chats --bot '<nome>'` (só para bots
   com sessão viva, TTL curto de 5 s e teto por ciclo), `orchestration worker-list`,
   `orchestration run-list`, `worktree ps --since 7d` e `orchestration worker-show --dispatch <id>
   --full` só para dispatches ativos (até 6). O `worktree ps` é a fonte rica de agentes/workspaces
   (inclusive `status: working` e `agents[].state: working`) e substitui
   `agents.list`/`agent.listSessions` do Host API (que não são chamados).
3. **Eventos do host:** `agent.status.changed` e `workspace.*` (debounce 350 ms, no máximo 1 refresh
   a cada ~8 s).

O primeiro snapshot só é montado no primeiro uso (request de painel, evento, comando ou timer de
segurança). A ativação do worker não chama o CLI, o que mantém `orca plugin check` rápido.

## Como abrir

Com o plugin carregado/aprovado no Orca, abra o ícone **Team Flow** (activity) na barra lateral.

```sh
orca plugin validate /home/athos/src/team-flow-cockpit --json
orca plugin test     /home/athos/src/team-flow-cockpit --json
orca plugin check    /home/athos/src/team-flow-cockpit --json
orca plugin inspect  /home/athos/src/team-flow-cockpit --json
```

## Derivação de status / estágio / progresso

- `needs-you` → `needs-you` + estágio `human-gate`; `waiting` → `waiting`; `done`/`cancelled` são
  filtrados por `showDoneHours`; `in-progress` com worker ativo → `in-progress`; sem worker ativo,
  último dispatch concluído e dono Antigravity → `reviewing`; último dispatch falho → `blocked`.
- Estágio por assignee/links/título: Auditor-3D → `auditor`; Repo-Xeon → `repo-xeon`; Team lead-3D →
  `release` (com PR e título de release/deploy) ou `spec`; PR linkado → `auditor`; default `autor`.
- Progresso: base por estágio (spec 10, autor 35, review-local 50, auditor 65, repo-xeon 80, release
  92, human-gate 60), com `done` → 100, `blocked` ≤ 55, `reviewing` ≥ 70, `in-progress` +5.
- Ordenação: `needs-you`, bloqueado, em execução, revisando, aguardando, planejado, concluído.

## Sessões vivas e navegação (Fase 2)

- Um bot com `worktree.status === 'working'` (ou `agents[].state === 'working'`) e **sem** dispatch
  ativo nem Item `in-progress`/`reviewing` ganha uma **sessão viva** no card, com título vindo de
  `bot chats`, motor (`antigravity`/`opencode`) e host (`Xeon`/`Notebook`). A sessão entra em
  "Em execução" nos KPIs, na esteira e nos dois painéis, sem duplicar workers já vinculados.
- Prioridade de `liveState`: `needs-you` > `working` > `reviewing` > `waiting` > `idle`. Uma sessão
  ativa continua visível no card mesmo quando o bot tem um `Needs you` em outro Item.
- **Bots do time:** clicar na linha filtra; o botão **Abrir Home / Chat** abre o bot/chat. Itens em
  execução/aguardando e workers ativos têm **Ir para Workspace**.
- `action:open-bot` tenta o workspace local (`workspace.open`), depois `bot.open` (feature detection
  via `orca.host.has`) e, sem isso, devolve `paired_bot_not_openable_yet` + comando
  `orca bot chats open '<chat>' --bot '<bot>'` para copiar.
- `action:open-workspace` casa o workspace em `workspace.list` (id, identity ou branch) e chama
  `workspace.open`; sem par local devolve `paired_workspace_not_openable_yet` + comando
  `orca worktree activate --worktree '<selector>'`.

## Limitações (Fase 2)

- O modelo do worker é o default do agente; o `dispatch` não informa o variant (`low`/`high`/`max`).
- O painel HTML não é renderizado por `orca plugin check`; ele é validado por `orca plugin validate`
  e pelos testes do agregador. O check cobre o painel components via `src/panel.check.ts`.
- Tudo local: nada de rede nos painéis; imagens via `data:` ou assets empacotados.

## Instalação

Instalar/aprovar é decisão do Athos: o plugin pede `trusted-worker` e as capabilities
`workspace:read`, `agent:read`, `notifications:show`, `storage:own`, `settings:own` e
`workspace:write` (para abrir workspaces pela Host API).
Nada é aprovado, habilitado nem publicado pelo autor deste plugin.

## Instalar no Windows (Orca Desktop)

O daemon headless do Xeon não expõe o serviço de plugins, então a instalação é feita no Orca
Desktop do notebook Windows, a partir da cópia local da pasta.

No Xeon, copie a pasta para o notebook (PowerShell no Windows):

```powershell
scp -r athos@100.94.115.27:/home/athos/src/team-flow-cockpit C:\Users\athos\src\team-flow-cockpit
orca plugin install C:\Users\athos\src\team-flow-cockpit
```

Instalar/aprovar continua sendo decisão do Athos; nada é aprovado, habilitado ou publicado pelo
plugin. No Windows, o padrão já consulta o ambiente pareado `homelab-backend-tailscale`
(id `a9c473a4-a25a-4311-9959-4e0e15b8795b`) via Tailscale e inclui também os bots locais do
notebook.

### Configurações de ambiente

- **`targetEnvironment`** (string, padrão `homelab-backend-tailscale`): id ou nome do ambiente
  pareado. Quando definido e diferente de `local`, os comandos do CLI recebem
  `--environment <valor>` na posição do subcomando (`bot list`, `bot item list`,
  `orchestration worker-list`, `orchestration run-list`, `orchestration worker-show`,
  `worktree ps`). Com `local` ou vazio, nenhum `--environment` é passado.
- **`includeLocalBots`** (boolean, padrão `true`): além do ambiente pareado, roda também as
  chamadas locais (sem `--environment`) e faz merge/dedupe por id do bot (fallback nome/pasta),
  incluindo bots como o "Currículo" sem duplicar. Com `false`, só o ambiente pareado.

As chamadas usam `execFile` com array de argumentos (sem concatenar strings), `windowsHide: true`
e `shell: false`; o executável é `orca.cmd` (ou `orca.exe`, se existir no PATH) no Windows e
`orca` no Linux/macOS. Falha ou JSON inválido viram dado degradado no painel, sem derrubar o
render.
