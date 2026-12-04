# Aurora Digital API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir uma API de loja de produtos digitais com pedidos e pagamentos PIX integrados ao staging da Juntos Se Faz, persistência em PostgreSQL, Swagger e execução via Docker Compose.

**Architecture:** Monolito em camadas (`routes → controllers → services → repositories`) com Prisma, validação Zod e um adapter `PaymentGateway` para isolar o provedor. O PostgreSQL é a fonte da verdade; o gateway apenas simula o processamento.

**Tech Stack:** Node.js 22, TypeScript strict, Express 5, Prisma ORM, PostgreSQL 16, Zod, Pino, Vitest, Supertest, Swagger UI/OpenAPI 3, Docker e GitHub Actions.

**Spec:** `prd.md`

## Global Constraints

- Node.js 22; TypeScript com `strict: true`.
- Express 5; todas as rotas de negócio sob `/api/v1`.
- Valores monetários sempre em centavos (`Int`), nunca `float`.
- IDs UUID; datas em ISO 8601 UTC.
- PostgreSQL 16; migrations versionadas com Prisma.
- `docker compose up --build` deve subir banco + API + migrations + seed.
- Swagger UI em `/docs`; OpenAPI em `/openapi.json`.
- `PAYMENT_PROVIDER` aceita `juntos-efaz` (padrão) ou `fake`.
- `ENABLE_SIMULATION=true` no Compose de desenvolvimento; simulação desabilitada por padrão no código.
- `API_KEY` vazia por padrão; quando definida, protege rotas administrativas e de simulação.
- `JUNTOS_EFAZ_TOKEN` é opcional no boot; sem token, criação de pagamento retorna `503 PAYMENT_PROVIDER_NOT_CONFIGURED`.
- Nenhum segredo em código, log, Swagger, commit ou resposta HTTP.
- Testes não dependem de internet nem do token real; usam `PAYMENT_PROVIDER=fake`.
- Commits pequenos em Conventional Commits; um commit por tarefa.
- Toda resposta de erro segue `{ "error": { "code", "message", "details?", "requestId" } }`.
- O CI deve rodar lint, typecheck, testes, build e `docker compose config`.
- Código e nomes em inglês; mensagens de erro e documentação para o usuário em português.

## Review Focus

Os cinco pontos abaixo são os mais prováveis de quebrar o uso real. Cada um tem teste na tarefa indicada.

1. **Duplicidade de pagamento** (duplo clique ou retry com a mesma `Idempotency-Key`) — deve devolver o mesmo pagamento e chamar o gateway uma única vez. Teste na Task 8.
2. **Timeout ou 5xx do gateway** — não pode marcar pedido como pago nem deixar pagamento local órfão; deve retornar `502`. Teste nas Tasks 7 e 8.
3. **Duas tentativas simultâneas de pagamento pendente** — a restrição de banco e o tratamento de conflito devem impedir dois `PENDING` para o mesmo pedido. Teste na Task 8.
4. **Mudança de preço do produto depois do pedido** — o pedido deve manter o snapshot do preço e o pagamento deve usar o total do pedido, não o preço atual. Teste na Task 6.
5. **Cancelamento com pagamento pendente e aprovação tardia** — o cancelamento deve cancelar pedido e pagamento localmente, e uma sincronização posterior não pode transformar pedido cancelado em pago. Teste na Task 9.

---

## File Structure

```text
.
├─ .env.example
├─ .gitignore
├─ .dockerignore
├─ Dockerfile
├─ docker-compose.yml
├─ docker/
│  └─ init.sql
├─ package.json
├─ tsconfig.json
├─ tsconfig.build.json
├─ eslint.config.js
├─ vitest.config.ts
├─ docs/
│  ├─ decisoes.md
│  └─ openapi.yaml
├─ prisma/
│  ├─ schema.prisma
│  ├─ seed.ts
│  └─ migrations/
├─ scripts/
│  └─ smoke.mjs
├─ src/
│  ├─ app.ts
│  ├─ server.ts
│  ├─ config/
│  │  └─ env.ts
│  ├─ docs/
│  │  └─ swagger.ts
│  ├─ integrations/
│  │  ├─ payment-gateway.ts
│  │  ├─ juntos-efaz.gateway.ts
│  │  ├─ fake-payment.gateway.ts
│  │  └─ payment-gateway.factory.ts
│  ├─ modules/
│  │  ├─ products/
│  │  │  ├─ product.schemas.ts
│  │  │  ├─ product.repository.ts
│  │  │  ├─ product.service.ts
│  │  │  ├─ product.controller.ts
│  │  │  └─ product.routes.ts
│  │  ├─ customers/
│  │  │  └─ ... (mesma estrutura)
│  │  ├─ orders/
│  │  │  └─ ... (mesma estrutura)
│  │  └─ payments/
│  │     ├─ payment.schemas.ts
│  │     ├─ payment.repository.ts
│  │     ├─ payment-state-machine.ts
│  │     ├─ payment.service.ts
│  │     ├─ payment.controller.ts
│  │     └─ payment.routes.ts
│  └─ shared/
│     ├─ errors/
│     │  ├─ app-error.ts
│     │  └─ error-handler.ts
│     ├─ http/
│     │  ├─ async-handler.ts
│     │  ├─ validate.ts
│     │  ├─ pagination.ts
│     │  └─ api-key.ts
│     ├─ logger.ts
│     ├─ money.ts
│     └─ prisma.ts
└─ tests/
   ├─ setup.ts
   ├─ global-setup.ts
   ├─ helpers/
   │  └─ db.ts
   ├─ unit/
   └─ integration/
```

Responsabilidades:

- `modules/*`: cada módulo tem schema Zod, repositório Prisma, serviço, controller e rotas. O controller não contém regra de negócio.
- `integrations/*`: contrato do provedor, adapter HTTP real, fake em memória e factory por env.
- `shared/*`: erros, paginação, validação, logger, dinheiro, Prisma singleton e API key.
- `docs/openapi.yaml`: especificação manual, rica em exemplos, servida pelo Swagger UI.
- `tests/*`: unitários e integração com banco de teste; nenhum teste chama a internet.

---

### Task 1: Bootstrap, ambiente e health check

**Files:**
- Create: `package.json`, `tsconfig.json`, `tsconfig.build.json`, `eslint.config.js`, `vitest.config.ts`, `.gitignore`, `.env.example`
- Create: `src/config/env.ts`, `src/shared/logger.ts`, `src/app.ts`, `src/server.ts`
- Test: `tests/integration/health.test.ts`, `tests/unit/env.test.ts`

**Interfaces:**
- Produces: `createApp(): Express`, `env` tipado, `logger`.
- Produces: `GET /health → 200 { status: "ok", uptime: number }`.

- [ ] **Step 1: Inicializar git, o mínimo de teste e escrever o teste que falha**

```bash
git init
npm init -y
npm install -D vitest supertest @types/supertest
```

Adicionar o script `"test": "vitest run"` ao `package.json` e criar
`tests/integration/health.test.ts`:

```ts
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';

describe('GET /health', () => {
  it('returns ok and uptime', async () => {
    const response = await request(createApp()).get('/health');
    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(typeof response.body.uptime).toBe('number');
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -- tests/integration/health.test.ts`  
Expected: FAIL porque `src/app.ts` ainda não existe.

- [ ] **Step 3: Criar o projeto e implementar o mínimo**

Instalar dependências:

```bash
npm init -y
npm install express zod pino pino-http dotenv helmet cors express-rate-limit @prisma/client prisma swagger-ui-express yaml
npm install -D typescript tsx vitest supertest @types/express @types/node @types/supertest @types/swagger-ui-express @types/cors eslint typescript-eslint @apidevtools/swagger-parser
```

Scripts esperados no `package.json`:

```json
{
  "scripts": {
    "dev": "tsx watch src/server.ts",
    "build": "tsc -p tsconfig.build.json",
    "start": "node dist/src/server.js",
    "lint": "eslint .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "prisma:generate": "prisma generate",
    "prisma:migrate": "prisma migrate dev",
    "seed": "tsx prisma/seed.ts"
  }
}
```

`src/config/env.ts` deve validar com Zod e exportar:

```ts
export const env = {
  NODE_ENV: 'development' | 'test' | 'production',
  PORT: number,
  DATABASE_URL: string,
  PAYMENT_PROVIDER: 'juntos-efaz' | 'fake',
  JUNTOS_EFAZ_BASE_URL: string,
  JUNTOS_EFAZ_TOKEN: string,
  JUNTOS_EFAZ_TIMEOUT_MS: number,
  ENABLE_SIMULATION: boolean,
  API_KEY: string,
  CORS_ORIGIN: string,
  LOG_LEVEL: string,
  RATE_LIMIT_WINDOW_MS: number,
  RATE_LIMIT_MAX: number,
};
```

Defaults: `PORT=3000`, `PAYMENT_PROVIDER=juntos-efaz`, `ENABLE_SIMULATION=false`, `API_KEY=""`, `CORS_ORIGIN=*`, `LOG_LEVEL=info`, `RATE_LIMIT_WINDOW_MS=60000`, `RATE_LIMIT_MAX=120`.

`createApp()` monta JSON, request id, logger HTTP e `GET /health`. `server.ts` escuta `env.PORT`.

- [ ] **Step 4: Rodar testes e qualidade**

Run:

```bash
npm test -- tests/integration/health.test.ts
npm run typecheck
npm run lint
```

Expected: todos passam.

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "chore: bootstrap node typescript project"
```

---

### Task 2: PostgreSQL, Prisma, Docker e seed

**Files:**
- Create: `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `docker/init.sql`
- Create: `prisma/schema.prisma`, `prisma/seed.ts`, `src/shared/prisma.ts`
- Create: `tests/global-setup.ts`, `tests/setup.ts`, `tests/helpers/db.ts`, `tests/integration/db.test.ts`
- Modify: `.env.example`, `vitest.config.ts`

**Interfaces:**
- Produces: `prisma` singleton (`PrismaClient`).
- Produces: modelos `Customer`, `Product`, `Order`, `OrderItem`, `Payment`, `PaymentEvent`.
- Produces: `resetDatabase(): Promise<void>` para testes.

- [ ] **Step 1: Escrever o teste que falha**

`tests/integration/db.test.ts` deve afirmar que o banco conecta e que o seed cria três produtos ativos:

```ts
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/shared/prisma';

describe('database', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  it('has seeded products', async () => {
    const products = await prisma.product.findMany();
    expect(products.length).toBeGreaterThanOrEqual(3);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -- tests/integration/db.test.ts`  
Expected: FAIL porque o schema/migrations ainda não existem.

- [ ] **Step 3: Criar schema, Compose e seed**

`prisma/schema.prisma` deve conter os modelos e enums do PRD, com:

- `Customer.email @unique`.
- `Product.active` default `true`.
- `Order.status` default `PENDING_PAYMENT`.
- `OrderItem` com `productName` e `unitPriceInCents` (snapshot).
- `Payment` com `@@unique([orderId, idempotencyKey])`.
- `PaymentEvent` com `fromStatus?`, `toStatus`, `source`, `metadata Json?`.
- Índices em `Order.customerId`, `Order.status`, `Payment.orderId`, `Payment.status`, `Payment.providerPaymentId`.

Após `npx prisma migrate dev --name init`, editar a migration gerada para adicionar a restrição que garante **um único pagamento PENDING por pedido**:

```sql
CREATE UNIQUE INDEX "Payment_orderId_pending_unique"
ON "Payment"("orderId")
WHERE "status" = 'PENDING';
```

`prisma/seed.ts` usa UUIDs fixos e `upsert` para ser idempotente. Seed mínimo:

- E-book de Node.js — 4990 centavos.
- Template de API — 4990 centavos.
- Curso de TypeScript — 9990 centavos.
- Cliente demo `cliente@aurora.dev`.

`docker/init.sql` cria o banco de teste:

```sql
CREATE DATABASE aurora_test;
```

`docker-compose.yml` deve ter:

- `db`: `postgres:16-alpine`, volume nomeado, healthcheck `pg_isready`, porta `5432`, `docker/init.sql` montado em `/docker-entrypoint-initdb.d/`.
- `api`: build local, porta `3000`, `env_file: .env`, `DATABASE_URL` apontando para `db`, `depends_on` com `condition: service_healthy`, healthcheck via `node -e "fetch('http://localhost:3000/health')..."`.
- Comando da API: `npx prisma migrate deploy && node dist/prisma/seed.js && node dist/src/server.js`.

`Dockerfile` multi-stage:

1. `node:22-alpine` para dependências.
2. build com `npx prisma generate && npm run build`.
3. runtime com `apk add --no-cache openssl`, `npm ci --omit=dev`, `npx prisma generate`, cópia de `dist`, `prisma`, `docs`, `package.json`.

`tsconfig.build.json` inclui `src/**/*.ts` e `prisma/seed.ts`, com `rootDir: "."` e `outDir: "dist"`.

`tests/global-setup.ts` roda `npx prisma migrate deploy` usando `TEST_DATABASE_URL`. `tests/setup.ts` define `NODE_ENV=test`, `PAYMENT_PROVIDER=fake`, `ENABLE_SIMULATION=true`, `API_KEY=""` e `DATABASE_URL` de teste antes de importar a aplicação.

`tests/helpers/db.ts`:

```ts
export async function resetDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "PaymentEvent", "Payment", "OrderItem", "Order", "Product", "Customer" RESTART IDENTITY CASCADE'
  );
}
```

`vitest.config.ts` usa `setupFiles`, `globalSetup`, `fileParallelism: false` e `testTimeout: 15000`.

- [ ] **Step 4: Subir banco, aplicar migrations, rodar seed e testes**

```bash
docker compose up db -d
npx prisma migrate deploy
npm run seed
npm test -- tests/integration/db.test.ts
docker compose config
```

Expected: banco saudável, migrations aplicadas, seed com 3+ produtos e teste passando.

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "chore: add docker compose and database"
```

---

### Task 3: Fundação HTTP, erros e paginação

**Files:**
- Create: `src/shared/errors/app-error.ts`, `src/shared/errors/error-handler.ts`
- Create: `src/shared/http/async-handler.ts`, `src/shared/http/validate.ts`, `src/shared/http/pagination.ts`
- Modify: `src/app.ts`
- Test: `tests/integration/errors.test.ts`, `tests/unit/pagination.test.ts`, `tests/unit/money.test.ts`

**Interfaces:**
- Produces: `class AppError extends Error { statusCode: number; code: string; details?: unknown }`.
- Produces: `asyncHandler(handler)`.
- Produces: `validate({ body?, query?, params? })` middleware.
- Produces: `paginationSchema`, `pageMeta(total, page, pageSize)`.
- Produces: `centsToAmount(cents: number): number` e `calculateTotal(items)`.

- [ ] **Step 1: Escrever os testes que falham**

Casos:

- `GET /api/v1/nao-existe` → `404`, body `error.code = NOT_FOUND`, `error.requestId` string.
- `POST /api/v1/products` com JSON inválido (usar `.send('{')`) → `400`, `error.code = INVALID_JSON`.
- Validação Zod com `priceInCents: 0` → `400`, `error.code = VALIDATION_ERROR`, `details` contém `priceInCents`.
- `pageMeta(45, 2, 20)` → `{ page: 2, pageSize: 20, total: 45, totalPages: 3 }`.
- `centsToAmount(4990)` → `49.9`.
- `calculateTotal([{ unitPriceInCents: 4990, quantity: 2 }])` → `9980`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -- tests/unit/pagination.test.ts tests/unit/money.test.ts tests/integration/errors.test.ts`  
Expected: FAIL pela ausência dos módulos.

- [ ] **Step 3: Implementar**

- `AppError` com `statusCode`, `code`, `message`, `details`.
- `error-handler`: trata `AppError`, `ZodError`, `SyntaxError` de JSON, `Prisma.PrismaClientKnownRequestError` e erro desconhecido; sempre inclui `requestId`; não expõe stack em produção.
- `validate`: substitui `req.body`, `req.query` e `req.params` pelos dados parseados; em erro, lança `ZodError`.
- `paginationSchema`: `page` default 1, `pageSize` default 20, máximo 100.
- `money.ts`: funções puras, sem arredondamento oculto.

- [ ] **Step 4: Rodar e ver passar**

Run:

```bash
npm test -- tests/unit/pagination.test.ts tests/unit/money.test.ts tests/integration/errors.test.ts
npm run typecheck
npm run lint
```

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "feat: add http foundation and error handling"
```

---

### Task 4: Cadastro e consulta de produtos

**Files:**
- Create: `src/modules/products/product.schemas.ts`, `product.repository.ts`, `product.service.ts`, `product.controller.ts`, `product.routes.ts`
- Modify: `src/app.ts`
- Test: `tests/integration/products.test.ts`

**Interfaces:**
- Consumes: `prisma`, `AppError`, `validate`, `paginationSchema`.
- Produces: `productRoutes: Router` montado em `/api/v1/products`.
- `POST /api/v1/products` body: `{ name, description?, priceInCents }`.
- `PATCH /api/v1/products/:id` body parcial: `{ name?, description?, priceInCents?, active? }`.

- [ ] **Step 1: Escrever os testes que falham**

Casos:

- Criar produto válido → `201`, `id` UUID, `priceInCents=4990`, `active=true`.
- `priceInCents=0` → `400 VALIDATION_ERROR`.
- `name` com 1 caractere → `400`.
- `GET /api/v1/products?active=true` → `200`, `data` array, `meta.total` número.
- `GET /api/v1/products/:id` inexistente → `404 PRODUCT_NOT_FOUND`.
- `PATCH /api/v1/products/:id` `{ active: false }` → `200`, `active=false`.
- Produto inativo não aparece em `GET /api/v1/products?active=true`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -- tests/integration/products.test.ts`  
Expected: FAIL porque as rotas não existem.

- [ ] **Step 3: Implementar**

- Schema Zod: `name` 2–120, `description` até 1000, `priceInCents` inteiro positivo.
- Repositório: `create`, `findById`, `findMany({ active?, search?, page, pageSize })`, `update`.
- Serviço: valida existência no update; aplica regra de negócio.
- Controller: converte entrada em resposta; sem Prisma.
- Rotas: `POST /`, `GET /`, `GET /:id`, `PATCH /:id`.
- Busca `search` usa `contains` com `mode: "insensitive"` em `name` e `description`.
- Não implementar `DELETE`; desativação via `PATCH`.

- [ ] **Step 4: Rodar e ver passar**

Run:

```bash
npm test -- tests/integration/products.test.ts
npm run typecheck
npm run lint
```

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "feat: add product registration and listing"
```

---

### Task 5: Cadastro e consulta de clientes

**Files:**
- Create: `src/modules/customers/customer.schemas.ts`, `customer.repository.ts`, `customer.service.ts`, `customer.controller.ts`, `customer.routes.ts`
- Modify: `src/app.ts`
- Test: `tests/integration/customers.test.ts`

**Interfaces:**
- Produces: `customerRoutes` montado em `/api/v1/customers`.
- `POST /api/v1/customers` body: `{ name, email }`.
- `GET /api/v1/customers` e `GET /api/v1/customers/:id`.

- [ ] **Step 1: Escrever os testes que falham**

Casos:

- Criar cliente válido → `201`, `email` normalizado para minúsculas.
- E-mail duplicado → `409 CUSTOMER_EMAIL_CONFLICT`.
- E-mail inválido → `400 VALIDATION_ERROR`.
- `GET /api/v1/customers/:id` inexistente → `404 CUSTOMER_NOT_FOUND`.
- Listagem paginada → `200`, `meta`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -- tests/integration/customers.test.ts`  
Expected: FAIL.

- [ ] **Step 3: Implementar**

- Schema: `name` 2–120; `email` válido, até 254, `toLowerCase()`.
- Repositório: `create`, `findById`, `findByEmail`, `findMany`.
- Serviço: trata `P2002` de e-mail como `409 CUSTOMER_EMAIL_CONFLICT`.
- Controller e rotas.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm test -- tests/integration/customers.test.ts`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "feat: add customer registration"
```

---

### Task 6: Pedidos com total no servidor e snapshot de preço

**Files:**
- Create: `src/modules/orders/order.schemas.ts`, `order.repository.ts`, `order.service.ts`, `order.controller.ts`, `order.routes.ts`
- Modify: `src/app.ts`
- Test: `tests/integration/orders.test.ts`

**Interfaces:**
- Produces: `orderRoutes` montado em `/api/v1/orders`.
- `POST /api/v1/orders` body: `{ customerId, items: [{ productId, quantity }] }`.
- `GET /api/v1/orders`, `GET /api/v1/orders/:id`.
- `POST /api/v1/orders/:id/cancel` será adicionado na Task 9.

- [ ] **Step 1: Escrever os testes que falham**

Casos:

- Criar pedido com 2 produtos → `201`, `totalInCents` igual à soma, `status=PENDING_PAYMENT`, itens com `productName` e `unitPriceInCents`.
- Cliente inexistente → `404 CUSTOMER_NOT_FOUND`.
- Produto inexistente → `404 PRODUCT_NOT_FOUND`.
- Produto inativo → `422 PRODUCT_INACTIVE`.
- `items: []` → `400 VALIDATION_ERROR`.
- `quantity: 0` → `400`.
- Produto repetido no payload → quantidades somadas em um único item.
- **Snapshot:** criar pedido, atualizar o preço do produto, buscar o pedido e verificar que o total e o `unitPriceInCents` não mudaram.
- Listar com `status` e `customerId` → `200`, filtros aplicados.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -- tests/integration/orders.test.ts`  
Expected: FAIL.

- [ ] **Step 3: Implementar**

- Schema: `items` min 1, max 20; `quantity` 1–99; `customerId` UUID.
- Serviço:
  1. Buscar cliente; 404 se não existir.
  2. Buscar produtos por IDs; 404 se algum faltar.
  3. Rejeitar inativos com 422.
  4. Agrupar itens repetidos somando quantidades.
  5. Calcular total com `calculateTotal`.
  6. Criar pedido com `OrderItem` snapshots em uma transação.
- Repositório: `createWithItems`, `findByIdWithDetails`, `findMany`.
- `GET /orders/:id` inclui `customer`, `items` e `payments`.
- Sem atualização de itens depois da criação.

- [ ] **Step 4: Rodar e ver passar**

Run:

```bash
npm test -- tests/integration/orders.test.ts
npm run typecheck
npm run lint
```

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "feat: add order creation with server-side totals"
```

---

### Task 7: Adapter do gateway Juntos Se Faz

**Files:**
- Create: `src/integrations/payment-gateway.ts`, `juntos-efaz.gateway.ts`, `fake-payment.gateway.ts`, `payment-gateway.factory.ts`
- Test: `tests/unit/juntos-efaz.gateway.test.ts`, `tests/unit/fake-payment.gateway.test.ts`

**Interfaces:**
- Produces:

```ts
export type ProviderPaymentStatus =
  | 'pending' | 'approved' | 'declined' | 'failed'
  | 'cancelled' | 'canceled' | 'refunded' | string;

export interface CreatePaymentInput {
  amountInCents: number;
  currency: 'BRL';
  reference: string;
  method: 'pix';
  description: string;
}

export interface ProviderPayment {
  id: string;
  status: ProviderPaymentStatus;
  pixCode?: string;
  raw: unknown;
}

export interface PaymentGateway {
  createPayment(input: CreatePaymentInput): Promise<ProviderPayment>;
  getPayment(providerPaymentId: string): Promise<ProviderPayment>;
  approvePayment(providerPaymentId: string): Promise<ProviderPayment>;
  declinePayment(providerPaymentId: string): Promise<ProviderPayment>;
  cancelPayment(providerPaymentId: string): Promise<ProviderPayment>;
}
```

- Produces: `PaymentProviderError` com `code: string` e `httpStatus: number`.
- Produces: `createPaymentGateway(env): PaymentGateway`.

- [ ] **Step 1: Escrever os testes que falham**

Com `fetchImpl` injetado, verificar:

- `createPayment` chama `POST {baseUrl}/payments` com `Authorization: Bearer token`, `Content-Type: application/json` e body `{ amount: 49.9, currency: "BRL", reference, method: "pix", description }`.
- Resposta com `{ id, status: "pending", pix_code }` vira `ProviderPayment` com `pixCode`.
- Timeout/abort → `PaymentProviderError` com `code=PAYMENT_PROVIDER_UNAVAILABLE`.
- HTTP `401` → `PAYMENT_PROVIDER_AUTH_ERROR`.
- HTTP `422` → `PAYMENT_PROVIDER_REJECTED`.
- HTTP `429` → `PAYMENT_PROVIDER_RATE_LIMITED`.
- HTTP `500` → `PAYMENT_PROVIDER_ERROR`.
- JSON sem `id` ou sem `status` → `PAYMENT_PROVIDER_INVALID_RESPONSE`.
- `approvePayment`, `declinePayment`, `cancelPayment` chamam `POST /payments/:id/approve|decline|cancel` e leem o status retornado.
- `FakePaymentGateway` cria IDs `fake_1`, `fake_2`; `approvePayment` muda o status para `approved`; `setStatus(id, status)` existe para testes.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -- tests/unit/juntos-efaz.gateway.test.ts tests/unit/fake-payment.gateway.test.ts`  
Expected: FAIL.

- [ ] **Step 3: Implementar**

- `JuntosEfazGateway` recebe `{ baseUrl, token, timeoutMs, fetchImpl? }`.
- Usar `AbortController` com timeout.
- Não logar token nem corpo com segredo.
- `mapProviderResponse` valida `id` e `status`; `pix_code` vira `pixCode`.
- `mapProviderStatus` mapeia para o enum local; status desconhecido retorna `undefined` e é tratado pelo serviço.
- `FakePaymentGateway` em memória, determinístico, sem rede.
- Factory: `PAYMENT_PROVIDER=fake` retorna fake; `juntos-efaz` exige token não vazio, senão o gateway lança `503 PAYMENT_PROVIDER_NOT_CONFIGURED` na primeira chamada (a API deve subir mesmo sem token).

- [ ] **Step 4: Rodar e ver passar**

Run:

```bash
npm test -- tests/unit/juntos-efaz.gateway.test.ts tests/unit/fake-payment.gateway.test.ts
npm run typecheck
```

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "feat: integrate juntos se faz sandbox gateway"
```

---

### Task 8: Criação de pagamento PIX com idempotência

**Files:**
- Create: `src/modules/payments/payment-state-machine.ts`, `payment.repository.ts`, `payment.service.ts`, `payment.controller.ts`, `payment.routes.ts`, `payment.schemas.ts`
- Modify: `src/app.ts`
- Test: `tests/unit/payment-state-machine.test.ts`, `tests/integration/payments.test.ts`

**Interfaces:**
- Consumes: `PaymentGateway`, `orderRepository`, `prisma`.
- Produces: `paymentRoutes` montado em `/api/v1`.
- `POST /api/v1/orders/:id/payments` body `{ method: "PIX" }`, header opcional `Idempotency-Key`.
- `GET /api/v1/payments/:id`, `GET /api/v1/payments`.

- [ ] **Step 1: Escrever os testes que falham**

Unitários:

- `canTransition("PENDING", "APPROVED")` → `true`.
- `canTransition("APPROVED", "PENDING")` → `false`.
- `canTransition("PENDING", "DECLINED")` → `true`.

Integração:

- Criar pagamento para pedido pendente → `201`, `status=PENDING`, `pixCode` definido, `providerPaymentId` definido, `amountInCents` igual ao total do pedido.
- Criar segundo pagamento com o primeiro PENDING → `409 PAYMENT_ALREADY_PENDING`.
- Duas requisições com a mesma `Idempotency-Key` → mesmo `id`, e o fake recebe apenas uma criação.
- **Concorrência:** `Promise.all` de duas requisições com a mesma chave → mesmo `id`; a restrição unique garante uma linha.
- Pedido inexistente → `404 ORDER_NOT_FOUND`.
- Pedido `PAID` ou `CANCELED` → `409 ORDER_NOT_PAYABLE`.
- Gateway com timeout → `502 PAYMENT_PROVIDER_UNAVAILABLE`, e nenhum pagamento é persistido.
- `GET /api/v1/payments/:id` inexistente → `404 PAYMENT_NOT_FOUND`.
- Listagem com `status` e `orderId` → `200`.

- [ ] **Step 2: Rodar e ver falhar**

Run:

```bash
npm test -- tests/unit/payment-state-machine.test.ts tests/integration/payments.test.ts
```

Expected: FAIL.

- [ ] **Step 3: Implementar**

- `canTransition(from, to)` e `assertTransition` com matriz do PRD.
- `PaymentRepository`:
  - `findPendingByOrder(orderId)`
  - `findByIdempotencyKey(orderId, key)`
  - `findById(id)` com eventos
  - `findMany(filters)`
  - `createWithEvent(data)` em transação
  - `updateStatusWithEvent(...)` em transação
- `PaymentService.createForOrder(orderId, input, idempotencyKey)`:
  1. Buscar pedido com pagamentos.
  2. 404 se não existir; 409 se status não for `PENDING_PAYMENT`.
  3. Se `idempotencyKey` existir, buscar pagamento correspondente e retornar.
  4. Se existir PENDING, retornar 409 com `paymentId`.
  5. Gerar `paymentId` UUID local antes da chamada.
  6. Chamar `gateway.createPayment` com `reference=paymentId`, valor do pedido, `method: "pix"`.
  7. Persistir pagamento + evento `fromStatus=null`, `toStatus=PENDING`, `source=API`.
  8. Em `P2002` por `idempotencyKey` ou índice pendente, buscar o pagamento existente e retornar/409.
- Controller responde `201`.
- Não persistir pagamento se o gateway falhar.

- [ ] **Step 4: Rodar e ver passar**

Run:

```bash
npm test -- tests/unit/payment-state-machine.test.ts tests/integration/payments.test.ts
npm run typecheck
npm run lint
```

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "feat: add pix payment creation"
```

---

### Task 9: Sincronização, simulação e cancelamento

**Files:**
- Modify: `src/modules/payments/payment.service.ts`, `payment.controller.ts`, `payment.routes.ts`
- Modify: `src/modules/orders/order.service.ts`, `order.controller.ts`, `order.routes.ts`
- Modify: `src/app.ts`
- Test: `tests/integration/payment-status.test.ts`, `tests/integration/order-cancel.test.ts`

**Interfaces:**
- Produces: `POST /api/v1/payments/:id/sync`.
- Produces: `POST /api/v1/payments/:id/simulate` body `{ outcome: "APPROVED" | "DECLINED" | "CANCELED" }`.
- Produces: `POST /api/v1/orders/:id/cancel`.

- [ ] **Step 1: Escrever os testes que falham**

Sync:

- Pagamento PENDING + gateway ainda pending → `200`, status local `PENDING`, `lastSyncedAt` atualizado.
- Gateway approved → pagamento `APPROVED`, pedido `PAID`, evento `source=GATEWAY`.
- Gateway declined → pagamento `DECLINED`, pedido continua `PENDING_PAYMENT`.
- Status desconhecido → `200`, status local inalterado, sem evento duplicado.
- Pagamento inexistente → `404`.

Simulação:

- `ENABLE_SIMULATION=true` + `APPROVED` → pagamento `APPROVED`, pedido `PAID`.
- `DECLINED` → pagamento `DECLINED`, pedido `PENDING_PAYMENT`.
- `ENABLE_SIMULATION=false` → `403 SIMULATION_DISABLED`.
- `outcome` inválido → `400`.

Cancelamento:

- Pedido `PENDING_PAYMENT` sem pagamento → `200`, pedido `CANCELED`.
- Pedido com pagamento PENDING → pedido `CANCELED`, pagamento `CANCELED`, evento `source=API`.
- Fake gateway configurado para falhar no cancel → pedido/pagamento continuam `CANCELED` localmente; resposta `200`.
- Pedido `PAID` → `409 ORDER_NOT_CANCELABLE`.
- **Aprovação tardia:** depois de cancelar, forçar o gateway para `approved` e chamar sync → `409 ORDER_CANCELED`; pedido continua `CANCELED` e pagamento não muda.

- [ ] **Step 2: Rodar e ver falhar**

Run:

```bash
npm test -- tests/integration/payment-status.test.ts tests/integration/order-cancel.test.ts
```

Expected: FAIL.

- [ ] **Step 3: Implementar**

- `sync`: buscar pagamento; se não tiver `providerPaymentId`, 409; chamar `gateway.getPayment`; mapear status; se igual, atualizar `lastSyncedAt` e retornar; se diferente, validar transição e atualizar em transação.
- Se o pedido estiver `CANCELED`, retornar `409 ORDER_CANCELED` antes de alterar.
- Se o pagamento virar `APPROVED`, atualizar pedido para `PAID` na mesma transação.
- `simulate`: validar env; chamar ação correspondente; usar o status da resposta da ação; aplicar a mesma lógica de transição do sync.
- `cancel` do pedido: transação marca pedido e pagamento pendente como `CANCELED`; depois do commit, chamar `gateway.cancelPayment` em `try/catch`; falha apenas loga.
- Eventos com `source=SIMULATION` para simulação.

- [ ] **Step 4: Rodar e ver passar**

Run:

```bash
npm test -- tests/integration/payment-status.test.ts tests/integration/order-cancel.test.ts
npm run typecheck
npm run lint
```

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "feat: add payment status sync and simulation"
```

---

### Task 10: Swagger/OpenAPI

**Files:**
- Create: `docs/openapi.yaml`, `src/docs/swagger.ts`
- Modify: `src/app.ts`
- Test: `tests/integration/docs.test.ts`

**Interfaces:**
- Produces: `GET /docs` com Swagger UI.
- Produces: `GET /openapi.json` com a especificação parseada.

- [ ] **Step 1: Escrever o teste que falha**

```ts
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import SwaggerParser from '@apidevtools/swagger-parser';
import { createApp } from '../../src/app';

describe('openapi', () => {
  it('serves a valid spec with the core paths', async () => {
    const response = await request(createApp()).get('/openapi.json');
    expect(response.status).toBe(200);
    expect(response.body.openapi).toMatch(/^3\./);
    expect(response.body.paths['/api/v1/orders/{id}/payments']).toBeDefined();
    await expect(SwaggerParser.validate(response.body)).resolves.toBeDefined();
  });

  it('serves Swagger UI', async () => {
    const response = await request(createApp()).get('/docs/');
    expect(response.status).toBe(200);
    expect(response.text).toContain('swagger');
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -- tests/integration/docs.test.ts`  
Expected: FAIL.

- [ ] **Step 3: Implementar OpenAPI**

`docs/openapi.yaml` deve documentar:

- `GET /health`, `GET /ready`.
- Produtos: `POST /api/v1/products`, `GET /api/v1/products`, `GET /api/v1/products/{id}`, `PATCH /api/v1/products/{id}`.
- Clientes: `POST /api/v1/customers`, `GET /api/v1/customers`, `GET /api/v1/customers/{id}`.
- Pedidos: `POST /api/v1/orders`, `GET /api/v1/orders`, `GET /api/v1/orders/{id}`, `POST /api/v1/orders/{id}/cancel`.
- Pagamentos: `POST /api/v1/orders/{id}/payments`, `GET /api/v1/payments`, `GET /api/v1/payments/{id}`, `POST /api/v1/payments/{id}/sync`, `POST /api/v1/payments/{id}/simulate`.
- Segurança `ApiKeyAuth` (`x-api-key`) nas rotas administrativas.
- Schemas `Error`, `Product`, `Customer`, `Order`, `OrderItem`, `Payment`, `PaymentEvent`.
- Exemplos de request/response e todos os códigos HTTP relevantes.
- Descrição do fluxo PIX e da simulação.

`src/docs/swagger.ts` lê `docs/openapi.yaml` com `yaml`, serve em `/openapi.json` e monta `swaggerUi.serve` + `swaggerUi.setup` em `/docs`.

- [ ] **Step 4: Rodar e ver passar**

Run:

```bash
npm test -- tests/integration/docs.test.ts
npm run typecheck
```

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "docs: add swagger openapi documentation"
```

---

### Task 11: README, arquitetura e roteiro de entrevista

**Files:**
- Create: `README.md`, `docs/decisoes.md`
- Modify: `.env.example`

**Interfaces:**
- Nenhuma interface de código; documentação de entrega.

- [ ] **Step 1: Escrever o README**

Seções obrigatórias:

- Nome, descrição e objetivo.
- Tecnologias e arquitetura (com diagrama Mermaid).
- Como executar com Docker (`docker compose up --build`).
- Como executar localmente.
- `.env.example` e tabela de variáveis.
- Integração Juntos Se Faz: URL, autenticação, fluxo PIX, simulação.
- Swagger: URL local e como testar.
- Testes: comando, banco de teste, fake provider.
- CI: o que roda e badge.
- Uso de IA: ferramentas, etapas, o que foi assistido, como foi revisado/testado.
- Limitações e decisões.
- Link da API hospedada, se existir.
- Evidência da chamada real ao staging, quando houver token, sem segredo.

`docs/decisoes.md` deve conter a tabela do PRD (decisão, alternativa, motivo) e uma explicação curta de cada fluxo para a entrevista.

- [ ] **Step 2: Verificar documentação**

Run:

```bash
grep -n "docker compose up" README.md
grep -n "Swagger" README.md
grep -n "uso de IA" README.md
```

Expected: todas as seções encontradas.

- [ ] **Step 3: Commit**

```bash
git add README.md docs/decisoes.md .env.example
git commit -m "docs: add setup readme and architecture notes"
```

---

### Task 12: Segurança, API key e rate limit

**Files:**
- Create: `src/shared/http/api-key.ts`
- Modify: `src/app.ts`, `src/modules/products/product.routes.ts`, `src/modules/payments/payment.routes.ts`
- Test: `tests/integration/security.test.ts`

**Interfaces:**
- Produces: `apiKeyGuard(env)` middleware.
- `POST/PATCH /api/v1/products` e `POST /api/v1/payments/:id/simulate` usam o guard.
- `GET` públicos continuam abertos.

- [ ] **Step 1: Escrever os testes que falham**

- Com `API_KEY=test-key`, `POST /api/v1/products` sem header → `401 UNAUTHORIZED`.
- Com header `x-api-key: test-key` → `201`.
- Com `API_KEY=""`, `POST` sem header → `201`.
- Respostas incluem `x-content-type-options` e `x-frame-options` do Helmet.
- `POST /api/v1/payments/:id/simulate` sem API key quando configurada → `401`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -- tests/integration/security.test.ts`  
Expected: FAIL.

- [ ] **Step 3: Implementar**

- `apiKeyGuard` compara header com `env.API_KEY`; se vazio, chama `next()`.
- Aplicar em rotas administrativas e simulação.
- Helmet, CORS e rate limit no `createApp()`.
- Rate limit global com `env.RATE_LIMIT_MAX`; testes usam valor alto.
- Request id e logs com redaction de `authorization`, `x-api-key` e `x-webhook-secret`.
- `server.ts` com shutdown gracioso (`SIGTERM`/`SIGINT`) e `prisma.$disconnect()`.

- [ ] **Step 4: Rodar e ver passar**

Run:

```bash
npm test -- tests/integration/security.test.ts
npm run typecheck
npm run lint
```

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "chore: harden api security"
```

---

### Task 13: CI com GitHub Actions

**Files:**
- Create: `.github/workflows/ci.yml`
- Modify: `README.md` (badge)

**Interfaces:**
- Workflow em `push` e `pull_request` para `main`.

- [ ] **Step 1: Criar o workflow**

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16-alpine
        env:
          POSTGRES_USER: aurora
          POSTGRES_PASSWORD: aurora
          POSTGRES_DB: aurora_test
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U aurora -d aurora_test"
          --health-interval 5s
          --health-timeout 5s
          --health-retries 10
    env:
      DATABASE_URL: postgresql://aurora:aurora@localhost:5432/aurora_test?schema=public
      TEST_DATABASE_URL: postgresql://aurora:aurora@localhost:5432/aurora_test?schema=public
      PAYMENT_PROVIDER: fake
      ENABLE_SIMULATION: "true"
      API_KEY: ""
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npx prisma generate
      - run: npx prisma validate
      - run: npm run lint
      - run: npm run typecheck
      - run: npx prisma migrate deploy
      - run: npm test
      - run: npm run build
      - run: docker compose config
```

- [ ] **Step 2: Validar localmente**

Run:

```bash
npx prisma validate
npm run lint
npm run typecheck
npm test
npm run build
docker compose config
```

Expected: todos passam.

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/ci.yml README.md
git commit -m "chore: add github actions ci"
```

---

### Task 14: Smoke test e checklist de entrega

**Files:**
- Create: `scripts/smoke.mjs`
- Modify: `package.json` (script `smoke`)
- Create: `docs/checklist-entrega.md` (opcional)

**Interfaces:**
- `npm run smoke` executa o fluxo completo contra `http://localhost:3000` com provider fake.

- [ ] **Step 1: Criar o smoke test**

`scripts/smoke.mjs` deve:

1. Verificar `GET /health`.
2. Criar produto.
3. Criar cliente.
4. Criar pedido.
5. Criar pagamento.
6. Chamar `POST /payments/:id/simulate` com `APPROVED`.
7. Verificar pedido `PAID`.
8. Imprimir `SMOKE OK` e falhar com exit code 1 em qualquer erro.

- [ ] **Step 2: Rodar o fluxo completo**

```bash
PAYMENT_PROVIDER=fake docker compose up --build -d
npm run smoke
docker compose down
```

Expected: `SMOKE OK`.

- [ ] **Step 3: Checklist final**

Verificar:

- `docker compose up --build` sobe tudo.
- `/docs` abre e permite testar.
- `npm test` passa.
- `npm run build` passa.
- `npm run lint` passa.
- `npm run typecheck` passa.
- `npm audit` sem vulnerabilidades críticas (ou justificar).
- `.env` não está versionado.
- Nenhum token no histórico (`git log -p | grep -i token` retorna vazio).
- Commits pequenos e mensagens claras.
- README cobre todos os itens do desafio.
- Com o token real no `.env`, executar um pagamento no staging e registrar evidência no README, sem expor o token.

- [ ] **Step 4: Commit**

```bash
git add scripts/smoke.mjs package.json docs/checklist-entrega.md
git commit -m "chore: add smoke test and release checklist"
```

---

### Task 15 (opcional): Webhook simulado idempotente

> **Contexto atual:** Branch `task/16-payments-only` foca em módulo payments. Webhook é entregue como diferencial opcional; a integração principal (tasks 01-14 + focus payments) já está validada com 140 testes passando.

**Files:**
- Create: `src/modules/webhooks/webhook.routes.ts`, `webhook.service.ts`, `webhook.schemas.ts`
- Modify: `prisma/schema.prisma` (model `WebhookEvent`), `src/app.ts`
- Test: `tests/integration/webhooks.test.ts`

**Interfaces:**
- `POST /api/v1/webhooks/juntos-sefaz` com header `x-webhook-secret` e body `{ eventId, providerPaymentId, status }`.
- Produces: `WebhookEvent` com `eventId @unique`.

- [ ] **Step 1: Escrever os testes que falham**

- Sem secret → `401`.
- Secret inválido → `401`.
- Evento válido com `approved` → pagamento `APPROVED`, pedido `PAID`.
- Mesmo `eventId` repetido → `200`, sem duplicar evento nem alterar estado.
- Pedido cancelado + evento `approved` → `409 ORDER_CANCELED`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -- tests/integration/webhooks.test.ts`  
Expected: FAIL.

- [ ] **Step 3: Implementar**

- Validar `WEBHOOK_SECRET`; se vazio, retornar `503 WEBHOOK_NOT_CONFIGURED`.
- Inserir `WebhookEvent` com `eventId` único; em `P2002`, retornar `200` sem reprocessar.
- Localizar pagamento por `providerPaymentId`.
- Reutilizar a mesma lógica de transição do sync.
- Documentar no Swagger que o staging não envia webhooks reais; endpoint é para simulação local.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm test -- tests/integration/webhooks.test.ts`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "feat: add idempotent simulated webhook"
```

---

## Self-Review

### Spec coverage

| Requisito do PRD | Tarefa |
|---|---|
| Node, TypeScript, Express, Prisma, PostgreSQL | Tasks 1–2 |
| Docker Compose com um comando | Task 2 |
| Produtos | Task 4 |
| Clientes | Task 5 |
| Pedidos e snapshot de preço | Task 6 |
| Integração Juntos Se Faz | Task 7 |
| Pagamento PIX e idempotência | Task 8 |
| Controle de estados e sincronização | Task 9 |
| Simulação no sandbox | Task 9 |
| Cancelamento | Task 9 |
| Swagger/OpenAPI | Task 10 |
| README, IA e decisões | Task 11 |
| Segurança, API key, rate limit, logs | Task 12 |
| CI | Task 13 |
| Smoke test e checklist | Task 14 |
| Webhook opcional | Task 15 |
| Testes de erro e falha do provedor | Tasks 7, 8, 9 |
| Evidência de integração real | Task 14 (quando houver token) |

### Type consistency

- `PaymentGateway` é definido na Task 7 e consumido nas Tasks 8 e 9.
- `PaymentStatus` e `OrderStatus` vêm do Prisma e são usados no state machine, serviços e testes.
- `createPayment` recebe `amountInCents`; a conversão para decimal acontece somente no `JuntosEfazGateway`.
- `resetDatabase` é usado por todas as suítes de integração.
- `apiKeyGuard` é criado na Task 12 e aplicado nas rotas já existentes.

### Review Focus coverage

1. Duplicidade: Tasks 8 e 9 (idempotência e sync repetido).
2. Timeout/5xx: Tasks 7 e 8.
3. Concorrência: Task 8 + índice parcial na Task 2.
4. Snapshot de preço: Task 6.
5. Cancelamento e aprovação tardia: Task 9.

### Proportion

O plano descreve contratos, arquivos, testes e comandos; não transcreve a implementação completa. Cada tarefa termina com um commit e um resultado verificável.

---

## Execution Handoff

Plano salvo em `docs/superpowers/plans/2026-12-03-aurora-digital-api.md`.

**Status da execução:** Concluído via branch `task/16-payments-only` com foco no módulo payments. 140 testes automatizados + 8 testes manuais validados. O plano original de 15 tasks foi ajustado: a Task 15 (webhook) foi mantida como opcional/fora do escopo imediato, e o foco foi entregue com cobertura mínima da seção 4 do desafio.

Método de execução recomendado: **Native**, porque as tarefas compartilham muitas interfaces e o prazo é curto; uma sessão contínua evita retrabalho de contexto. Antes de começar, revisar e aprovar este plano.
