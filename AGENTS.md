# AGENTS.md — Team Flow Cockpit

Guia enxuto para workers neste repositório público (plugin Orca `team-flow-cockpit`). Leia também `docs/CODEBASE_MAP.md` antes de varrer arquivos.

## 1. Teste focado vs. gate final

- Durante a iteração, rode apenas o arquivo relevante:
  ```powershell
  npm run test:file -- src/data/i18n.test.ts
  ```
  `scripts/test-file.mjs` descobre o `orca-test-register.mjs` do Orca (ou use `ORCA_TEST_REGISTER` como override) e executa `node --enable-source-maps --test --import <register> <arquivos...>`, propagando o exit code real.
- Rode a suíte completa (`orca plugin test .`, `orca plugin validate .`, `orca plugin check .`) **no máximo 1× ao final**, antes do commit/PR.
- **Nunca** use pipes (`| Select-String`, `| head`, `| Out-Null`, etc.) em comandos de teste/gate: eles mascaram `$LASTEXITCODE`/exit code. Verifique o código de saída explicitamente.

## 2. UI Audit focado e regra de CSP / `patchContainerHtml`

- Depuração rápida de um cenário: `node scripts/ui-audit.mjs --scenario <id>` (aceita `--scenario=<id>`). Roda apenas o cenário escolhido e não gera o mosaico.
- Captura completa + mosaico: `node scripts/ui-audit.mjs` (sem flag), mantendo os 8 cenários padrão. IDs válidos em `scripts/ui-audit-fixtures.mjs` / `docs/CODEBASE_MAP.md`; ID inválido ou ausente sai com erro claro e exit code ≠ 0.
- **CSP do painel** (`src/panel.html`): `default-src 'none'`, `script-src 'self'`, `connect-src 'none'`. Proibido `onclick`, `on*` ou qualquer handler inline que viole CSP.
- **Padrão `patchContainerHtml`** (`src/data/dom-patch.ts`): use `<template>` inerte / DOM seguro para converter HTML e reconciliar in-place, preservando foco, hover, `<details>` e Drawer; registre interação por delegação de eventos com `addEventListener`. Evite probes inline repetidos no painel.

## 3. Busca no código

- Use a tool nativa `grep` do agente em vez de `Select-String` via PowerShell/bash.
- Nota: `rg` pode não existir no `PATH` do Windows; não dependa dele em scripts.

## 4. Porte de worker, Mapa Vivo e higiene

- Leia `docs/CODEBASE_MAP.md` antes de varrer arquivos; mantenha as âncoras de símbolos conferidas no código real.
- Mantenha cada worker abaixo de **20–25 min** e **< 300k** de contexto; divida tarefas grandes.
- **Proibido `?query` em imports dinâmicos de teste** (ex.: `import('./x.ts?t=1')`): quebra o runner do CI.
- Grave arquivos em **UTF-8 sem BOM + LF (`\n`)**; `.gitattributes` usa `* -text`.
- Nunca hardcode caminhos locais/privados (ex.: diretórios de usuário, homes, hostnames) em código, testes, scripts ou docs.
- Preserve `assets/` (ícones, capas, screenshots, mascotes) e não altere `.github/workflows/` sem necessidade explícita.
- Não deixe artefatos temporários (`.tmp/ui-audit/`) ou `node_modules/` sujando o commit; confira `git status` antes de commitar.
- Datas/horas do painel são sempre `America/Sao_Paulo` (BRT); lógica de negócio e layout visual do painel não devem mudar em tarefas de tooling/docs.
