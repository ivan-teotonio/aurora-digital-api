# PRD — Aurora Digital API

**Status:** aguardando aprovação  
**Data:** 03/12/2026  
**Prazo do desafio:** 04/12/2026, 23h59 (Brasília)  
**Autor:** candidato + apoio de IA (OpenCode)  
**Documento relacionado:** [`docs/descricao.md`](docs/descricao.md)

> Este documento é ao mesmo tempo o PRD e o design técnico do projeto. Ele existe para guiar a implementação, registrar as decisões que precisam ser defendidas na entrevista e servir de base para o `README.md`.

---

## 1. Contexto e objetivo

O desafio pede uma API back-end funcional com integração de pagamentos em ambiente de testes, persistência, controle de estados, validação, documentação Swagger e execução simples via Docker.

A proposta é uma **API de loja de produtos digitais**: o cliente monta um pedido, escolhe um produto digital, e o pedido é pago via **PIX** usando o gateway de staging da **Juntos Se Faz**.

O objetivo não é construir uma loja completa. É demonstrar, em uma solução pequena e coerente:

- modelagem de dados e persistência com PostgreSQL + Prisma;
- separação de responsabilidades;
- integração real com um provedor externo de pagamentos;
- controle explícito dos estados de pedido e pagamento;
- validação de entrada e respostas HTTP adequadas;
- documentação executável no Swagger;
- execução com um único comando;
- histórico de commits que mostre evolução.

### Por que uma loja de produtos digitais

- É um domínio próximo do negócio da Juntos Se Faz.
- Permite modelar cliente, produto, pedido, item e pagamento sem inventar complexidade.
- O produto digital não exige estoque nem logística, o que mantém o escopo viável para o prazo.
- O fluxo `pedido → pagamento → confirmação` exercita os requisitos mínimos do desafio.

### Nome provisório

**Aurora Digital API**. O nome pode ser alterado na criação do repositório sem impacto técnico.

---

## 2. Personas e histórias de uso

### Administrador da loja

- Cadastra produtos digitais com nome, descrição e preço.
- Ativa ou desativa produtos.
- Consulta pedidos e pagamentos.
- Em ambiente de staging, simula o resultado de um pagamento para demonstrar o fluxo.

### Cliente

- Consulta o catálogo de produtos ativos.
- Cria um pedido informando seus dados e os itens desejados.
- Cria um pagamento PIX para o pedido.
- Recebe o código PIX e consulta o status do pedido/pagamento.

### Sistema

- Calcula o total do pedido no servidor.
- Cria o pagamento no gateway da Juntos Se Faz.
- Persiste o identificador externo, o código PIX e o status.
- Atualiza o pedido para pago somente quando o pagamento é aprovado.
- Registra o histórico de mudanças de status.
- Trata falhas do provedor sem corromper o estado local.

---

## 3. Escopo

### 3.1 Dentro do escopo (MVP)

- Cadastro e consulta de produtos.
- Cadastro e consulta de clientes.
- Criação e consulta de pedidos.
- Criação e consulta de pagamentos PIX.
- Integração com o gateway de staging da Juntos Se Faz.
- Sincronização de status do pagamento com o provedor.
- Simulação de aprovação, recusa e cancelamento no sandbox.
- Histórico de eventos de status do pagamento.
- Validação de payloads com Zod.
- Tratamento padronizado de erros.
- Swagger UI e OpenAPI JSON.
- Dockerfile e Docker Compose com PostgreSQL.
- Seed inicial de produtos.
- Testes automatizados dos fluxos principais e dos principais erros.
- README com instruções, arquitetura, fluxo de pagamento e uso de IA.
- CI com GitHub Actions: lint, typecheck, testes, build, validação do Prisma e validação do Docker Compose.

**Decisão sobre CI/CD:** o desafio não pede deploy, então não haverá CD. Um workflow de deploy exigiria hospedagem, domínio e credenciais de produção, o que adicionaria risco sem melhorar os critérios avaliados. O CI é um diferencial de baixo custo e alta legibilidade.

### 3.2 Fora do escopo (não será feito agora)

- Front-end ou telas.
- Dinheiro real; todo pagamento é simulado no staging.
- Armazenamento de dados de cartão.
- Controle de estoque.
- Assinaturas, recorrência, split, checkout hospedado ou marketplace.
- Autenticação completa com usuários, login, JWT, refresh token e recuperação de senha.
- Deploy em nuvem.
- Microsserviços, filas, Kubernetes ou event sourcing.
- Conciliação financeira, relatórios e exportação.
- Webhooks reais do provedor (o staging da Juntos Se Faz não os dispara).
- Reembolso completo e estorno financeiro real.

### 3.3 Anti-goals (o que faria o projeto falhar mesmo “funcionando”)

- Entregar tudo em um único commit.
- Subir credenciais, token ou `.env` para o repositório.
- Fazer o Swagger existir, mas não permitir testar os endpoints.
- Guardar valores monetários em `float`.
- Deixar o gateway ditar o estado local sem validação.
- Criar uma arquitetura cerimonial que o candidato não consiga explicar.
- Priorizar funcionalidades extras e deixar o fluxo principal quebrado.
- Mascarar falhas do provedor como sucesso.

---

## 4. Restrições e premissas

- **Prazo:** aproximadamente um dia útil.
- **Stack obrigatória da proposta:** Node.js, TypeScript, Prisma ORM, PostgreSQL e Docker Compose.
- **Gateway:** `https://www.juntosefaz.com.br/gateway/api/v1`, ambiente staging simulado.
- **Autenticação do gateway:** `Authorization: Bearer <token>`; o token é obtido na conta da Juntos Se Faz após ativação paga.
- **Contrato do gateway:** documentado e com token de staging disponível. A primeira chamada real será feita na etapa de smoke/validação e a evidência será registrada no README, sem expor o token.
- **Persistência do gateway:** o staging não persiste dados e não valida a existência de IDs. Nosso banco é a fonte da verdade.
- **Webhooks:** não há webhook real no staging. Qualquer receptor implementado será opcional e documentado como simulação local.
- **Limite do gateway:** 120 requisições por minuto por IP.
- **Dados sensíveis:** o token nunca vai para o repositório, para o Swagger ou para os logs. O `.env` fica no `.gitignore`.
- **Execução:** `docker compose up` deve ser suficiente para subir banco, migrations, seed e API.
- **Documentação:** Swagger UI obrigatório e funcional.
- **Uso de IA:** permitido, mas documentado e revisado pelo candidato.

---

## 5. Abordagens consideradas

### A) Monolito em camadas com adapter de pagamento (escolhida)

`routes → controllers → services → repositories`, com Prisma no acesso ao banco, Zod na validação e uma interface `PaymentGateway` com implementação `JuntosEfazGateway`.

**Trade-offs:**

- Simples de entender e de defender.
- Separa regra de negócio de HTTP e de detalhes do provedor.
- Testável com um gateway falso.
- Não impede evolução para Clean Architecture se necessário.
- Menos “arquitetura de vitrine”, mas adequada ao problema e ao prazo.

### B) Clean Architecture / hexagonal completa

Camadas de domínio, casos de uso, portas e adaptadores.

**Trade-offs:**

- Mais isolamento e mais testabilidade teórica.
- Exige muitos arquivos, mapeamentos e decisões de camada.
- Aumenta o risco de o candidato não conseguir explicar cada parte.
- Para este escopo, o custo supera o benefício.

### C) API minimalista em poucos arquivos

Rotas e acesso ao banco no mesmo lugar.

**Trade-offs:**

- Mais rápida de escrever.
- Fraca no critério de organização e qualidade de código.
- Difícil de testar e de evoluir.
- Não demonstra as habilidades que o desafio quer avaliar.

**Decisão:** opção A.

---

## 6. Arquitetura da solução

### 6.1 Visão geral

```text
Cliente HTTP
    │
    ▼
Express + middlewares (request id, logs, helmet, cors, rate limit)
    │
    ▼
Routes / Controllers  ── validação Zod ──►  erros padronizados
    │
    ▼
Services (regras de negócio e transações)
    │                         │
    ▼                         ▼
Repositories (Prisma)     PaymentGateway (interface)
    │                         │
    ▼                         ▼
PostgreSQL              JuntosEfazGateway (HTTP)
```

### 6.2 Estrutura de pastas proposta

```text
src/
  app.ts                     # monta o Express
  server.ts                  # sobe o servidor e trata shutdown
  config/
    env.ts                   # validação das variáveis de ambiente
  modules/
    products/
      product.routes.ts
      product.controller.ts
      product.service.ts
      product.repository.ts
      product.schemas.ts
    customers/
      ...
    orders/
      ...
    payments/
      payment.routes.ts
      payment.controller.ts
      payment.service.ts
      payment.repository.ts
      payment.schemas.ts
      payment-state-machine.ts
    webhooks/                # opcional/stretch
  integrations/
    payment-gateway.ts       # interface
    juntos-efaz.gateway.ts   # implementação HTTP
    fake-payment.gateway.ts  # implementação para testes
  shared/
    errors/
    http/
    logger/
    money/
  prisma/
    schema.prisma
    migrations/
    seed.ts
  tests/
    unit/
    integration/
```

Os nomes exatos podem ser ajustados pelo implementador, desde que a separação de responsabilidades seja mantida.

### 6.3 Decisões técnicas

| Decisão | Escolha | Motivo |
|---|---|---|
| Framework HTTP | Express 5 | Simples, comum no mercado e suficiente para o escopo. |
| Validação | Zod | Schema declarativo, mensagens claras e fácil integração com TypeScript. |
| Documentação | OpenAPI 3 + Swagger UI | Requisito obrigatório; deve permitir testar os endpoints. |
| ORM | Prisma | Migrations, tipagem e produtividade. |
| Banco | PostgreSQL 16 | Requisito da proposta e próximo do ambiente real. |
| Dinheiro | Inteiro em centavos | Evita erro de ponto flutuante; converte para decimal apenas no gateway. |
| IDs | UUID v4 | Não expõe sequência e facilita integração. |
| Logs | Pino | JSON estruturado, baixo overhead e `requestId`. |
| Testes | Vitest + Supertest | Rápidos, simples e adequados para API Node. |
| Container | Multi-stage Dockerfile | Imagem menor e build reproduzível. |
| Gateway | Adapter atrás de interface | Permite trocar o provedor e testar sem rede. |
| CI | GitHub Actions | Prova que o projeto instala, testa e compila fora da máquina local. |
| Autenticação | API key opcional por env | Demonstra controle de acesso sem inventar um sistema de usuários. |

### 6.4 Por que não usar JWT

O domínio não tem login, sessão ou diferentes níveis de usuário. Um JWT exigiria usuários, senha, hash, emissão, expiração e refresh — complexidade que não agrega ao requisito de pagamentos. Uma API key simples, configurável por ambiente, protege rotas administrativas e mostra a preocupação com segurança.

**Decisão:** se `API_KEY` estiver definida, exigir `x-api-key` nas rotas administrativas (produtos e simulação). Se não estiver definida, a API sobe aberta para facilitar a avaliação local. O Swagger documenta o header.

---

## 7. Modelo de dados

### 7.1 Entidades

#### Customer

| Campo | Tipo | Regra |
|---|---|---|
| id | UUID | PK |
| name | string | 2–120 caracteres |
| email | string | válido e único |
| createdAt | datetime | UTC |
| updatedAt | datetime | UTC |

#### Product

| Campo | Tipo | Regra |
|---|---|---|
| id | UUID | PK |
| name | string | 2–120 caracteres |
| description | string? | até 1000 caracteres |
| priceInCents | int | > 0 |
| active | boolean | default true |
| createdAt | datetime | UTC |
| updatedAt | datetime | UTC |

Produtos não são excluídos fisicamente; são desativados com `active = false`, preservando o histórico dos pedidos.

#### Order

| Campo | Tipo | Regra |
|---|---|---|
| id | UUID | PK |
| customerId | UUID | FK Customer |
| status | enum | `PENDING_PAYMENT`, `PAID`, `CANCELED` |
| totalInCents | int | calculado no servidor |
| createdAt | datetime | UTC |
| updatedAt | datetime | UTC |

#### OrderItem

| Campo | Tipo | Regra |
|---|---|---|
| id | UUID | PK |
| orderId | UUID | FK Order |
| productId | UUID | FK Product |
| productName | string | snapshot do nome no momento do pedido |
| unitPriceInCents | int | snapshot do preço no momento do pedido |
| quantity | int | 1–99 |

O snapshot é intencional: mudanças futuras no produto não alteram pedidos já criados.

#### Payment

| Campo | Tipo | Regra |
|---|---|---|
| id | UUID | PK |
| orderId | UUID | FK Order |
| method | enum | `PIX` no MVP |
| status | enum | `PENDING`, `APPROVED`, `DECLINED`, `FAILED`, `CANCELED`, `REFUNDED` |
| amountInCents | int | igual ao total do pedido |
| idempotencyKey | string? | único por pedido, quando informado |
| provider | string | `juntos-efaz` |
| providerPaymentId | string? | ID retornado pelo gateway |
| providerStatus | string? | status bruto do gateway |
| pixCode | string? | código PIX retornado |
| lastSyncedAt | datetime? | última consulta ao provedor |
| createdAt | datetime | UTC |
| updatedAt | datetime | UTC |

#### PaymentEvent

| Campo | Tipo | Regra |
|---|---|---|
| id | UUID | PK |
| paymentId | UUID | FK Payment |
| fromStatus | enum? | nulo na criação |
| toStatus | enum | status novo |
| source | enum | `API`, `GATEWAY`, `SIMULATION`, `WEBHOOK` |
| metadata | JSON? | dados não sensíveis, como status bruto |
| createdAt | datetime | UTC |

O histórico é a base do endpoint de consulta de eventos e ajuda a explicar o fluxo na entrevista.

### 7.2 Relações

```text
Customer 1 ─── N Order 1 ─── N OrderItem N ─── 1 Product
                     │
                     └── 1 ─── N Payment 1 ─── N PaymentEvent
```

### 7.3 Índices e restrições

- `Customer.email` único.
- `Payment.idempotencyKey` único quando não nulo; a combinação com `orderId` deve ser considerada na implementação.
- Índices em `Order.customerId`, `Order.status`, `Payment.orderId`, `Payment.status`, `Payment.providerPaymentId`.
- `OrderItem` não pode ter quantidade menor que 1.
- `Payment.amountInCents` deve ser maior que zero.

---

## 8. Estados e transições

### 8.1 Order

```text
PENDING_PAYMENT ──(pagamento aprovado)──► PAID
       │
       └──(cancelamento manual)──► CANCELED
```

- `PAID` e `CANCELED` são terminais no MVP.
- Um pedido só vira `PAID` dentro de uma transação que também atualiza o pagamento para `APPROVED`.
- Não é permitido criar pagamento para pedido `PAID` ou `CANCELED`.

### 8.2 Payment

```text
PENDING ──► APPROVED ──► REFUNDED (stretch)
   │
   ├──► DECLINED
   ├──► FAILED
   └──► CANCELED
```

- `APPROVED`, `DECLINED`, `FAILED`, `CANCELED` e `REFUNDED` são terminais para novos eventos de criação.
- A sincronização com o provedor só pode alterar um pagamento se a transição for válida.
- Transições inválidas retornam `409 Conflict`.
- O status bruto do provedor é persistido para auditoria, mas o status local segue o enum da aplicação.

### 8.3 Mapeamento do gateway

| Status do gateway | Status local |
|---|---|
| `pending` | `PENDING` |
| `approved` | `APPROVED` |
| `declined` | `DECLINED` |
| `failed` | `FAILED` |
| `cancelled` / `canceled` | `CANCELED` |
| `refunded` | `REFUNDED` |
| desconhecido | mantém o status atual e registra aviso no log |

### 8.4 Regras de tentativa de pagamento

- Só é permitido criar pagamento para pedido `PENDING_PAYMENT`.
- Se já existir pagamento `PENDING` para o pedido, retornar `409` com o `paymentId` existente.
- Após `DECLINED`, `FAILED` ou `CANCELED`, uma nova tentativa é permitida.
- O valor do pagamento é sempre o total do pedido; o cliente não informa valor.
- Se `Idempotency-Key` for enviado e já existir pagamento com a mesma chave no pedido, retornar o pagamento existente com `200`/`201` conforme a implementação, sem chamar o gateway novamente.
- Ao cancelar um pedido com pagamento `PENDING`, a mesma transação marca o pedido como `CANCELED` e o pagamento como `CANCELED` localmente. A chamada de cancelamento ao gateway é feita como melhor esforço, depois do commit; se falhar, o estado local permanece consistente e a falha é registrada em log/evento. O cancelamento do pedido não fica bloqueado por indisponibilidade do provedor.

---

## 9. Contratos da API

### 9.1 Convenções

- Base: `/api/v1`.
- JSON em UTF-8.
- Datas em ISO 8601 UTC.
- Valores monetários em centavos, com sufixo `InCents`.
- IDs UUID.
- Paginação: `?page=1&pageSize=20`, máximo 100.
- Erros padronizados:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dados inválidos",
    "details": [
      { "field": "items", "message": "Informe ao menos um item" }
    ],
    "requestId": "req_123"
  }
}
```

### 9.2 Endpoints do MVP

#### Health

- `GET /health` — status da aplicação.
- `GET /ready` — verifica conexão com o banco.

#### Produtos

- `POST /products` — cria produto. Requer API key se configurada.
- `GET /products` — lista produtos; filtros `active`, `search`, paginação.
- `GET /products/:id` — detalhe.
- `PATCH /products/:id` — atualiza nome, descrição, preço e `active`. Requer API key se configurada.

Produtos não têm `DELETE`; a desativação é feita por `PATCH` com `active: false`.

#### Clientes

- `POST /customers` — cria cliente.
- `GET /customers/:id` — detalhe.
- `GET /customers` — lista com paginação.

Não há login de cliente. O cadastro existe para vincular pedidos e demonstrar integridade referencial.

#### Pedidos

- `POST /orders` — cria pedido.
  - Corpo: `customerId` e `items: [{ productId, quantity }]`.
  - O servidor busca os produtos, valida que estão ativos, calcula o total e cria os snapshots.
- `GET /orders` — lista com filtros `status`, `customerId`, paginação.
- `GET /orders/:id` — detalhe com itens, pagamentos e histórico.
- `POST /orders/:id/cancel` — cancela pedido `PENDING_PAYMENT`.

#### Pagamentos

- `POST /orders/:id/payments` — cria tentativa de pagamento PIX.
  - Header opcional: `Idempotency-Key`.
  - Chama o gateway, persiste o pagamento e o evento inicial.
  - Retorna `201` com `id`, `status`, `pixCode`, `amountInCents` e dados do provedor.
- `GET /payments/:id` — detalhe do pagamento e eventos.
- `GET /payments` — lista com filtros `status`, `orderId`, paginação.
- `POST /payments/:id/sync` — consulta o gateway e atualiza o status local se necessário. Idempotente.
- `POST /payments/:id/simulate` — apenas staging; simula `APPROVED`, `DECLINED` ou `CANCELED` no gateway e sincroniza o estado local.
  - Requer `ENABLE_SIMULATION=true` e API key se configurada.
  - Retorna `403` quando desabilitado.

#### Webhook (stretch)

- `POST /webhooks/juntos-sefaz` — receptor idempotente para eventos simulados.
  - Header `x-webhook-secret`.
  - Deduplica por `eventId`.
  - Atualiza o pagamento e registra `PaymentEvent` com `source = WEBHOOK`.
  - Documentado como simulação, porque o staging não envia webhooks reais.

#### Documentação

- `GET /docs` — Swagger UI.
- `GET /openapi.json` — especificação OpenAPI.

### 9.3 Exemplos de requisição e resposta

#### Criar produto

```http
POST /api/v1/products
Content-Type: application/json
x-api-key: dev-key

{
  "name": "E-book de Node.js",
  "description": "Guia prático de APIs com TypeScript",
  "priceInCents": 4990
}
```

```json
{
  "id": "7f1c2d3e-...",
  "name": "E-book de Node.js",
  "description": "Guia prático de APIs com TypeScript",
  "priceInCents": 4990,
  "active": true,
  "createdAt": "2026-12-03T12:00:00.000Z"
}
```

#### Criar pedido

```http
POST /api/v1/orders
Content-Type: application/json

{
  "customerId": "c1a2...",
  "items": [
    { "productId": "p1b2...", "quantity": 1 },
    { "productId": "p2c3...", "quantity": 2 }
  ]
}
```

```json
{
  "id": "o1d2...",
  "customerId": "c1a2...",
  "status": "PENDING_PAYMENT",
  "totalInCents": 14970,
  "items": [
    {
      "productId": "p1b2...",
      "productName": "E-book de Node.js",
      "unitPriceInCents": 4990,
      "quantity": 1
    },
    {
      "productId": "p2c3...",
      "productName": "Template de API",
      "unitPriceInCents": 4990,
      "quantity": 2
    }
  ],
  "createdAt": "2026-12-03T12:05:00.000Z"
}
```

#### Criar pagamento PIX

```http
POST /api/v1/orders/o1d2.../payments
Content-Type: application/json
Idempotency-Key: pedido-o1d2-pagamento-1

{
  "method": "PIX"
}
```

```json
{
  "id": "pay1...",
  "orderId": "o1d2...",
  "method": "PIX",
  "status": "PENDING",
  "amountInCents": 14970,
  "provider": "juntos-efaz",
  "providerPaymentId": "payments_0123456789abcdef",
  "pixCode": "SIMULATED_PIX_NOT_PAYABLE_payments_0123456789abcdef",
  "createdAt": "2026-12-03T12:06:00.000Z"
}
```

#### Simular aprovação

```http
POST /api/v1/payments/pay1.../simulate
Content-Type: application/json
x-api-key: dev-key

{
  "outcome": "APPROVED"
}
```

```json
{
  "payment": {
    "id": "pay1...",
    "status": "APPROVED"
  },
  "order": {
    "id": "o1d2...",
    "status": "PAID"
  }
}
```

### 9.4 Códigos HTTP

| Código | Uso |
|---|---|
| `200` | Consulta, atualização, sincronização ou simulação concluída. |
| `201` | Recurso criado. |
| `204` | Sem conteúdo, quando aplicável. |
| `400` | JSON malformado ou parâmetro inválido. |
| `401` | API key ausente/inválida quando a proteção está ativa. |
| `403` | Simulação desabilitada ou acesso negado. |
| `404` | Recurso não encontrado. |
| `409` | Conflito de estado, e-mail duplicado, pagamento pendente ou transição inválida. |
| `422` | Validação semântica (valor, quantidade, produto inativo). |
| `429` | Limite de requisições. |
| `500` | Erro inesperado. |
| `502` | Falha de comunicação ou resposta inválida do gateway. |
| `503` | Banco ou serviço indisponível. |

---

## 10. Integração com a Juntos Se Faz

### 10.1 Configuração

Variáveis:

```env
JUNTOS_EFAZ_BASE_URL=https://www.juntosefaz.com.br/gateway/api/v1
JUNTOS_EFAZ_TOKEN=coloque-o-token-aqui
JUNTOS_EFAZ_TIMEOUT_MS=5000
```

Também existe `PAYMENT_PROVIDER`, com dois valores:

- `juntos-efaz` (padrão): usa o adapter HTTP real.
- `fake`: usa um adapter local para testes e demonstração sem token.

O `fake` nunca deve ser usado silenciosamente em produção. Quando o provider for `fake`, a resposta e os logs deixam isso explícito.

O token é secreto. Nunca deve ser commitado, impresso em logs ou retornado pela API.

### 10.2 Fluxo de criação

1. Validar pedido e valor.
2. Verificar se não há pagamento pendente.
3. Gerar o `id` local do pagamento antes da chamada, para usar como `reference`.
4. Chamar `POST /payments` no gateway com:

```json
{
  "amount": 149.7,
  "currency": "BRL",
  "reference": "<payment.id>",
  "method": "pix",
  "description": "Pedido <order.id>"
}
```

5. Validar a resposta: `id`, `status` e `pix_code`.
6. Persistir pagamento + evento inicial em transação.
7. Retornar `201` com o código PIX.

### 10.3 Consulta e sincronização

- `POST /payments/:id/sync` chama `GET /payments/:providerPaymentId`.
- Se o status mudou, aplica a transição e registra evento.
- Se o provedor retornar erro, o pagamento local permanece como está e a API retorna `502`.
- A sincronização é segura para repetição: se não houver mudança, retorna o estado atual.

### 10.4 Simulação

O staging permite ações como `/approve`, `/decline` e `/cancel`. A rota de simulação da nossa API:

- só existe quando `ENABLE_SIMULATION=true`;
- exige API key se configurada;
- chama a ação correspondente no gateway;
- usa o `status` retornado pela própria ação para aplicar a transição local, porque o staging não persiste e um `GET` posterior pode continuar retornando `pending`;
- faz um `GET` de confirmação apenas como melhor esforço e registra o resultado no evento;
- se a ação do gateway falhar, não altera o estado local e retorna `502`;
- é documentada como ferramenta de demonstração, não como regra de produção.

### 10.5 Tratamento de erros do gateway

| Situação | Comportamento local |
|---|---|
| Token ausente | `503 PAYMENT_PROVIDER_NOT_CONFIGURED`; a API sobe, mas não cria pagamento. |
| Timeout / rede | `502 PAYMENT_PROVIDER_UNAVAILABLE`; não cria pagamento local. |
| `401` do gateway | `502 PAYMENT_PROVIDER_AUTH_ERROR`; loga sem expor token. |
| `422` do gateway | `422 PAYMENT_PROVIDER_REJECTED` com detalhe seguro. |
| `429` do gateway | `503 PAYMENT_PROVIDER_RATE_LIMITED`; sugere retry. |
| `5xx` do gateway | `502 PAYMENT_PROVIDER_ERROR`; não mascara como sucesso. |
| Resposta sem `id` ou `status` | `502 PAYMENT_PROVIDER_INVALID_RESPONSE`. |

Não haverá retry automático no `POST` de criação, para evitar pagamentos duplicados. O cliente pode repetir usando `Idempotency-Key`. Consultas `GET` podem ter no máximo uma tentativa adicional em caso de erro transitório.

---

## 11. Segurança e validação

- Helmet para headers de segurança.
- CORS configurável por env; em desenvolvimento, liberar a origem do Swagger.
- Limite de corpo JSON (por exemplo, 100 KB).
- Rate limit global e mais restrito nas rotas de pagamento.
- Validação de todos os payloads com Zod, incluindo tipos, limites e formatos.
- Prisma com queries parametrizadas; sem SQL concatenado.
- Nenhum dado de cartão é recebido ou armazenado.
- Token do gateway somente no servidor, via env.
- Logs com redaction de `authorization`, `x-api-key`, `token` e `secret`.
- Mensagens de erro não expõem stack trace em produção.
- API key opcional para rotas administrativas.
- `.env` no `.gitignore`; `.env.example` sem segredos.
- Dependências atualizadas e `npm audit` executado antes da entrega.
- Shutdown gracioso para não deixar conexões abertas.

---

## 12. Testes

### 12.1 Estratégia

- **Unitários:** cálculo de total, regras de transição, mapeamento de status, conversão de centavos para decimal.
- **Integração:** rotas com banco de teste e gateway falso; criação de produto, cliente, pedido e pagamento; erros de validação; conflitos de estado.
- **Contrato opcional:** um teste marcado como opcional que chama o gateway real usando o token do `.env`, executado apenas quando `RUN_GATEWAY_CONTRACT_TEST=true`.
- **Erros do provedor:** timeout, 401, 429, resposta inválida e status desconhecido.
- **Evidência real:** com o token disponível, executar o fluxo uma vez contra o staging e registrar no README a data, os endpoints usados e o resultado, sem expor o token.

### 12.2 Ferramentas

- Vitest para execução.
- Supertest para HTTP.
- Banco de teste separado (`aurora_test`) ou schema isolado, com migrations aplicadas antes da suíte.
- `FakePaymentGateway` para simular respostas sem rede.

### 12.3 Critérios de aceite dos testes

- A suíte passa com `npm test`.
- O fluxo feliz `produto → cliente → pedido → pagamento → aprovação → pedido pago` está coberto.
- Pelo menos um cenário de cada erro relevante está coberto.
- Os testes não dependem do token real nem de internet.
- O mesmo conjunto roda no CI com um PostgreSQL de serviço, sem depender do Docker da máquina local.

---

## 13. Docker e execução

### 13.1 Arquivos

- `Dockerfile` multi-stage: build TypeScript, instala dependências de produção, copia `dist`, expõe a porta.
- `docker-compose.yml` com:
  - `db`: PostgreSQL 16, volume persistente, healthcheck.
  - `api`: build local, depende do `db` saudável, variáveis via `.env`, healthcheck.
  - `db-test` opcional para testes, ou banco de teste criado no mesmo serviço.
- `.dockerignore`.
- `.github/workflows/ci.yml`: workflow de integração contínua.
- Script de entrada da API: aguardar banco, `prisma migrate deploy`, seed idempotente e iniciar o servidor.

### 13.2 Comando único

```bash
docker compose up --build
```

Resultado esperado:

- API em `http://localhost:3000`.
- Swagger em `http://localhost:3000/docs`.
- Health em `http://localhost:3000/health`.
- Banco com migrations e produtos de seed.

### 13.3 Defaults do Docker Compose

Para que a avaliação seja previsível:

- `PAYMENT_PROVIDER=juntos-efaz` por padrão.
- `ENABLE_SIMULATION=true` no compose de desenvolvimento.
- `API_KEY` vazia por padrão; a proteção fica desligada para facilitar o “Try it out” do Swagger. Defina a variável para testar autenticação.
- `JUNTOS_EFAZ_TOKEN` vazio por padrão. A API sobe normalmente; a criação de pagamento retorna `503 PAYMENT_PROVIDER_NOT_CONFIGURED` até o token ser configurado.

Para demonstrar o fluxo completo sem credenciais, o README mostrará:

```bash
PAYMENT_PROVIDER=fake docker compose up --build
```

Com o token real no `.env`:

```bash
docker compose up --build
```

### 13.4 Desenvolvimento local

```bash
cp .env.example .env
docker compose up db -d
npm install
npx prisma migrate dev
npm run dev
```

O README deve explicar os dois caminhos: Docker completo e desenvolvimento local.

### 13.5 CI com GitHub Actions

Workflow disparado em `push` e `pull_request` para `main`:

1. `actions/checkout`.
2. `actions/setup-node` com cache do npm.
3. `npm ci`.
4. `npx prisma generate`.
5. `npx prisma validate`.
6. `npm run lint`.
7. `npm run typecheck`.
8. PostgreSQL 16 como service container do job, com healthcheck.
9. `npx prisma migrate deploy` contra o banco do CI.
10. `npm test`.
11. `npm run build`.
12. `docker compose config` para validar a configuração do Compose.

O CI não usa `JUNTOS_EFAZ_TOKEN`, não chama o staging real e não faz deploy. Os testes usam `PAYMENT_PROVIDER=fake`. O README pode exibir o badge do workflow.

---

## 14. Documentação

### 14.1 Swagger/OpenAPI

A especificação deve conter:

- todos os endpoints do MVP;
- parâmetros de rota, query e headers;
- schemas de request e response;
- exemplos de sucesso e de erro;
- códigos HTTP;
- esquema de segurança `ApiKeyAuth` quando aplicável;
- descrição do fluxo de pagamento e da simulação.

A Swagger UI deve funcionar em `/docs` e permitir “Try it out” contra a API local.

### 14.2 README.md

Deve conter:

- nome, descrição e objetivo;
- tecnologias e arquitetura;
- instruções de instalação, execução local e configuração do banco;
- `.env.example` e descrição das variáveis;
- integração escolhida e fluxo de pagamentos;
- URL do Swagger e instruções de teste;
- como rodar os testes;
- uso de IA: ferramentas, etapas, o que foi gerado com apoio e como foi revisado/testado;
- evidência da chamada real ao staging, com o token configurado localmente;
- badge e explicação do CI;
- link da API hospedada, se existir;
- decisões técnicas e trade-offs;
- limitações conhecidas.

### 14.3 Material para a entrevista

Além do README, criar `docs/decisoes.md` com uma tabela curta:

| Decisão | Alternativa considerada | Por que escolhi |
|---|---|---|
| Monolito em camadas | Clean Architecture | Prazo, clareza e escopo. |
| Valores em centavos | Decimal/float | Evita erro de arredondamento. |
| Snapshot do produto no pedido | Referenciar só o produto | Preserva o histórico do preço. |
| API key opcional | JWT | Não há sistema de usuários. |
| Sem retry no POST de pagamento | Retry automático | Evita duplicidade. |
| Gateway simulado | Provedor real | É o ambiente disponibilizado no desafio. |

Esse arquivo é o roteiro para explicar o projeto sem decorar código.

---

## 15. Git e histórico de commits

O repositório será inicializado no diretório do projeto. Commits pequenos, em Conventional Commits, com o projeto funcionando ao final de cada etapa relevante.

Sequência sugerida:

1. `chore: bootstrap node typescript project`
2. `chore: add docker compose and database`
3. `feat: add prisma schema and migrations`
4. `feat: add product registration and listing`
5. `feat: add customer registration`
6. `feat: add order creation with server-side totals`
7. `feat: integrate juntos se faz sandbox gateway`
8. `feat: add payment status sync and simulation`
9. `test: cover payment flows and integration errors`
10. `docs: add swagger openapi and setup readme`
11. `chore: add github actions ci`
12. `chore: final hardening and release checklist`

Regras:

- Não commitar `.env`, token ou credenciais.
- Não commitar `node_modules`, `dist` ou arquivos de IDE.
- Rodar lint, typecheck e testes antes dos commits principais.
- Evitar um commit gigante no final.

---

## 16. Uso de IA

A IA será usada como apoio, não como substituta da compreensão:

- scaffolding inicial e configuração de ferramentas;
- sugestões de schemas, validações e contratos;
- revisão de erros e de segurança;
- geração de documentação e exemplos;
- criação de testes e cenários de erro.

O candidato deve:

- revisar cada arquivo gerado;
- executar os testes e o fluxo no Swagger;
- entender e conseguir explicar as decisões da seção 6.3 e 14.3;
- registrar no README quais partes tiveram apoio de IA e como foram validadas.

Ferramentas previstas: OpenCode com agente de IA, documentação oficial da Juntos Se Faz/Fastify/Express/Prisma e bibliotecas do ecossistema. O README final não deve inventar ferramentas que não foram usadas.

---

## 17. Critérios de aceite

O projeto será considerado pronto quando:

- `docker compose up --build` subir banco e API sem passo manual;
- `GET /health` e `GET /ready` responderem;
- `GET /docs` abrir o Swagger UI e permitir testar os endpoints;
- for possível cadastrar produto, cadastrar cliente, criar pedido e criar pagamento PIX;
- o pagamento retornar `pixCode` e status `PENDING` (com token real ou com `PAYMENT_PROVIDER=fake`);
- a simulação de aprovação atualizar o pagamento para `APPROVED` e o pedido para `PAID`;
- pelo menos um pagamento tiver sido criado no staging real com o token local e o resultado registrado no README;
- a simulação de recusa manter o pedido em `PENDING_PAYMENT` e o pagamento em `DECLINED`;
- transições inválidas retornarem `409`;
- payload inválido retornar `400`/`422` com detalhes;
- falha do gateway retornar `502`/`503` sem corromper o banco;
- `npm test` passar sem depender do token real;
- README e `.env.example` estiverem completos;
- o histórico tiver commits pequenos e mensagens claras;
- o workflow de CI estiver verde no GitHub;
- nenhum segredo estiver no repositório.

---

## 18. Riscos e mitigação

| Risco | Impacto | Mitigação |
|---|---|---|
| Token do gateway disponível, mas mal configurado ou vazado | Falha de integração ou segurança | Manter token só no `.env` local; validar no boot; testar o staging real e registrar evidência sem expor o segredo. |
| Prazo curto | Projeto incompleto | Priorizar fluxo PIX, Swagger, Docker e testes; extras só depois. |
| Gateway staging não persiste | Status sempre “pending” | Fonte da verdade local + endpoints de simulação e sync. |
| Limite de 120 req/min | Falha em testes repetidos | Cache/controle de chamadas e testes com fake. |
| Complexidade de arquitetura | Dificuldade de explicar | Manter opção A, com poucas camadas e nomes claros. |
| Vazamento de token | Falha grave de segurança | `.gitignore`, `.env.example`, redaction de logs e revisão antes do push. |
| Testes dependentes de banco | Suíte lenta/frágil | Banco de teste isolado e gateway fake. |

---

## 19. O que fica a cargo do implementador

- Nome definitivo do projeto e do repositório.
- Escolha exata das bibliotecas de Swagger, logs e rate limit.
- Estratégia de banco de teste (database separado ou schema).
- Dados de seed.
- Se o webhook simulado entra ou não, desde que o MVP esteja completo.
- Se cartão entra como extensão, somente depois do PIX estar estável.
- Estilo visual mínimo do Swagger, sem front-end próprio.

---

## 20. Próximos passos

1. Aprovar este documento.
2. Criar o plano de implementação em etapas pequenas (`writing-plans`).
3. Inicializar git e o projeto.
4. Implementar na ordem: scaffold → Docker/banco → schema → produtos/clientes → pedidos → pagamentos → testes → Swagger/README.
5. Testar o fluxo completo com o token real quando ele estiver disponível.
6. Revisar o README e o histórico de commits antes de publicar no GitHub.
