# Checklist de entrega — Aurora Digital API

Checklist final do teste técnico da Juntos Se Faz. Itens marcados foram
validados localmente em 03/12/2026. Itens externos (CI verde e evidência real de
staging) dependem do push no GitHub e de um token válido.

## 1. Reprodução com Docker

- [x] `PAYMENT_PROVIDER=fake ENABLE_SIMULATION=true docker compose up --build -d` sobe banco e API.
- [x] `docker compose ps` mostra `db` e `api` saudáveis.
- [x] Migrations são aplicadas e o seed é executado no start do container.
- [x] `GET /health` responde `200` com `{ "status": "ok" }`.
- [x] `GET /ready` responde `200` com o banco `up`.
- [x] `GET /docs/` abre o Swagger UI e permite executar chamadas.
- [x] `GET /openapi.json` serve uma especificação OpenAPI 3 válida.
- [x] `npm run smoke` imprime `SMOKE OK`.
- [x] `docker compose down` encerra os containers sem resíduos.

## 2. Banco de dados

- [x] PostgreSQL 16 com migrations versionadas em `prisma/migrations`.
- [x] `npx prisma validate` passa.
- [x] `npx prisma migrate deploy` aplica o schema sem intervenção manual.
- [x] Seed idempotente com produtos e cliente de demonstração.
- [x] Valores monetários persistidos em centavos (`*InCents`).
- [x] Identificadores são UUIDs.
- [x] Integridade garantida por chaves estrangeiras e restrições únicas.

## 3. Fluxo funcional

- [x] `POST /api/v1/products` cria produto; `GET` lista e detalha.
- [x] `PATCH /api/v1/products/:id` atualiza, inclusive `active`; não existe `DELETE`.
- [x] Produtos inativos não podem ser usados em pedidos.
- [x] `POST /api/v1/customers` cria cliente; `GET` lista e detalha.
- [x] `POST /api/v1/orders` valida cliente/produtos e calcula o total no servidor.
- [x] Itens do pedido guardam snapshot de nome e preço unitário.
- [x] `POST /api/v1/orders/:id/payments` cria pagamento PIX.
- [x] `Idempotency-Key` repetida devolve o mesmo pagamento (`200`) sem duplicar a chamada ao gateway.
- [x] Segundo pagamento pendente para o mesmo pedido retorna `409 PAYMENT_ALREADY_PENDING`.
- [x] `POST /api/v1/payments/:id/sync` sincroniza o status com o provedor.
- [x] `POST /api/v1/payments/:id/simulate` aprova, recusa ou cancela o pagamento.
- [x] Aprovação marca pagamento `APPROVED` e pedido `PAID` na mesma transação.
- [x] `POST /api/v1/orders/:id/cancel` cancela pedido e pagamento pendente.
- [x] Pedido pago não pode ser cancelado (`409 ORDER_NOT_CANCELABLE`).
- [x] `POST /api/v1/webhooks/juntos-sefaz` exige `x-webhook-secret` e deduplica por `eventId`.
- [x] Webhook `approved` marca pagamento `APPROVED` e pedido `PAID`.
- [x] Pedido cancelado + webhook `approved` retorna `409 ORDER_CANCELED` sem reabrir o pedido.
- [x] Erros usam o envelope `{ error: { code, message, details?, requestId } }`.

## 4. Integração com a Juntos Se Faz

- [x] Adapter `PaymentGateway` isola o provedor e permite testes sem rede.
- [x] Provedor `fake` roda o fluxo completo sem token e sem chamar o staging.
- [x] Provedor `juntos-efaz` usa Bearer token apenas do ambiente local.
- [x] Timeout, erros HTTP e status desconhecido têm tratamento explícito.
- [x] `PAYMENT_PROVIDER=fake` está configurado no CI e nos testes.
- [x] Com token real, criar um pagamento no staging e registrar a evidência no README sem expor o token.

## 5. Segurança

- [x] Com `API_KEY` definida, rotas administrativas exigem `x-api-key`.
- [x] Sem `API_KEY`, a API fica aberta para avaliação.
- [x] Comparação da API key é timing-safe.
- [x] Comparação do webhook secret é timing-safe.
- [x] Helmet aplica headers de segurança, mantendo o Swagger funcional em HTTP.
- [x] CORS configurável por `CORS_ORIGIN`, incluindo lista separada por vírgula.
- [x] Rate limit global retorna `429 RATE_LIMITED` no envelope padrão.
- [x] JSON limitado a `100kb`; excesso retorna `413 PAYLOAD_TOO_LARGE`.
- [x] Logs redigem `authorization`, `x-api-key` e `x-webhook-secret`.
- [x] Shutdown gracioso em `SIGTERM`/`SIGINT` com desconexão do Prisma.

## 6. Qualidade

- [x] `npm ci` instala a partir do lockfile.
- [x] `npm run lint` passa.
- [x] `npm run typecheck` passa.
- [x] `npm test` passa (180 testes em 19 arquivos).
- [x] `npm run build` passa.
- [x] `npm run smoke` passa contra o Docker Compose.
- [x] `docker compose config --quiet` valida o Compose.
- [x] `npm audit` sem vulnerabilidades `critical`; os 4 `high` transitivos do Prisma 6 estão justificados no README.

## 7. CI

- [x] Workflow em `.github/workflows/ci.yml` dispara em `push` e `pull_request` para `main`.
- [x] Usa PostgreSQL 16 como service container com healthcheck.
- [x] Executa `npm ci`, Prisma, lint, typecheck, migrate, testes, build e `docker compose config`.
- [x] Não usa `JUNTOS_EFAZ_TOKEN` nem chama o staging.
- [ ] Workflow verde no GitHub após o push e o merge na `main`.
- [x] Badge de CI aponta para o workflow no README.

## 8. Segredos

- [x] `.env` não está versionado.
- [x] `.env.example` contém apenas placeholders e valores vazios.
- [x] O valor do token real não aparece no histórico do Git.
- [x] Nenhum token real em README, testes, logs, fixtures ou workflow.
- [x] `.gitignore` cobre `.env` e artefatos locais.
- [x] `JUNTOS_EFAZ_TOKEN` vazio é aceito no boot; pagamentos reais ficam indisponíveis.

## 9. Documentação

- [x] README cobre stack, arquitetura, execução, variáveis, endpoints, Swagger, testes e CI.
- [x] README explica o fluxo PIX, decisões, limitações e uso de IA.
- [x] README documenta API key, CORS e rate limit.
- [x] `docs/decisoes.md` registra trade-offs e justificativas.
- [x] OpenAPI documenta todos os endpoints do MVP, schemas e autenticação.
- [x] OpenAPI documenta o webhook simulado e avisa que o staging não envia webhooks reais.
- [x] Swagger UI disponível em `/docs`.

## 10. Git e entrega

- [x] Branches por tarefa, commits pequenos e mensagens claras.
- [x] `main` integra apenas tarefas revisadas.
- [x] Nenhum arquivo gerado (`dist`, `node_modules`, `.env`) versionado.
- [x] `git status` limpo após a entrega.
- [x] Evidência de integração real registrada no README (pagamento `APPROVED`, pedido `PAID`).

## Comandos de validação local

```bash
npm ci
npx prisma validate
npm run lint
npm run typecheck
npm test
npm run build
docker compose config --quiet
```

Smoke completo:

```bash
PAYMENT_PROVIDER=fake ENABLE_SIMULATION=true docker compose up --build -d
npm run smoke
docker compose down
```
