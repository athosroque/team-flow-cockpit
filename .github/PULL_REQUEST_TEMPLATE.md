## Checklist

- [ ] CI `Team Flow Cockpit CI` verde no head_sha deste PR (merge só com CI verde no mesmo SHA; gatilho é apenas `pull_request`, sem `push`).
- [ ] Smoke mínimo + prints/evidência anexados quando a entrega tiver UI/fluxo (validação no ar é comportamental/visual; o Validador-Entregas não reexecuta suítes).
- [ ] Revisão confere diff/escopo sem reexecutar a suíte quando o CI está verde (reexecutar apenas se o CI estiver vermelho, ausente ou suspeito).
