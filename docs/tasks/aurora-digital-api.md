# Quadro de tarefas — Aurora Digital API

**Objetivo:** executar o plano [`docs/superpowers/plans/2026-12-03-aurora-digital-api.md`](../superpowers/plans/2026-12-03-aurora-digital-api.md) uma tarefa por vez, com branch própria, revisão humana e commit feito pelo candidato.

**Status atual:** aguardando criação do repositório no GitHub e revisão deste quadro.

---

## Como vamos trabalhar

1. A `main` é a base sempre estável.
2. Para cada tarefa, eu crio uma branch a partir da `main` atualizada.
3. Eu implemento somente aquela tarefa, com testes.
4. Eu rodo as verificações e **paro**.
5. Eu te aviso com um resumo e a mensagem de commit sugerida.
6. Você revisa o diff, roda os testes se quiser, faz o commit e o push.
7. Você integra a branch na `main` (fast-forward, squash ou PR).
8. Só depois disso começamos a próxima tarefa.

**Regra importante:** eu não faço commit nem push. O commit é seu, para você conseguir explicar o histórico e manter autoria.

### Convenção de branches

```text
task/01-bootstrap
task/02-database-docker
task/03-http-foundation
...
task/15-webhook-simulado
```

### Ciclo de uma tarefa

```bash
# 1. antes de começar
git switch main
git pull

# 2. eu crio a branch e implemento
git switch -c task/01-bootstrap

# 3. eu rodo e te aviso; você revisa e commita
git add .
git commit -m "chore: bootstrap node typescript project"
git push -u origin task/01-bootstrap

# 4. você integra na main
git switch main
git merge --ff-only task/01-bootstrap
git push
git branch -d task/01-bootstrap
```

Se preferir GitHub Pull Request, use **Squash and merge** ou **Rebase and merge** para manter a `main` linear. Evite merge commit comum, que polui o histórico.

### Definition of Done de cada tarefa

- Testes da tarefa passando.
- `npm run typecheck` passando.
- `npm run lint` passando.
- Nenhum segredo, `.env` ou `node_modules` no diff.
- Comportamento verificável descrito no resumo.
- Mensagem de commit pronta.
- Revisão humana feita antes do commit.

### Formato do meu aviso ao final de cada tarefa

```text
TASK 03 CONCLUÍDA — Fundação HTTP, erros e paginação
Branch: task/03-http-foundation
Arquivos: ...
Testes: ...
Como validar: ...
Riscos/observações: ...
Commit sugerido: feat: add http foundation and error handling
```

---

## Resumo das tarefas

| # | Branch | Commit | Entrega | Depende de |
|---|---|---|---|---|
| 01 | `task/01-bootstrap` | `chore: bootstrap node typescript project` | Projeto TS, lint, testes, health check | — |
| 02 | `task/02-database-docker` | `chore: add docker compose and database` | Postgres, Prisma, migrations, seed, Compose | 01 |
| 03 | `task/03-http-foundation` | `feat: add http foundation and error handling` | Erros, validação, paginação, dinheiro | 02 |
| 04 | `task/04-products` | `feat: add product registration and listing` | CRUD de produtos (sem delete físico) | 03 |
| 05 | `task/05-customers` | `feat: add customer registration` | Cadastro e consulta de clientes | 03 |
| 06 | `task/06-orders` | `feat: add order creation with server-side totals` | Pedidos, snapshots e total no servidor | 04, 05 |
| 07 | `task/07-gateway-adapter` | `feat: integrate juntos se faz sandbox gateway` | Adapter real + fake + erros do provedor | 03 |
| 08 | `task/08-payment-creation` | `feat: add pix payment creation` | Pagamento PIX, idempotência e concorrência | 06, 07 |
| 09 | `task/09-payment-status` | `feat: add payment status sync and simulation` | Sync, simulação, cancelamento | 08 |
| 10 | `task/10-swagger` | `docs: add swagger openapi documentation` | OpenAPI + Swagger UI | 04–09 |
| 11 | `task/11-readme` | `docs: add setup readme and architecture notes` | README, decisões e uso de IA | 10 |
| 12 | `task/12-security` | `chore: harden api security` | API key, Helmet, rate limit, shutdown | 03–09 |
| 13 | `task/13-ci` | `chore: add github actions ci` | Workflow de CI | 12 |
| 14 | `task/14-smoke` | `chore: add smoke test and release checklist` | Smoke test e checklist final | 13 |
| 15 | `task/15-webhook-simulado` | `feat: add idempotent simulated webhook` | Webhook opcional idempotente | 09, 12 |

> A tarefa 15 é opcional e só entra se as 14 primeiras estiverem estáveis e o prazo permitir.

---

## Detalhamento para revisão

### Task 01 — Bootstrap, ambiente e health check

**Branch:** `task/01-bootstrap`  
**Commit:** `chore: bootstrap node typescript project`

**Entrega:**
- `package.json`, TypeScript strict, ESLint, Vitest e Supertest.
- `src/config/env.ts` com validação Zod.
- `src/app.ts` com `GET /health`.
- `src/server.ts` com escuta na porta.
- `.env.example` e `.gitignore`.
- Teste de health.

**Aceite:**
- `npm test` passa.
- `npm run typecheck` passa.
- `npm run lint` passa.
- `GET /health` retorna `200 { status: "ok", uptime }`.

**Não entra:** banco, Docker, rotas de negócio.

---

### Task 02 — PostgreSQL, Prisma, Docker e seed

**Branch:** `task/02-database-docker`  
**Commit:** `chore: add docker compose and database`

**Entrega:**
- `Dockerfile` multi-stage.
- `docker-compose.yml` com `db` e `api`.
- `docker/init.sql` criando `aurora_test`.
- `prisma/schema.prisma` com todos os modelos.
- Migration inicial + índice parcial de um `PENDING` por pedido.
- `prisma/seed.ts` idempotente.
- `src/shared/prisma.ts`.
- Setup de testes com banco de teste.

**Aceite:**
- `docker compose up db -d` sobe o Postgres.
- `npx prisma migrate deploy` aplica migrations.
- `npm run seed` cria 3 produtos e 1 cliente demo.
- Teste de banco passa.
- `docker compose config` é válido.

**Risco principal:** o índice parcial não é declarado no Prisma; precisa ser adicionado na migration SQL.

---

### Task 03 — Fundação HTTP, erros e paginação

**Branch:** `task/03-http-foundation`  
**Commit:** `feat: add http foundation and error handling`

**Entrega:**
- `AppError` e error handler global.
- `asyncHandler`.
- Middleware `validate` com Zod.
- Schemas de paginação.
- Utilitários de dinheiro (`centsToAmount`, `calculateTotal`).
- Envelope de erro com `requestId`.
- Testes de 404, JSON inválido, validação e utilidades.

**Aceite:**
- Erros sempre no formato `{ error: { code, message, details?, requestId } }`.
- Nenhum stack trace em produção.
- Testes unitários e de integração passam.

---

### Task 04 — Produtos

**Branch:** `task/04-products`  
**Commit:** `feat: add product registration and listing`

**Entrega:**
- `POST /api/v1/products`.
- `GET /api/v1/products` com `active`, `search`, paginação.
- `GET /api/v1/products/:id`.
- `PATCH /api/v1/products/:id`.
- Sem `DELETE`; desativação via `active=false`.

**Aceite:**
- Produto válido cria com `201`.
- Preço inválido retorna `400`.
- Produto inexistente retorna `404`.
- Produto inativo não aparece no filtro `active=true`.

---

### Task 05 — Clientes

**Branch:** `task/05-customers`  
**Commit:** `feat: add customer registration`

**Entrega:**
- `POST /api/v1/customers`.
- `GET /api/v1/customers`.
- `GET /api/v1/customers/:id`.

**Aceite:**
- E-mail duplicado retorna `409`.
- E-mail inválido retorna `400`.
- E-mail é normalizado para minúsculas.
- Cliente inexistente retorna `404`.

---

### Task 06 — Pedidos

**Branch:** `task/06-orders`  
**Commit:** `feat: add order creation with server-side totals`

**Entrega:**
- `POST /api/v1/orders`.
- `GET /api/v1/orders`.
- `GET /api/v1/orders/:id`.
- Cálculo do total no servidor.
- Snapshot de nome e preço do produto no `OrderItem`.

**Aceite:**
- Total é a soma dos itens, não confia no cliente.
- Produto inativo retorna `422`.
- Produto repetido tem quantidades somadas.
- Mudança posterior no preço do produto não altera o pedido.
- Itens vazios retornam `400`.

**Risco principal:** o snapshot precisa ser feito na criação, não recalculado na leitura.

---

### Task 07 — Adapter do gateway

**Branch:** `task/07-gateway-adapter`  
**Commit:** `feat: integrate juntos se faz sandbox gateway`

**Entrega:**
- Interface `PaymentGateway`.
- `JuntosEfazGateway` com Bearer token, timeout e mapeamento de erros.
- `FakePaymentGateway` em memória para testes.
- Factory por `PAYMENT_PROVIDER`.

**Aceite:**
- `POST /payments` do gateway recebe `amount`, `currency`, `reference`, `method`, `description`.
- `pix_code` vira `pixCode`.
- Timeout, 401, 422, 429, 500 e resposta inválida têm códigos locais definidos.
- Nenhum teste chama a internet.

**Risco principal:** não expor token em log, erro ou teste.

---

### Task 08 — Criação de pagamento PIX

**Branch:** `task/08-payment-creation`  
**Commit:** `feat: add pix payment creation`

**Entrega:**
- `POST /api/v1/orders/:id/payments`.
- `GET /api/v1/payments/:id`.
- `GET /api/v1/payments`.
- `Idempotency-Key`.
- State machine inicial.

**Aceite:**
- Pagamento nasce `PENDING` com `pixCode`.
- Segundo pagamento pendente retorna `409`.
- Mesma `Idempotency-Key` retorna o mesmo pagamento e chama o gateway uma vez.
- Duas requisições concorrentes com a mesma chave não criam duplicata.
- Pedido pago/cancelado não aceita pagamento.
- Timeout do gateway retorna `502` e não persiste pagamento.

**Risco principal:** corrida entre requisições; o índice parcial do banco é a última linha de defesa.

---

### Task 09 — Sincronização, simulação e cancelamento

**Branch:** `task/09-payment-status`  
**Commit:** `feat: add payment status sync and simulation`

**Entrega:**
- `POST /api/v1/payments/:id/sync`.
- `POST /api/v1/payments/:id/simulate`.
- `POST /api/v1/orders/:id/cancel`.
- Atualização transacional de pagamento e pedido.
- Histórico de eventos.

**Aceite:**
- Aprovação marca pagamento `APPROVED` e pedido `PAID`.
- Recusa mantém pedido `PENDING_PAYMENT`.
- Simulação desabilitada retorna `403`.
- Cancelar pedido com pagamento pendente cancela ambos.
- Falha ao cancelar no gateway não desfaz o cancelamento local.
- Aprovação tardia após cancelamento retorna `409` e não altera o pedido.

**Risco principal:** o staging não persiste; a simulação deve usar o status retornado pela ação, não confiar no `GET` posterior.

---

### Task 10 — Swagger/OpenAPI

**Branch:** `task/10-swagger`  
**Commit:** `docs: add swagger openapi documentation`

**Entrega:**
- `docs/openapi.yaml` completo.
- `GET /openapi.json`.
- Swagger UI em `/docs`.
- Segurança `x-api-key` documentada.
- Exemplos de request/response e códigos HTTP.

**Aceite:**
- Spec válida pelo `swagger-parser`.
- Todos os endpoints do MVP documentados.
- Swagger UI abre e permite “Try it out”.
- Teste de documentação passa.

---

### Task 11 — README e roteiro de entrevista

**Branch:** `task/11-readme`  
**Commit:** `docs: add setup readme and architecture notes`

**Entrega:**
- `README.md` com todos os itens do desafio.
- `docs/decisoes.md` com trade-offs.
- Instruções Docker e locais.
- Uso de IA.
- Badge do CI.
- Limitações e evidência de integração real, quando houver token.

**Aceite:**
- Alguém consegue rodar o projeto só pelo README.
- Ficou claro como testar no Swagger.
- Ficou claro o que foi feito com IA e como foi revisado.

---

### Task 12 — Segurança

**Branch:** `task/12-security`  
**Commit:** `chore: harden api security`

**Entrega:**
- API key opcional.
- Helmet, CORS e rate limit.
- Logs com redaction.
- Shutdown gracioso.
- Testes de autenticação e headers.

**Aceite:**
- Com `API_KEY` definida, rotas administrativas exigem `x-api-key`.
- Sem `API_KEY`, a API fica aberta para avaliação.
- Headers de segurança presentes.
- Nenhum segredo nos logs.

---

### Task 13 — CI

**Branch:** `task/13-ci`  
**Commit:** `chore: add github actions ci`

**Entrega:**
- `.github/workflows/ci.yml`.
- Postgres de serviço.
- `npm ci`, Prisma, lint, typecheck, migrate, test, build e `docker compose config`.
- Badge no README.

**Aceite:**
- Workflow verde no GitHub.
- CI não usa token real nem chama o staging.

---

### Task 14 — Smoke test e checklist final

**Branch:** `task/14-smoke`  
**Commit:** `chore: add smoke test and release checklist`

**Entrega:**
- `scripts/smoke.mjs` com fluxo completo.
- Script `npm run smoke`.
- Checklist de entrega.
- Verificação de segredos, testes, build e Swagger.

**Aceite:**
- `PAYMENT_PROVIDER=fake docker compose up --build -d` + `npm run smoke` imprime `SMOKE OK`.
- Checklist final completo.
- Se houver token, evidência real registrada no README.

---

### Task 15 (opcional) — Webhook simulado

**Branch:** `task/15-webhook-simulado`  
**Commit:** `feat: add idempotent simulated webhook`

**Entrega:**
- `POST /api/v1/webhooks/juntos-sefaz`.
- Validação de `x-webhook-secret`.
- Deduplicação por `eventId`.
- Atualização de pagamento/pedido.
- Documentação deixando claro que o staging não envia webhooks reais.

**Aceite:**
- Evento repetido não duplica efeito.
- Pagamento aprovado via webhook marca pedido pago.
- Pedido cancelado não volta para pago.
- Spec atualizada.

**Só entra se:** Tasks 01–14 estiverem verdes e houver tempo hábil.

---

## O que preciso de você antes da Task 01

1. Criar o repositório no GitHub.
2. Me informar o caminho local e o remoto (ou clonar o repositório vazio neste diretório).
3. Revisar este quadro e o plano.
4. Dizer explicitamente: **“implementar Task 01”**.

Até lá, não vou criar branch, instalar dependências nem alterar código.
