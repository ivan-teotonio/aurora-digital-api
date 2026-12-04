# Aurora Digital API

[![CI](https://github.com/ivan-teotonio/aurora-digital-api/actions/workflows/ci.yml/badge.svg)](https://github.com/ivan-teotonio/aurora-digital-api/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)

API back-end de uma loja de produtos digitais com pedidos e pagamentos PIX. O projeto
foi construído para o teste técnico da Juntos Se Faz e integra o gateway de staging
`https://www.juntosefaz.com.br/gateway/api/v1`.

O objetivo é demonstrar, em um escopo pequeno e bem acabado:

- modelagem relacional com integridade e histórico;
- criação de pedidos com cálculo de total no servidor e snapshot de preço;
- pagamento PIX com idempotência, máquina de estados e sincronização;
- adapter para o gateway, testável sem rede;
- API documentada em OpenAPI/Swagger;
- execução reproduzível com Docker Compose;
- testes automatizados e integração contínua.

---

## Sumário

- [Stack](#stack)
- [Arquitetura](#arquitetura)
- [Fluxo de pagamento PIX](#fluxo-de-pagamento-pix)
- [Como executar com Docker](#como-executar-com-docker)
- [Como executar localmente](#como-executar-localmente)
- [Dados de seed](#dados-de-seed)
- [Variáveis de ambiente](#variáveis-de-ambiente)
- [Endpoints](#endpoints)
- [Integração com a Juntos Se Faz](#integração-com-a-juntos-se-faz)
- [Swagger](#swagger)
- [Testes](#testes)
- [CI](#ci)
- [Uso de IA](#uso-de-ia)
- [Decisões e trade-offs](#decisões-e-trade-offs)
- [Limitações conhecidas](#limitações-conhecidas)
- [Evidência de integração real](#evidência-de-integração-real)
- [Estrutura do repositório](#estrutura-do-repositório)

---

## Stack

| Camada       | Tecnologia                          |
| ------------ | ----------------------------------- |
| Runtime      | Node.js 22                          |
| Linguagem    | TypeScript em modo `strict`         |
| HTTP         | Express 5                           |
| Validação    | Zod                                 |
| ORM          | Prisma 6                            |
| Banco        | PostgreSQL 16                       |
| Logs         | Pino + pino-http                    |
| Testes       | Vitest + Supertest                  |
| Documentação | OpenAPI 3 + Swagger UI              |
| Container    | Docker multi-stage + Docker Compose |
| CI           | GitHub Actions                      |

Valores monetários são inteiros em centavos (`priceInCents`, `totalInCents`,
`amountInCents`). A conversão para decimal acontece apenas na borda do gateway.
IDs são UUID v4.

---

## Arquitetura

Monolito em camadas, com o provedor de pagamento atrás de uma interface. A escolha
prioriza clareza, testabilidade e prazo, sem impedir uma evolução futura para
Clean Architecture.

```mermaid
flowchart LR
  Client["Cliente HTTP<br/>Swagger / curl"] --> App["Express 5"]
  App --> Middlewares["Middlewares<br/>request id, logs, JSON, erros"]
  Middlewares --> Routes["Routes + Controllers<br/>validação Zod"]
  Routes --> Services["Services<br/>regras de negócio e transações"]
  Services --> Repos["Repositories<br/>Prisma"]
  Repos --> DB[("PostgreSQL 16")]
  Services --> Gateway["PaymentGateway<br/>(interface)"]
  Gateway --> Juntos["JuntosEfazGateway<br/>HTTP staging"]
  Gateway --> Fake["FakePaymentGateway<br/>demo e testes"]
```

Cada módulo segue o mesmo desenho:

```text
src/modules/<módulo>/
  <módulo>.routes.ts       # define rotas e middlewares
  <módulo>.controller.ts   # traduz HTTP <-> serviço
  <módulo>.service.ts      # regras de negócio e transações
  <módulo>.repository.ts   # acesso ao banco via Prisma
  <módulo>.schemas.ts      # contratos de entrada com Zod
```

O acesso ao gateway fica em `src/integrations/`:

- `payment-gateway.ts` — interface `PaymentGateway`, tipos e mapeamento de status;
- `juntos-efaz.gateway.ts` — adapter HTTP real, com timeout e tratamento de erros;
- `fake-payment.gateway.ts` — adapter em memória para demonstração e testes sem rede.

`createApp()` aceita injeção de `paymentGateway`, `paymentProvider`,
`enableSimulation` e `apiKey`, o que permite testar a API sem variáveis globais e
sem chamar o provedor real.

### Modelo de dados

```text
Customer 1 ─── N Order 1 ─── N OrderItem
                    │
                    └── N Payment 1 ─── N PaymentEvent
```

- `OrderItem` guarda o snapshot de nome e preço unitário do produto.
- `PaymentEvent` registra cada transição de status, a origem (`API`, `GATEWAY`,
  `SIMULATION`, `WEBHOOK`) e metadados não sensíveis.
- O banco local é a fonte da verdade. O staging do gateway não persiste dados.

---

## Fluxo de pagamento PIX

```mermaid
sequenceDiagram
  participant C as Cliente
  participant A as API
  participant D as PostgreSQL
  participant G as Gateway

  C->>A: POST /api/v1/orders/{id}/payments
  A->>D: valida pedido PENDING_PAYMENT e ausência de PENDING
  A->>G: POST /payments (amount, reference, method=pix)
  G-->>A: id, status, pix_code
  A->>D: transação: Payment + PaymentEvent
  A-->>C: 201 com status PENDING e pixCode
  C->>A: POST /api/v1/payments/{id}/simulate (se habilitado)
  A->>G: POST /payments/{providerId}/approve
  G-->>A: status approved
  A->>D: transação: Payment APPROVED + Order PAID + evento
  A-->>C: 200 com payment e order atualizados
```

1. O pedido é criado com total calculado no servidor e snapshot dos produtos.
2. A criação do pagamento valida o estado do pedido e a ausência de outro
   pagamento `PENDING`.
3. O `id` local do pagamento é gerado antes da chamada e enviado como
   `reference` ao gateway.
4. O gateway devolve `id`, `status` e `pix_code`; o pagamento e o primeiro
   evento são gravados em uma transação.
5. A aprovação (`sync` ou `simulate`) atualiza pagamento e pedido na mesma
   transação. O pedido só vira `PAID` junto com o pagamento `APPROVED`.
6. O cancelamento do pedido grava o estado local primeiro e chama o gateway
   depois do commit, em modo _best effort_.

---

## Como executar com Docker

Pré-requisitos: Docker Engine/Desktop com Docker Compose v2.

### Demonstração sem credenciais (recomendado para avaliar)

Usa o provedor `fake`, que não acessa a internet e permite simular aprovação,
recusa e cancelamento.

```bash
PAYMENT_PROVIDER=fake ENABLE_SIMULATION=true docker compose up --build
```

No PowerShell:

```powershell
$env:PAYMENT_PROVIDER='fake'; $env:ENABLE_SIMULATION='true'; docker compose up --build
```

O comando sobe o PostgreSQL, aplica as migrations, executa o seed e inicia a API.
Na primeira execução pode levar alguns minutos por causa do build da imagem.

### Com o gateway real de staging

Crie o `.env` local a partir do exemplo e preencha o token **somente no seu
ambiente**:

```bash
cp .env.example .env
# edite .env: PAYMENT_PROVIDER=juntos-efaz e JUNTOS_EFAZ_TOKEN=<seu-token>
docker compose up --build
```

`JUNTOS_EFAZ_TOKEN` nunca deve ser commitado, enviado em mensagens, impresso em
logs ou incluído no README. O arquivo `.env` está no `.gitignore`.

### URLs

| Recurso      | URL                                  |
| ------------ | ------------------------------------ |
| API          | `http://localhost:3000`              |
| Swagger UI   | `http://localhost:3000/docs`         |
| OpenAPI JSON | `http://localhost:3000/openapi.json` |
| Health       | `http://localhost:3000/health`       |
| Readiness    | `http://localhost:3000/ready`        |

### Comandos úteis

```bash
docker compose logs -f api     # acompanha os logs
docker compose down            # para os containers
docker compose down -v         # para e remove o volume do banco
```

O Compose usa `env_file: .env` quando o arquivo existe. As variáveis
`PAYMENT_PROVIDER`, `ENABLE_SIMULATION` e `API_KEY` também podem ser passadas
pelo ambiente do shell, como no exemplo com `fake`.

---

## Como executar localmente

Pré-requisitos: Node.js 22, npm e Docker (apenas para o banco).

```bash
cp .env.example .env
docker compose up db -d
npm ci
npm run prisma:migrate
npm run seed
npm run dev
```

No PowerShell, use `Copy-Item .env.example .env` no lugar de `cp`.

Para a demonstração local sem token, ajuste o `.env` para
`PAYMENT_PROVIDER=fake` e `ENABLE_SIMULATION=true`. Com o provedor real, mantenha
`PAYMENT_PROVIDER=juntos-efaz` e preencha `JUNTOS_EFAZ_TOKEN`.

O script `dev` usa `tsx watch` e reinicia a API a cada alteração. Para rodar o
build de produção:

```bash
npm run build
npm start
```

Comandos disponíveis:

| Comando                   | O que faz                                  |
| ------------------------- | ------------------------------------------ |
| `npm run dev`             | Sobe a API em modo watch.                  |
| `npm run build`           | Compila TypeScript para `dist/`.           |
| `npm start`               | Executa o build compilado.                 |
| `npm test`                | Executa a suíte uma vez.                   |
| `npm run test:watch`      | Executa a suíte em modo watch.             |
| `npm run lint`            | Executa o ESLint.                          |
| `npm run typecheck`       | Verifica tipos sem gerar arquivos.         |
| `npm run prisma:generate` | Gera o Prisma Client.                      |
| `npm run prisma:migrate`  | Cria/aplica migrations em desenvolvimento. |
| `npm run seed`            | Executa o seed idempotente.                |

---

## Dados de seed

O seed é idempotente (`upsert`) e roda no `docker compose up` e nos testes.

| Tipo    | ID                                     | Dados                               |
| ------- | -------------------------------------- | ----------------------------------- |
| Produto | `11111111-1111-4111-8111-111111111111` | E-book de Node.js — R$ 49,90        |
| Produto | `22222222-2222-4222-8222-222222222222` | Template de API — R$ 49,90          |
| Produto | `33333333-3333-4333-8333-333333333333` | Curso de TypeScript — R$ 99,90      |
| Cliente | `44444444-4444-4444-8444-444444444444` | Cliente Demo — `cliente@aurora.dev` |

Exemplo de pedido com os dados de seed:

```bash
curl -s -X POST http://localhost:3000/api/v1/orders \
  -H 'Content-Type: application/json' \
  -d '{
    "customerId": "44444444-4444-4444-8444-444444444444",
    "items": [
      { "productId": "11111111-1111-4111-8111-111111111111", "quantity": 2 }
    ]
  }'
```

---

## Variáveis de ambiente

O arquivo [`.env.example`](.env.example) contém todas as variáveis. Nenhum valor
real de segredo é versionado.

| Variável                 | Padrão                                                                | Descrição                                                                                                                      |
| ------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `NODE_ENV`               | `development`                                                         | `development`, `test` ou `production`.                                                                                         |
| `PORT`                   | `3000`                                                                | Porta HTTP da API.                                                                                                             |
| `LOG_LEVEL`              | `info`                                                                | Nível do Pino: `fatal`, `error`, `warn`, `info`, `debug`, `trace` ou `silent`.                                                 |
| `DATABASE_URL`           | `postgresql://aurora:aurora@localhost:5432/aurora?schema=public`      | Conexão principal com o PostgreSQL.                                                                                            |
| `TEST_DATABASE_URL`      | `postgresql://aurora:aurora@localhost:5432/aurora_test?schema=public` | Banco isolado usado pela suíte.                                                                                                |
| `PAYMENT_PROVIDER`       | `juntos-efaz`                                                         | `juntos-efaz` (adapter HTTP real) ou `fake` (em memória).                                                                      |
| `JUNTOS_EFAZ_BASE_URL`   | `https://www.juntosefaz.com.br/gateway/api/v1`                        | Base do gateway de staging.                                                                                                    |
| `JUNTOS_EFAZ_TOKEN`      | vazio                                                                 | Token Bearer do gateway. **Nunca versionar.** Vazio faz a criação de pagamento retornar `503 PAYMENT_PROVIDER_NOT_CONFIGURED`. |
| `JUNTOS_EFAZ_TIMEOUT_MS` | `10000`                                                               | Timeout das chamadas ao gateway.                                                                                               |
| `ENABLE_SIMULATION`      | `false`                                                               | Habilita `POST /api/v1/payments/:id/simulate`.                                                                                 |
| `API_KEY`                | vazio                                                                 | Chave opcional para rotas administrativas via header `x-api-key`. Vazia deixa a API aberta para avaliação.                     |
| `WEBHOOK_SECRET`         | vazio                                                                 | Segredo do webhook simulado via header `x-webhook-secret`. Vazio responde `503 WEBHOOK_NOT_CONFIGURED`.                        |
| `CORS_ORIGIN`            | `*`                                                                   | Origem permitida pelo CORS.                                                                                                    |
| `RATE_LIMIT_WINDOW_MS`   | `60000`                                                               | Janela do rate limit global, em milissegundos.                                                                                 |
| `RATE_LIMIT_MAX`         | `120`                                                                 | Máximo de requisições por janela.                                                                                              |

---

## Endpoints

Base: `/api/v1`. Datas em ISO 8601 UTC. Erros seguem o envelope:

```json
{
  "error": {
    "code": "ORDER_NOT_FOUND",
    "message": "Pedido não encontrado",
    "requestId": "3f1c2a4e-8f3b-4f60-9d0e-6a1b2c3d4e5f",
    "details": {}
  }
}
```

| Método  | Rota                            | Descrição                                 | Observação                                      |
| ------- | ------------------------------- | ----------------------------------------- | ----------------------------------------------- |
| `GET`   | `/health`                       | Status do processo HTTP.                  | Público.                                        |
| `GET`   | `/ready`                        | Verifica a conexão com o banco.           | Público.                                        |
| `POST`  | `/api/v1/products`              | Cria produto.                             | `x-api-key` quando `API_KEY` definida.          |
| `GET`   | `/api/v1/products`              | Lista produtos.                           | Filtros `active`, `search`, paginação.          |
| `GET`   | `/api/v1/products/:id`          | Detalha produto.                          | Público.                                        |
| `PATCH` | `/api/v1/products/:id`          | Atualiza ou desativa produto.             | Não existe `DELETE`; use `active: false`.       |
| `POST`  | `/api/v1/customers`             | Cria cliente.                             | Público.                                        |
| `GET`   | `/api/v1/customers`             | Lista clientes.                           | Paginação.                                      |
| `GET`   | `/api/v1/customers/:id`         | Detalha cliente.                          | Público.                                        |
| `POST`  | `/api/v1/orders`                | Cria pedido.                              | Total e snapshot no servidor.                   |
| `GET`   | `/api/v1/orders`                | Lista pedidos.                            | Filtros `status`, `customerId`, paginação.      |
| `GET`   | `/api/v1/orders/:id`            | Detalha pedido.                           | Inclui cliente, itens, pagamentos e eventos.    |
| `POST`  | `/api/v1/orders/:id/cancel`     | Cancela pedido.                           | Cancela pagamento pendente em conjunto.         |
| `POST`  | `/api/v1/orders/:id/payments`   | Cria pagamento PIX.                       | `Idempotency-Key` opcional.                     |
| `GET`   | `/api/v1/payments`              | Lista pagamentos.                         | Filtros `status`, `orderId`, paginação.         |
| `GET`   | `/api/v1/payments/:id`          | Detalha pagamento.                        | Inclui eventos em ordem cronológica.            |
| `POST`  | `/api/v1/payments/:id/sync`     | Sincroniza com o provedor.                | Retorna `{ payment, order }`.                   |
| `POST`  | `/api/v1/payments/:id/simulate` | Simula aprovação, recusa ou cancelamento. | Exige `ENABLE_SIMULATION=true`.                 |
| `POST`  | `/api/v1/webhooks/juntos-sefaz` | Recebe webhook simulado de status.        | `x-webhook-secret`; deduplicação por `eventId`. |

### Idempotência do pagamento

`POST /api/v1/orders/:id/payments` aceita o header `Idempotency-Key`
(1 a 100 caracteres):

- mesma chave no mesmo pedido → retorna o pagamento existente com `200`, sem
  chamar o gateway novamente;
- criação nova → `201`;
- segundo pagamento `PENDING` para o mesmo pedido → `409`
  `PAYMENT_ALREADY_PENDING` com `details.paymentId`;
- pedido `PAID` ou `CANCELED` → `409 ORDER_NOT_PAYABLE`.

Há um índice único parcial no banco garantindo no máximo um pagamento `PENDING`
por pedido, mesmo sob concorrência.

### Fluxo rápido com `curl`

Com a API rodando com `PAYMENT_PROVIDER=fake` e `ENABLE_SIMULATION=true`. Os
exemplos usam `node` apenas para extrair os IDs do JSON; você também pode
copiá-los manualmente ou fazer o mesmo fluxo pelo Swagger.

```bash
# 1. cria o pedido (guarde o id retornado)
ORDER_ID=$(curl -s -X POST http://localhost:3000/api/v1/orders \
  -H 'Content-Type: application/json' \
  -d '{"customerId":"44444444-4444-4444-8444-444444444444","items":[{"productId":"11111111-1111-4111-8111-111111111111","quantity":1}]}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')

# 2. cria o pagamento PIX
PAYMENT_ID=$(curl -s -X POST "http://localhost:3000/api/v1/orders/$ORDER_ID/payments" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: pedido-demo-1' \
  -d '{"method":"PIX"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')

# 3. simula a aprovação
curl -s -X POST "http://localhost:3000/api/v1/payments/$PAYMENT_ID/simulate" \
  -H 'Content-Type: application/json' \
  -d '{"outcome":"APPROVED"}'

# 4. confirma que o pedido está PAID
curl -s "http://localhost:3000/api/v1/orders/$ORDER_ID"
```

---

## Integração com a Juntos Se Faz

### Configuração

```env
PAYMENT_PROVIDER=juntos-efaz
JUNTOS_EFAZ_BASE_URL=https://www.juntosefaz.com.br/gateway/api/v1
JUNTOS_EFAZ_TOKEN=
JUNTOS_EFAZ_TIMEOUT_MS=10000
```

- `juntos-efaz` usa o adapter HTTP real.
- `fake` usa um adapter em memória, determinístico, sem rede. É o modo usado nos
  testes e na demonstração do Docker.
- Sem token, a API sobe normalmente, mas a criação de pagamento retorna
  `503 PAYMENT_PROVIDER_NOT_CONFIGURED`.

### Autenticação

Todas as chamadas ao gateway usam:

```http
Authorization: Bearer <token>
Accept: application/json
Content-Type: application/json
```

O token fica apenas no `.env` local. Ele não é retornado pela API, não aparece no
Swagger e não é registrado nos logs.

### Endpoints usados

| Ação                | Método e caminho no gateway  |
| ------------------- | ---------------------------- |
| Criar pagamento     | `POST /payments`             |
| Consultar pagamento | `GET /payments/:id`          |
| Aprovar             | `POST /payments/:id/approve` |
| Recusar             | `POST /payments/:id/decline` |
| Cancelar            | `POST /payments/:id/cancel`  |

### Criação

O valor é enviado em reais, convertido a partir dos centavos apenas no adapter:

```json
{
  "amount": 149.7,
  "currency": "BRL",
  "reference": "<uuid do pagamento local>",
  "method": "pix",
  "description": "Pedido <uuid do pedido>"
}
```

A resposta precisa conter `id` e `status`; `pix_code` (ou `pixCode`) é
persistido quando presente. O pagamento e o evento inicial são gravados em
transação.

### Sincronização (`sync`)

- Consulta `GET /payments/:providerPaymentId`.
- Se o status mudou e a transição é válida, atualiza pagamento, grava evento e,
  quando o novo status é `APPROVED`, marca o pedido como `PAID` na mesma
  transação.
- Se o status é desconhecido ou igual ao atual, mantém o estado e só atualiza
  `lastSyncedAt`.
- Pedido `CANCELED` com aprovação tardia → `409 ORDER_CANCELED`, sem alterar o
  pedido.
- Pagamento sem `providerPaymentId` → `409 PAYMENT_NOT_SYNCABLE`.

### Simulação (`simulate`)

O staging não persiste os pagamentos. Por isso a simulação:

- exige `ENABLE_SIMULATION=true`;
- exige `x-api-key` quando `API_KEY` está configurada;
- chama a ação correspondente (`approve`, `decline` ou `cancel`);
- usa o **status retornado pela ação** para aplicar a transição local;
- faz um `GET` de confirmação apenas como melhor esforço e grava
  `confirmationStatus` no metadata do evento;
- é uma ferramenta de demonstração, não uma regra de produção.

### Webhook simulado

O staging da Juntos Se Faz **não envia webhooks reais**. O endpoint abaixo
existe apenas para simular notificações localmente e validar a idempotência.
Para habilitá-lo no Docker, defina `WEBHOOK_SECRET` antes de subir os
containers (por exemplo, `WEBHOOK_SECRET=demo docker compose up --build`).

```http
POST /api/v1/webhooks/juntos-sefaz
x-webhook-secret: <WEBHOOK_SECRET>
Content-Type: application/json

{
  "eventId": "evt_0123456789abcdef",
  "providerPaymentId": "<providerPaymentId do pagamento>",
  "status": "approved"
}
```

Comportamento:

- sem `WEBHOOK_SECRET` configurado → `503 WEBHOOK_NOT_CONFIGURED`;
- header ausente ou incorreto → `401 UNAUTHORIZED`;
- evento novo → grava `WebhookEvent`, localiza o pagamento por
  `providerPaymentId` e reutiliza a transição do `sync` com
  `source = WEBHOOK`;
- `approved` marca o pagamento como `APPROVED` e o pedido como `PAID`;
- mesmo `eventId` repetido → `200` com `duplicate: true`, sem novo efeito;
- pedido cancelado + `approved` → `409 ORDER_CANCELED` e o marcador do evento
  é removido para permitir nova tentativa;
- `providerPaymentId` desconhecido → `404 PAYMENT_NOT_FOUND`.

### Cancelamento

`POST /api/v1/orders/:id/cancel`:

1. cancela localmente o pedido e o pagamento `PENDING` na mesma transação;
2. grava o evento de cancelamento;
3. chama o gateway depois do commit, em modo _best effort_;
4. se o gateway falhar, o cancelamento local permanece consistente e a falha é
   registrada em log.

Pedido `PAID` não pode ser cancelado (`409 ORDER_NOT_CANCELABLE`).

### Mapeamento de status

| Status do gateway        | Status local                           |
| ------------------------ | -------------------------------------- |
| `pending`                | `PENDING`                              |
| `approved`               | `APPROVED`                             |
| `declined`               | `DECLINED`                             |
| `failed`                 | `FAILED`                               |
| `cancelled` / `canceled` | `CANCELED`                             |
| `refunded`               | `REFUNDED`                             |
| desconhecido             | mantém o status atual e registra aviso |

### Erros do gateway

| Situação                   | Resposta da API                         |
| -------------------------- | --------------------------------------- |
| Token ausente              | `503 PAYMENT_PROVIDER_NOT_CONFIGURED`   |
| Timeout ou falha de rede   | `502 PAYMENT_PROVIDER_UNAVAILABLE`      |
| `401`/`403` do gateway     | `502 PAYMENT_PROVIDER_AUTH_ERROR`       |
| `422` do gateway           | `422 PAYMENT_PROVIDER_REJECTED`         |
| `429` do gateway           | `503 PAYMENT_PROVIDER_RATE_LIMITED`     |
| `5xx` do gateway           | `502 PAYMENT_PROVIDER_ERROR`            |
| Resposta sem `id`/`status` | `502 PAYMENT_PROVIDER_INVALID_RESPONSE` |

Não há retry automático no `POST` de criação, para evitar pagamentos duplicados.
O cliente pode repetir com `Idempotency-Key`. Consultas `GET` podem ter no
máximo uma tentativa adicional em caso de erro transitório.

---

## Swagger

Com a API no ar, abra:

- **Swagger UI:** `http://localhost:3000/docs`
- **OpenAPI JSON:** `http://localhost:3000/openapi.json`

A especificação fica em [`docs/openapi.yaml`](docs/openapi.yaml) e cobre todos os
endpoints do MVP, schemas, exemplos, códigos de erro e o esquema de segurança
`ApiKeyAuth` (`x-api-key`).

Para testar pelo Swagger:

1. suba a API com `PAYMENT_PROVIDER=fake` e `ENABLE_SIMULATION=true`;
2. abra `/docs`;
3. use os IDs do seed para criar um pedido;
4. crie o pagamento em `POST /api/v1/orders/{id}/payments`;
5. simule a aprovação em `POST /api/v1/payments/{id}/simulate`;
6. consulte o pedido em `GET /api/v1/orders/{id}` e confira `status: PAID`.

Se `API_KEY` estiver definida, clique em **Authorize** e informe a chave antes de
chamar as rotas administrativas. O botão **Try it out** executa chamadas reais
contra o servidor configurado.

A spec é validada automaticamente com `@apidevtools/swagger-parser` em
`tests/integration/docs.test.ts`.

---

## Testes

```bash
npm test
```

A suíte usa:

- **Vitest** para execução;
- **Supertest** para as rotas HTTP;
- PostgreSQL isolado em `TEST_DATABASE_URL` (padrão `aurora_test`);
- `FakePaymentGateway`, sem token e sem internet;
- `tests/global-setup.ts`, que roda `prisma migrate deploy` e o seed antes da
  suíte;
- `tests/setup.ts`, que força `PAYMENT_PROVIDER=fake`, `ENABLE_SIMULATION=true`,
  `API_KEY` vazio e `LOG_LEVEL=silent`.

Pré-requisito local:

```bash
docker compose up db -d
```

O `docker/init.sql` cria o banco `aurora_test` na primeira inicialização do
volume. Se o volume já existir sem esse banco, crie-o manualmente ou recrie o
volume com `docker compose down -v`.

Cobertura principal:

- unidade: cálculo de total, conversão de centavos, paginação, máquina de
  estados, mapeamento de status, adapter fake e env;
- integração: produtos, clientes, pedidos, cancelamento, pagamentos,
  idempotência, sincronização, simulação, erros de validação, erros do provedor,
  health/ready e OpenAPI.

Validações usadas antes de cada entrega:

```bash
npm run lint
npm run typecheck
npm run build
```

### Smoke test

Com a API no ar e a simulação habilitada:

```bash
PAYMENT_PROVIDER=fake ENABLE_SIMULATION=true docker compose up --build -d
npm run smoke
docker compose down
```

O script cria produto, cliente, pedido e pagamento, simula a aprovação, confere
que o pedido ficou `PAID` e imprime `SMOKE OK`. Ele usa
`http://localhost:3000` por padrão; defina `SMOKE_BASE_URL` para apontar para
outra URL e `API_KEY` quando a chave estiver configurada.

---

## CI

O workflow de CI fica em `.github/workflows/ci.yml` e roda em `push` e
`pull_request` para a `main`.

Etapas:

1. checkout do repositório;
2. Node.js 22 com cache do npm;
3. `npm ci`;
4. `npx prisma generate` e `npx prisma validate`;
5. `npm run lint`;
6. `npm run typecheck`;
7. PostgreSQL 16 como service container, com healthcheck;
8. `npx prisma migrate deploy` no banco do CI;
9. `npm test`;
10. `npm run build`;
11. `docker compose config` para validar o Compose.

O CI não usa `JUNTOS_EFAZ_TOKEN`, não chama o staging real e não faz deploy. Os
testes rodam com `PAYMENT_PROVIDER=fake`.

O badge no topo deste README aponta para o workflow. Ele fica verde quando o
pipeline passa na `main`.

---

## Uso de IA

Aplicação da metodologia **SDD (Spec-Driven Development)**: a especificação
OpenAPI definiu o contrato antes da implementação, orientando o desenvolvimento
dos endpoints e schemas Zod. Todas as decisões foram validadas humanamente antes
de seguirem ao próximo passo.

A IA foi usada como ferramenta de apoio ao desenvolvimento em etapas específicas,
sempre com revisão e validação humana obrigatória. Mais detalhes:

- **Auxílio em schemas Zod**: validação de entrada para produtos, clientes,
  pedidos e pagamentos — rápida prototipagem de contratos.
- **Auxílio em estruturas básicas**: scaffolding inicial de controllers,
  services e rotas seguindo o padrão de camadas do projeto.
- **Revisão de decisões**: cada escolha de arquitetura ou modelo de dados foi
  analisada e aprovada manualmente antes da implementação.

O uso de IA foi pontual e controlado; o código-fonte, a lógica de negócio e
as decisões de projeto são de autoria própria, com a IA atuando apenas como
auxiliar em tasks de escrita de templates e validação de tipos.

- **Segredos**

O token real do gateway nunca foi enviado ao agente, colocado no repositório,
impresso em logs ou incluído em exemplos. Ele existe apenas no `.env` local, que
está no `.gitignore`. O `.env.example` mantém o campo vazio.

## 📦 Entrega — Resumo dos Requisitos da Seção 10

Conforme o [desafio](#10-entrega), segue o resumo do que foi entregue no repositório:

| Item                                                                                       | O que contém no repositório                                                                      |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| **Nome, descrição e objetivo do projeto**                                                  | README — lines 1‑20; `docs/decisoes.md`                                                          |
| **Tecnologias utilizadas e arquitetura adotada**                                           | Stack (lines 46‑60); Arquitetura (lines 68‑106); Decisões (lines 711‑732)                        |
| **Instruções para instalação, execução local e configuração do banco**                     | Docker (lines 159‑216); Local (lines 219‑261); variáveis de ambiente (lines 289‑312)             |
| **Arquivo `.env.example` e instruções para as variáveis de ambiente, sem segredos**        | `.env.example` ( todas as variáveis documentadas com valores padrão e descrições)                |
| **Identificação da integração escolhida e explicação do fluxo de pagamentos**              | Integração Juntos Se Faz (lines 397‑551); Fluxo PIX (lines 123‑157)                              |
| **Endereço de acesso ao Swagger UI e instruções para consultar e testar a API localmente** | Swagger (lines 553‑580); `http://localhost:3000/docs`; `http://localhost:3000/openapi.json`      |
| **Instruções para executar os testes, caso existam**                                       | `npm test` (lines 582‑640); Smoke test (lines 625‑638); 140 testes automatizados em 15 arquivos  |
| **Explicação sobre o uso de inteligência artificial**                                      | Uso de IA (lines 669‑707); Ferramentas e o que foi assistido; Segredos                           |
| **Link da API hospedada**                                                                  | Não se aplica — entrega via Docker Compose local. Caso houver deploy futuro, adicionar URL aqui. |
| **Prazo de entrega**                                                                       | Até sexta‑feira, 4 de dezembro de 2026, às 23h59 (horário de Brasília).                          |

---

## 🧪 Referência Rápida: 6 Testes Essenciais (Seção 4 Mínima)

Esses são os testes mínimos que cobrem 100% dos requisitos da seção 4 do desafio. Rode no Insomnia (ou curl) com a API subida (`PAYMENT_PROVIDER=fake` + `ENABLE_SIMULATION=true`):

| #     | Endpoint                              | Método | Body / Params                                                        | Esperado | O que valida                                  |
| ----- | ------------------------------------- | ------ | -------------------------------------------------------------------- | -------- | --------------------------------------------- |
| **1** | `GET /health`                         | GET    | —                                                                    | `200`    | API viva (health check)                       |
| **2** | `GET /ready`                          | GET    | —                                                                    | `200`    | Serviço pronto (DB conectado)                 |
| **3** | `POST /api/v1/payments`               | POST   | `{ "amountInCents": 4990, "description": "texto", "method": "PIX" }` | `201`    | Cria pagamento PIX em `PENDING` com `pixCode` |
| **4** | `GET /api/v1/payments/{id}`           | GET    | —                                                                    | `200`    | Consulta pagamento + histórico de eventos     |
| **5** | `GET /api/v1/payments`                | GET    | `?status=PENDING` (opcional)                                         | `200`    | Listagem paginada com filtro opcional         |
| **6** | `POST /api/v1/payments/{id}/simulate` | POST   | `{ "outcome": "APPROVED" }`                                          | `200`    | Simulação → status `PENDING` → `APPROVED`     |

**Exemplo de fluxo rápido (curl):**

```bash
# 1. Health check
curl http://localhost:3000/health

# 2. Criar pedido
ORDER_ID=$(curl -s -X POST http://localhost:3000/api/v1/orders \
  -H 'Content-Type: application/json' \
  -d '{"customerId":"44444444-4444-4444-8444-444444444444","items":[{"productId":"11111111-1111-4111-8111-111111111111","quantity":1}]}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')

# 3. Criar pagamento PIX (use Idempotency-Key para repetição segura)
PAYMENT_ID=$(curl -s -X POST "http://localhost:3000/api/v1/orders/$ORDER_ID/payments" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: teste-manual-08' \
  -d '{"method":"PIX"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')

# 4. Simular aprovação
curl -s -X POST "http://localhost:3000/api/v1/payments/$PAYMENT_ID/simulate" \
  -H 'Content-Type: application/json' \
  -d '{"outcome":"APPROVED"}'

# 5. Confirmar pedido PAID
curl -s "http://localhost:3000/api/v1/orders/$ORDER_ID"
```

---

## 📝 Instruções para Testes Manuais (Insomnia)

Para validar o fluxo completo durante a avaliação, siga estes passos no **Insomnia**:

1. **Suba a API** com o provedor `fake` e simulação ativada:

   ```powershell
   $env:PAYMENT_PROVIDER='fake'; $env:ENABLE_SIMULATION='true'; docker compose up --build
   ```

2. **Teste 1 — Health**: `GET http://localhost:3000/health` → deve retornar `200` com `{ status: "ok", uptime }`.

3. **Teste 2 — Ready**: `GET http://localhost:3000/ready` → deve retornar `200` com `{ status: "ready", database: "up" }`.

4. **Teste 3 — Criar pagamento**: `POST http://localhost:3000/api/v1/payments`
   - Body → raw → JSON:
     ```json
     {
       "amountInCents": 4990,
       "description": "Pagamento teste",
       "method": "PIX"
     }
     ```
   - Esperado: `201` com pagamento em `PENDING` e `pixCode`.

5. **Teste 4 — Consultar pagamento**: `GET http://localhost:3000/api/v1/payments/{id}`
   - Use o `id` retornado no Teste 3.
   - Esperado: `200` com pagamento e `events` array.

6. **Teste 5 — Listar pagamentos**: `GET http://localhost:3000/api/v1/payments`
   - Opcional: `?status=PENDING` para filtrar.
   - Esperado: `200` com lista paginada.

7. **Teste 6 — Simular aprovação**: `POST http://localhost:3000/api/v1/payments/{id}/simulate`
   - Body → raw → JSON:
     ```json
     { "outcome": "APPROVED" }
     ```
   - Esperado: `200` com status `APPROVED` e evento `SIMULATION`.

8. **Teste 7 — Cancelamento (regra de negócio)**: `POST http://localhost:3000/api/v1/payments/{id}/cancel`
   - Se pagamento já estiver `APPROVED` → retorna `409` com `PAYMENT_NOT_CANCELABLE`.
   - Se pagamento estiver `PENDING` → retorna `200` com status `CANCELED`.

9. **Teste 8 — Idempotência**: Segunda chamada `POST /api/v1/payments` com mesma `Idempotency-Key`
   - Primeira chamada → `201`.
   - Segunda chamada (mesma key) → `200` com mesmo `id` e `providerPaymentId` (gateway não chamado novamente).

---

## 📡 Acessos Rápidos (enquanto a API estiver rodando)

| Recurso               | URL                                  | Observação                                      |
| --------------------- | ------------------------------------ | ----------------------------------------------- |
| **API raiz**          | `http://localhost:3000`              | Todos os endpoints começam em `/api/v1`         |
| **Swagger UI**        | `http://localhost:3000/docs`         | "Try it out" disponível para todos os endpoints |
| **OpenAPI JSON**      | `http://localhost:3000/openapi.json` | Spec válida — testada por `npm test`            |
| **Health**            | `http://localhost:3000/health`       | `200` → `{ status: "ok", uptime }`              |
| **Ready**             | `http://localhost:3000/ready`        | `200` → `{ status: "ready", database: "up" }`   |
| **Tests automáticos** | `npm test`                           | 140 testes em 15 arquivos; todos devem passar   |

[`docs/decisoes.md`](docs/decisoes.md).

---

## Decisões e trade-offs

Resumo; a justificativa completa está em [`docs/decisoes.md`](docs/decisoes.md).

| Decisão                           | Alternativa considerada       | Por que                                                                     |
| --------------------------------- | ----------------------------- | --------------------------------------------------------------------------- |
| Monolito em camadas               | Clean Architecture            | Prazo, clareza e escopo; fácil de explicar.                                 |
| Express 5                         | Fastify/Nest                  | Simples, comum no mercado e suficiente.                                     |
| Zod                               | class-validator/Joi           | Schema declarativo e integração natural com TypeScript.                     |
| Prisma 6                          | Prisma 7 / query builder      | Migrations e tipagem; a linha 6 evita a mudança para ESM e driver adapters. |
| Valores em centavos               | Decimal/float                 | Evita erro de arredondamento.                                               |
| UUID v4                           | Serial inteiro                | Não expõe sequência e facilita integração.                                  |
| Snapshot do produto no pedido     | Referenciar só o produto      | Preserva o preço e o nome históricos.                                       |
| Gateway atrás de interface        | Chamar HTTP direto no service | Permite trocar o provedor e testar sem rede.                                |
| Provedor `fake`                   | Só o staging                  | Testes e demonstração sem token, internet ou limite de requisições.         |
| Sem retry no `POST`               | Retry automático              | Evita pagamentos duplicados; o cliente usa idempotência.                    |
| API key opcional                  | JWT                           | Não há sistema de usuários; atende ao escopo sem inventar login.            |
| Banco local como fonte da verdade | Confiar no staging            | O staging não persiste pagamentos.                                          |
| Cancelamento local primeiro       | Cancelar no gateway primeiro  | O pedido não fica bloqueado por indisponibilidade do provedor.              |
| OpenAPI manual em YAML            | Geração automática            | Controle sobre exemplos, erros e descrições.                                |
| CI no GitHub Actions              | Só validação local            | Prova que instala, testa e compila fora da máquina do candidato.            |

---

## Limitações conhecidas

- **Staging não persiste:** o gateway de staging não guarda pagamentos e pode
  continuar retornando `pending`. A simulação usa o status da ação e o banco
  local é a fonte da verdade.
- **Webhook apenas simulado:** o staging não envia webhooks reais. O endpoint
  `POST /api/v1/webhooks/juntos-sefaz` existe para demonstração local, com
  `x-webhook-secret` e deduplicação por `eventId`.
- **Sem autenticação de cliente:** o cadastro de cliente existe para vincular
  pedidos e demonstrar integridade referencial. Não há login, sessão ou JWT.
- **API key opcional:** protege rotas administrativas quando configurada; sem
  `API_KEY`, a API fica aberta para facilitar a avaliação.
- **Somente PIX:** não há cartão, boleto ou outras formas de pagamento.
- **Reembolso não exposto:** a máquina de estados permite `APPROVED → REFUNDED`,
  mas não há endpoint de reembolso no MVP.
- **Sem retry no `POST` de pagamento:** decisão deliberada para evitar
  duplicidade; use `Idempotency-Key`.
- **Sem deploy/CD:** a entrega é local, via Docker Compose. Não há URL pública.
- **Limite do gateway:** o staging limita 120 requisições por minuto por IP.
- **`npm audit`:** são reportadas 4 vulnerabilidades `high` transitivas na
  cadeia de ferramentas do Prisma 6 (`@prisma/config`, `deepmerge-ts`, `effect`).
  A correção sugerida exige Prisma 7, que muda o modelo de módulos e a
  configuração do client. O risco está no tooling de desenvolvimento, não no
  runtime da API; a dependência foi fixada na linha 6 de forma consciente e deve
  ser reavaliada.
- **Evidência real:** fluxo executado em 03/12/2026 contra o staging da Juntos
  Se Faz; resultado registrado abaixo.

---

## Evidência de integração real

Quando houver token de staging no `.env` local, execute o fluxo uma vez com
`PAYMENT_PROVIDER=juntos-efaz` e registre aqui apenas dados não sensíveis:
data, endpoints usados e resultado. **Nunca** inclua o token, o header
`Authorization`, o código PIX completo ou qualquer credencial.

| Data       | Ambiente              | Operações                                                                              | Resultado                                             |
| ---------- | --------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| 03/12/2026 | staging Juntos Se Faz | `POST /payments`, `POST /payments/:id/approve`, `GET /payments/:id`, `GET /orders/:id` | Pagamento `APPROVED`, pedido `PAID`; smoke `SMOKE OK` |

---

## Estrutura do repositório

```text
.
├── .github/workflows/        # CI (GitHub Actions)
├── docker/
│   └── init.sql              # cria o banco de teste
├── docs/
│   ├── openapi.yaml          # especificação OpenAPI 3
│   └── decisoes.md           # decisões e roteiro de entrevista
├── prisma/
│   ├── schema.prisma         # modelos, enums e índices
│   ├── migrations/           # migrations versionadas
│   └── seed.ts               # seed idempotente
├── src/
│   ├── app.ts                # monta o Express
│   ├── server.ts             # sobe o servidor
│   ├── config/env.ts         # validação do ambiente com Zod
│   ├── docs/swagger.ts       # Swagger UI e /openapi.json
│   ├── integrations/         # interface e adapters do gateway
│   ├── modules/              # products, customers, orders, payments
│   └── shared/               # erros, HTTP, logger, dinheiro, Prisma
├── tests/
│   ├── unit/                 # regras puras e adapters
│   └── integration/          # rotas, banco e fluxos completos
├── .env.example
├── docker-compose.yml
├── Dockerfile
└── package.json
```

---

## Licença

Projeto privado, sem licença de uso (`UNLICENSED`), desenvolvido para avaliação
técnica.
