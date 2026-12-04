#!/usr/bin/env node
import 'dotenv/config';

import { randomUUID } from 'node:crypto';

const BASE_URL = (process.env.SMOKE_BASE_URL ?? 'http://localhost:3000').replace(
  /\/+$/,
  '',
);
const API_KEY = process.env.API_KEY ?? '';
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET ?? '';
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
  const idempotencyKey = `smoke-${runId}`;

  const health = await request('GET', '/health', { expectedStatus: 200 });

  assert(health?.status === 'ok', 'Health check não retornou status "ok"');

  const payment = await request('POST', '/api/v1/payments', {
    expectedStatus: 201,
    headers: { 'idempotency-key': idempotencyKey },
    body: {
      amountInCents: 4990,
      description: `Pagamento smoke ${runId.slice(0, 8)}`,
    },
  });

  assert(typeof payment?.id === 'string', 'Pagamento criado sem identificador');
  assert(payment.status === 'PENDING', `Status inesperado: ${payment.status}`);
  assert(
    typeof payment.providerPaymentId === 'string',
    'Pagamento criado sem referência no provedor',
  );
  assert(typeof payment.pixCode === 'string', 'Pagamento criado sem pixCode');

  const replay = await request('POST', '/api/v1/payments', {
    expectedStatus: 200,
    headers: { 'idempotency-key': idempotencyKey },
    body: { amountInCents: 4990 },
  });

  assert(replay.id === payment.id, 'Idempotência retornou outro pagamento');

  const simulation = await request(
    'POST',
    `/api/v1/payments/${payment.id}/simulate`,
    {
      expectedStatus: 200,
      body: { outcome: 'APPROVED' },
    },
  );

  assert(
    simulation?.status === 'APPROVED',
    `Pagamento não foi aprovado: ${simulation?.status}`,
  );

  const detail = await request('GET', `/api/v1/payments/${payment.id}`, {
    expectedStatus: 200,
  });

  assert(
    detail?.status === 'APPROVED',
    `Pagamento aprovado não foi persistido: ${detail?.status}`,
  );
  assert(
    Array.isArray(detail.events) && detail.events.length === 2,
    'Histórico do pagamento não registrou a transição',
  );

  if (WEBHOOK_SECRET) {
    const webhookPayment = await request('POST', '/api/v1/payments', {
      expectedStatus: 201,
      body: {
        amountInCents: 9990,
        description: `Webhook smoke ${runId.slice(0, 8)}`,
      },
    });
    const eventId = `smoke-${runId}`;
    const webhookBody = {
      eventId,
      providerPaymentId: webhookPayment.providerPaymentId,
      status: 'approved',
    };

    const webhook = await request('POST', '/api/v1/webhooks/juntos-sefaz', {
      expectedStatus: 200,
      headers: { 'x-webhook-secret': WEBHOOK_SECRET },
      body: webhookBody,
    });

    assert(
      webhook?.paymentId === webhookPayment.id,
      'Webhook não atualizou o pagamento esperado',
    );

    const duplicate = await request('POST', '/api/v1/webhooks/juntos-sefaz', {
      expectedStatus: 200,
      headers: { 'x-webhook-secret': WEBHOOK_SECRET },
      body: webhookBody,
    });

    assert(
      duplicate?.duplicate === true,
      'Webhook repetido não foi tratado como duplicado',
    );
  }

  return { paymentId: payment.id };
}

try {
  const result = await run();

  console.log('SMOKE OK');
  console.log(`pagamento=${result.paymentId}`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);

  console.error(`SMOKE FAILED: ${message}`);
  process.exitCode = 1;
}
