# Decisões e roteiro de entrevista

Este documento complementa o [README](../README.md). Ele resume as decisões
técnicas, os trade-offs e os fluxos que precisam ser explicados sem depender de
decorar código.

---

## 1. Tabela de decisões

| Decisão | Alternativa considerada | Por que escolhi |
|---|---|---|
| Monolito em camadas (`routes → controllers → services → repositories`) | Clean Architecture / hexagonal completa | Entrega clareza, testabilidade e baixo custo de navegação. Clean Architecture adicionaria muitos arquivos, mapeamentos e decisões de camada sem benefício proporcional ao escopo de um dia útil. |
| Express 5 | Fastify, NestJS | É simples, comum no mercado e suficiente para o escopo. O foco da avaliação é o fluxo de pagamentos, não o framework. |
| Validação com Zod | class-validator, Joi, validação manual | Schemas declarativos, mensagens claras, inferência de tipos e integração natural com TypeScript. |
| Prisma 6 | Prisma 7, TypeORM, Knex | Migrations versionadas, client tipado e produtividade. A linha 6 foi fixada porque o Prisma 7 exige ESM, `prisma.config.ts`, `output` no generator e driver adapter — mudanças que aumentariam o risco sem melhorar o desafio. |
| PostgreSQL 16 | SQLite, MySQL | É o banco do enunciado e o mais próximo de um ambiente real. Também permite índice único parcial e transações. |
| Dinheiro em centavos (`Int`) | `Decimal`, `float` | Evita erro de ponto flutuante. A conversão para reais acontece só no adapter do gateway, na borda do sistema. |
| IDs UUID v4 | Serial/auto-incremento | Não expõe volume nem sequência e facilita a integração com o gateway, que recebe o UUID local como `reference`. |
| Snapshot de nome e preço no `OrderItem` | Guardar apenas `productId` | Preserva o histórico: mudar o preço do produto depois não altera pedidos antigos. O total é calculado no servidor, nunca aceito do cliente. |
| Gateway atrás da interface `PaymentGateway` | Chamar `fetch` diretamente no service | Permite trocar o provedor, injetar um fake nos testes e manter a regra de negócio independente de HTTP. |
| `FakePaymentGateway` em memória | Usar o staging nos testes | Testes rápidos, determinísticos, sem token, sem internet e sem consumir o limite de 120 req/min do gateway. |
| Sem retry automático no `POST` de pagamento | Retry com backoff | Retry automático pode criar cobranças duplicadas. O cliente controla a repetição com `Idempotency-Key`. |
| Idempotência por chave + índice único parcial de `PENDING` | Apenas validar antes de inserir | A validação prévia cobre o caso comum; o índice parcial no banco cobre concorrência e requisições simultâneas. O conflito é resolvido e a cobrança duplicada no provedor é cancelada em modo best effort. |
| API key opcional por env | JWT, OAuth, sessão | O domínio não tem login nem níveis de usuário. Uma chave simples protege rotas administrativas e demonstra controle de acesso sem inventar um sistema de usuários. |
| Banco local como fonte da verdade | Confiar no estado do staging | O staging não persiste pagamentos. O status local, os eventos e o pedido são a referência. |
| Simulação usa o status retornado pela ação | Fazer `GET` e confiar no resultado | O staging pode continuar retornando `pending` após uma ação. Usar o status da própria ação torna a demonstração confiável; o `GET` é só confirmação best effort. |
| Cancelamento local primeiro, gateway depois do commit | Cancelar no gateway dentro da transação | O banco não fica em estado inconsistente se o gateway falhar. O cancelamento do pedido não depende da disponibilidade do provedor. |
| Eventos de pagamento (`PaymentEvent`) | Só o status atual no pagamento | O histórico permite auditar transições, origem (`API`, `GATEWAY`, `SIMULATION`) e metadados, sem guardar dados sensíveis. |
| OpenAPI escrito à mão em YAML | Geração automática a partir do código | Permite controlar exemplos, descrições de erro, fluxo PIX e o esquema `ApiKeyAuth`, que são avaliados na entrega. |
| Swagger UI em `/docs` | Postman/Apidoc | É requisito do desafio e permite “Try it out” contra a API local. |
| Logs estruturados com Pino e `requestId` | `console.log` | Logs JSON, correlação de requisição e possibilidade de redaction de headers sensíveis. |
| Docker multi-stage | Imagem única de desenvolvimento | Build reproduzível, imagem menor e separação entre dependências de build e runtime. |
| CI no GitHub Actions | Apenas validação local | Prova que o projeto instala, testa e compila em ambiente limpo, com PostgreSQL de serviço. |
| Sem deploy/CD | Publicar em cloud | O desafio pede execução local via Docker Compose e CI; deploy não agrega ao escopo e introduziria custo e segredos adicionais. |

---

## 2. Fluxos explicados

### 2.1 Produtos

- `POST /api/v1/products` cria um produto com nome, descrição opcional e preço
  positivo em centavos.
- `PATCH /api/v1/products/:id` atualiza nome, descrição, preço e `active`.
- Não existe `DELETE`. Desativar é `PATCH` com `active: false`, preservando o
  histórico de pedidos.
- A listagem aceita `active`, `search`, `page` e `pageSize`.

**Por que não deletar:** pedidos guardam snapshot do produto, mas o `productId`
continua referenciado. Excluir quebraria a integridade e a rastreabilidade.
Desativar impede novos pedidos sem apagar o passado.

### 2.2 Clientes

- `POST /api/v1/customers` cria cliente com nome e e-mail normalizado.
- E-mail duplicado retorna `409 CUSTOMER_EMAIL_CONFLICT`.
- Não há login. O cadastro existe para vincular pedidos e demonstrar integridade
  referencial.

### 2.3 Pedidos

1. O cliente envia `customerId` e `items: [{ productId, quantity }]`.
2. O service busca o cliente e os produtos.
3. Produtos inexistentes → `404 PRODUCT_NOT_FOUND`.
4. Produtos inativos → `422 PRODUCT_INACTIVE`.
5. Itens repetidos do mesmo produto são agrupados e a quantidade total é
   limitada a 99.
6. O total é calculado no servidor com `unitPriceInCents * quantity`.
7. O pedido é criado com `OrderItem` contendo snapshot de nome e preço.
8. O status inicial é `PENDING_PAYMENT`.

**Ponto importante para a entrevista:** o cliente nunca envia o total. Se
enviasse, seria possível manipular o valor. O servidor é a autoridade sobre o
preço.

### 2.4 Criação de pagamento

```text
PENDING_PAYMENT ──cria PIX──► PENDING ──approve──► APPROVED
                                   ├──decline──► DECLINED
                                   ├──cancel───► CANCELED
                                   └──erro─────► FAILED
```

Regras:

- Só é possível pagar pedido `PENDING_PAYMENT`.
- O valor do pagamento é sempre o total do pedido.
- Se já existe pagamento `PENDING`, retorna `409 PAYMENT_ALREADY_PENDING` com o
  `paymentId` existente.
- Após `DECLINED`, `FAILED` ou `CANCELED`, uma nova tentativa é permitida.
- O UUID local do pagamento é gerado **antes** da chamada ao gateway e enviado
  como `reference`.
- O gateway devolve `id`, `status` e `pix_code`; o pagamento e o primeiro evento
  são gravados em transação.
- Se o provedor falhar, nenhum pagamento local é criado.

**Idempotência:**

- `Idempotency-Key` é opcional, de 1 a 100 caracteres.
- A mesma chave no mesmo pedido devolve o pagamento existente com `200` e não
  chama o gateway de novo.
- Criação nova devolve `201`.
- O índice único parcial garante no máximo um `PENDING` por pedido.
- Se a corrida acontecer, o pagamento duplicado no provedor é cancelado em modo
  best effort e a API devolve o pagamento vencedor ou `409`.

### 2.5 Sincronização (`sync`)

1. Busca o pagamento local.
2. Exige `providerPaymentId`; sem ele, `409 PAYMENT_NOT_SYNCABLE`.
3. Chama `GET /payments/:id` no gateway.
4. Mapeia o status bruto para o enum local.
5. Se o status é desconhecido ou igual ao atual, só atualiza `lastSyncedAt`.
6. Se mudou e a transição é válida, atualiza pagamento + evento.
7. Se o novo status é `APPROVED`, marca o pedido como `PAID` na mesma transação.
8. Se o pedido está `CANCELED`, retorna `409 ORDER_CANCELED` sem alterar nada.

**Por que transação:** pagamento `APPROVED` e pedido `PAID` precisam ser
consistentes. Nunca deve existir um sem o outro.

### 2.6 Simulação (`simulate`)

- Só funciona com `ENABLE_SIMULATION=true`; caso contrário, `403
  SIMULATION_DISABLED`.
- Exige `x-api-key` quando `API_KEY` está definida.
- Chama `approve`, `decline` ou `cancel` no gateway.
- Usa o status retornado pela ação, porque o staging não persiste.
- Faz um `GET` de confirmação best effort e grava `confirmationStatus` no
  metadata do evento.
- É uma ferramenta de demonstração, não uma regra de produção.

### 2.7 Cancelamento de pedido

1. Uma transação local marca o pedido como `CANCELED` e, se houver pagamento
   `PENDING`, marca o pagamento como `CANCELED`.
2. Grava o evento de cancelamento.
3. Depois do commit, chama `cancel` no gateway em modo best effort.
4. Se o gateway falhar, o estado local permanece cancelado e a falha é
   registrada em log.

**Por que não cancelar no gateway primeiro:** o pedido não pode ficar refém de
um provedor indisponível. O estado local precisa ser consistente mesmo sem rede.

### 2.8 Erros e observabilidade

- Toda resposta de erro segue `{ error: { code, message, requestId, details? } }`.
- Validação Zod → `400 VALIDATION_ERROR` com detalhes por campo.
- Recurso ausente → `404`.
- Conflito de estado → `409`.
- Produto inativo → `422`.
- Falha do provedor → `502`/`503` com código específico.
- `x-request-id` é reaproveitado quando válido ou gerado como UUID.
- O token do gateway nunca aparece em resposta, Swagger ou log.

### 2.9 Testes

- **Unitários:** dinheiro, paginação, máquina de estados, mapeamento de status,
  adapter fake, validação de env.
- **Integração:** rotas reais com PostgreSQL de teste e gateway fake.
- O setup global roda `prisma migrate deploy` e o seed antes da suíte.
- Os testes não dependem de token real, internet ou staging.
- O mesmo conjunto roda no CI com um service container PostgreSQL.

---

## 3. Roteiro de 5 minutos para a entrevista

1. **Problema:** loja de produtos digitais com pedidos e PIX; o gateway de
   staging não persiste, então o banco local é a fonte da verdade.
2. **Arquitetura:** monolito em camadas com adapter de pagamento. Mostrar o
   diagrama do README e explicar que a interface permite trocar o provedor e
   testar sem rede.
3. **Pedido:** total e snapshot no servidor; o cliente não define preço.
4. **Pagamento:** UUID local como `reference`, chamada ao gateway, persistência
   transacional e idempotência com índice único parcial.
5. **Estado:** máquina de estados; `APPROVED` e pedido `PAID` na mesma
   transação; transições inválidas retornam `409`.
6. **Simulação:** o staging não persiste; usar o status da ação e confirmar com
   `GET` best effort.
7. **Cancelamento:** local primeiro, gateway depois do commit, sem bloquear o
   pedido.
8. **Qualidade:** Swagger, testes com fake, Docker reproduzível, CI sem token e
   README com decisões e limitações.

---

## 4. Perguntas prováveis

**Por que não Clean Architecture?**
O escopo é pequeno e o prazo é curto. A separação em camadas já isola HTTP,
regra de negócio, banco e provedor. Clean Architecture adicionaria cerimônia sem
benefício proporcional, e o desafio valoriza clareza e capacidade de explicação.

**Por que não usar `float` para dinheiro?**
Ponto flutuante acumula erro de arredondamento. Centavos inteiros são exatos; a
conversão para reais acontece só na chamada ao gateway.

**Por que o pagamento é criado no gateway antes de ser gravado?**
Precisamos do `providerPaymentId` e do `pixCode` para persistir. O UUID local é
gerado antes e enviado como `reference`, o que permite correlacionar. Se o
gateway falhar, nada é gravado. Se a gravação falhar após a cobrança, o
pagamento duplicado é cancelado em modo best effort.

**Como evitar pagamento duplicado?**
Duas camadas: validação de `PENDING` existente e índice único parcial no banco.
Além disso, `Idempotency-Key` devolve o pagamento já criado sem chamar o
gateway. Não há retry automático no `POST`.

**Por que o pedido não vira `PAID` no `approve` direto?**
Toda atualização passa pelo service e pela máquina de estados. A transação
atualiza pagamento e pedido juntos. O `approve` do gateway é só a fonte externa;
a regra local continua sendo a autoridade.

**O que acontece se o gateway ficar fora?**
Criação e sincronização retornam `502`/`503` sem corromper o banco. O
cancelamento local continua funcionando e a chamada ao gateway é best effort.

**Por que a simulação usa o status da ação e não o `GET`?**
Porque o staging não persiste. Um `GET` posterior pode continuar retornando
`pending`. A ação devolve o resultado esperado; o `GET` é apenas confirmação
registrada no evento.

**Por que API key e não JWT?**
Não existe login, sessão ou níveis de usuário. JWT exigiria usuários, senha,
hash, emissão, expiração e refresh — complexidade que não agrega ao requisito de
pagamentos. A API key protege rotas administrativas de forma simples e
configurável.

**Por que não há `DELETE` de produto?**
Pedidos referenciam produtos e guardam snapshot. Excluir quebraria a
integridade e a rastreabilidade. `active: false` impede novos pedidos e preserva
o histórico.

**Por que PostgreSQL de teste separado?**
Para não misturar dados de desenvolvimento com a suíte e permitir que o CI use
um service container limpo. O `docker/init.sql` cria `aurora_test`; o setup
global aplica migrations e seed.

**Quais são as limitações?**
Staging sem persistência, sem webhook real (há apenas um receptor simulado
idempotente), sem autenticação de cliente, sem reembolso exposto, somente PIX e
sem deploy público. O `npm audit` também reporta vulnerabilidades transitivas do
tooling do Prisma 6, documentadas no README.

---

## 5. Trade-offs que eu aceitaria revisar

- Trocar o adapter fake por um contrato automatizado opcional contra o staging,
  executado apenas sob demanda (`RUN_GATEWAY_CONTRACT_TEST=true`).
- Ligar o webhook simulado ao provedor quando ele oferecer suporte real a
  notificações.
- Introduzir um outbox para eventos de pagamento se o volume justificar.
- Migrar para Prisma 7 quando houver tempo para adaptar ESM, `prisma.config.ts`
  e driver adapter.
- Adicionar observabilidade com métricas e tracing se o projeto for para
  produção.
