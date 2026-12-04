#!/usr/bin/env node
import 'dotenv/config';

import { randomUUID } from 'node:crypto';

const BASE_URL = (process.env.SMOKE_BASE_URL ?? 'http://localhost:3000').replace(
  /\/+$/,
  '',
);
const API_KEY = process.env.API_KEY ?? '';
const TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS ?? 15_000);

class SmokeError extends Error {}

function assert(condition, message) {
  if (!condition) {
    throw new SmokeError(message);
  }
}

function preview(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);

  return text.length > 300 ? `${text.slice(0, 300)}...` : text;
}

async function request(method, path, options = {}) {
  const { body, expectedStatus, headers = {} } = options;
  const requestHeaders = { ...headers };

  if (API_KEY) {
    requestHeaders['x-api-key'] = API_KEY;
  }

  if (body !== undefined) {
    requestHeaders['content-type'] = 'application/json';
  }

  let response;

  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    throw new SmokeError(`${method} ${path} não respondeu: ${reason}`);
  }

  const rawBody = await response.text();
  let parsedBody;

  try {
    parsedBody = rawBody.length > 0 ? JSON.parse(rawBody) : undefined;
  } catch {
    parsedBody = rawBody;
  }

  if (expectedStatus !== undefined && response.status !== expectedStatus) {
    throw new SmokeError(
      `${method} ${path} retornou HTTP ${response.status} (esperado ${expectedStatus}): ${preview(parsedBody)}`,
    );
  }

  if (!response.ok) {
    throw new SmokeError(
      `${method} ${path} retornou HTTP ${response.status}: ${preview(parsedBody)}`,
    );
  }

  return parsedBody;
}

async function run() {
  const runId = randomUUID();
  const label = runId.slice(0, 8);

  const health = await request('GET', '/health', { expectedStatus: 200 });

  assert(health?.status === 'ok', 'Health check não retornou status "ok"');

  const product = await request('POST', '/api/v1/products', {
    expectedStatus: 201,
    body: {
      name: `Smoke ${label}`,
      description: 'Produto criado pelo smoke test.',
      priceInCents: 4990,
    },
  });

  assert(
    typeof product?.id === 'string',
    'Produto criado sem identificador',
  );

  const customer = await request('POST', '/api/v1/customers', {
    expectedStatus: 201,
    body: {
      name: `Smoke Cliente ${label}`,
      email: `smoke-${runId}@example.com`,
    },
  });

  assert(
    typeof customer?.id === 'string',
    'Cliente criado sem identificador',
  );

  const order = await request('POST', '/api/v1/orders', {
    expectedStatus: 201,
    body: {
      customerId: customer.id,
      items: [{ productId: product.id, quantity: 2 }],
    },
  });

  assert(typeof order?.id === 'string', 'Pedido criado sem identificador');
  assert(
    order.totalInCents === 9980,
    `Total do pedido inesperado: ${order.totalInCents}`,
  );

  const payment = await request(
    'POST',
    `/api/v1/orders/${order.id}/payments`,
    {
      expectedStatus: 201,
      headers: { 'idempotency-key': `smoke-${runId}` },
      body: { method: 'PIX' },
    },
  );

  assert(
    typeof payment?.id === 'string',
    'Pagamento criado sem identificador',
  );
  assert(
    typeof payment.providerPaymentId === 'string',
    'Pagamento criado sem referência no provedor',
  );

  const simulation = await request(
    'POST',
    `/api/v1/payments/${payment.id}/simulate`,
    {
      expectedStatus: 200,
      body: { outcome: 'APPROVED' },
    },
  );

  assert(
    simulation?.payment?.status === 'APPROVED',
    `Pagamento não foi aprovado: ${simulation?.payment?.status}`,
  );

  const paidOrder = await request('GET', `/api/v1/orders/${order.id}`, {
    expectedStatus: 200,
  });

  assert(
    paidOrder?.status === 'PAID',
    `Pedido não foi marcado como PAID: ${paidOrder?.status}`,
  );

  return { orderId: order.id, paymentId: payment.id };
}

try {
  const result = await run();

  console.log('SMOKE OK');
  console.log(`pedido=${result.orderId} pagamento=${result.paymentId}`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);

  console.error(`SMOKE FAILED: ${message}`);
  process.exitCode = 1;
}
