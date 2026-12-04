import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app';
import { prisma } from '../../src/shared/prisma';
import { ControllableGateway } from '../helpers/controllable-gateway';
import { disconnectDatabase } from '../helpers/db';

const TEST_PREFIX = 'task15-webhook';
const TEST_DOMAIN = '@task15-webhook.test';
const WEBHOOK_SECRET = 'task15-webhook-secret';

const gateway = new ControllableGateway();
const app = createApp({ paymentGateway: gateway, webhookSecret: WEBHOOK_SECRET });
const unconfiguredApp = createApp({
  paymentGateway: gateway,
  webhookSecret: '',
});

interface CreatedOrder {
  orderId: string;
  paymentId: string;
  providerPaymentId: string;
}

function newEventId(): string {
  return `${TEST_PREFIX}-${randomUUID()}`;
}

async function createOrderAndPayment(
  application = app,
): Promise<CreatedOrder> {
  const customer = await request(application)
    .post('/api/v1/customers')
    .send({
      name: 'Cliente Task 15 Webhook',
      email: `${TEST_PREFIX}-${randomUUID()}${TEST_DOMAIN}`,
    });

  expect(customer.status).toBe(201);

  const product = await request(application)
    .post('/api/v1/products')
    .send({
      name: `${TEST_PREFIX} product ${randomUUID()}`,
      description: 'Produto criado pela suíte de webhook.',
      priceInCents: 4990,
    });

  expect(product.status).toBe(201);

  const order = await request(application)
    .post('/api/v1/orders')
    .send({
      customerId: customer.body.id,
      items: [{ productId: product.body.id, quantity: 2 }],
    });

  expect(order.status).toBe(201);

  const payment = await request(application)
    .post(`/api/v1/orders/${order.body.id}/payments`)
    .send({ method: 'PIX' });

  expect(payment.status).toBe(201);

  return {
    orderId: order.body.id,
    paymentId: payment.body.id,
    providerPaymentId: payment.body.providerPaymentId,
  };
}

function sendWebhook(
  body: { eventId: string; providerPaymentId: string; status: string },
  options: { secret?: string; application?: typeof app } = {},
) {
  const application = options.application ?? app;
  const requestBuilder = request(application).post(
    '/api/v1/webhooks/juntos-sefaz',
  );

  if (options.secret !== undefined) {
    requestBuilder.set('x-webhook-secret', options.secret);
  }

  return requestBuilder.send(body);
}

async function deleteTestData(): Promise<void> {
  await prisma.webhookEvent.deleteMany({
    where: { eventId: { startsWith: TEST_PREFIX } },
  });

  const [customers, products] = await Promise.all([
    prisma.customer.findMany({
      where: { email: { endsWith: TEST_DOMAIN } },
      select: { id: true },
    }),
    prisma.product.findMany({
      where: { name: { startsWith: TEST_PREFIX } },
      select: { id: true },
    }),
  ]);

  const customerIds = customers.map((customer) => customer.id);
  const productIds = products.map((product) => product.id);

  const orders = await prisma.order.findMany({
    where: {
      OR: [
        { customerId: { in: customerIds } },
        { items: { some: { productId: { in: productIds } } } },
      ],
    },
    select: { id: true },
  });
  const orderIds = orders.map((order) => order.id);

  await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
}

describe('POST /api/v1/webhooks/juntos-sefaz', () => {
  beforeAll(deleteTestData);

  afterAll(async () => {
    await deleteTestData();
    await disconnectDatabase();
  });

  describe('authentication', () => {
    it('returns 503 when WEBHOOK_SECRET is not configured', async () => {
      const created = await createOrderAndPayment();

      const response = await sendWebhook(
        {
          eventId: newEventId(),
          providerPaymentId: created.providerPaymentId,
          status: 'approved',
        },
        { application: unconfiguredApp },
      );

      expect(response.status).toBe(503);
      expect(response.body.error.code).toBe('WEBHOOK_NOT_CONFIGURED');
    });

    it('returns 401 when the secret header is missing', async () => {
      const created = await createOrderAndPayment();

      const response = await sendWebhook({
        eventId: newEventId(),
        providerPaymentId: created.providerPaymentId,
        status: 'approved',
      });

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 401 when the secret header is wrong', async () => {
      const created = await createOrderAndPayment();

      const response = await sendWebhook(
        {
          eventId: newEventId(),
          providerPaymentId: created.providerPaymentId,
          status: 'approved',
        },
        { secret: 'wrong-secret' },
      );

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });
  });

  describe('processing', () => {
    it('approves the payment and marks the order as paid', async () => {
      const created = await createOrderAndPayment();
      const eventId = newEventId();

      const response = await sendWebhook(
        {
          eventId,
          providerPaymentId: created.providerPaymentId,
          status: 'approved',
        },
        { secret: WEBHOOK_SECRET },
      );

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        received: true,
        duplicate: false,
        paymentId: created.paymentId,
      });

      const payment = await request(app).get(
        `/api/v1/payments/${created.paymentId}`,
      );

      expect(payment.status).toBe(200);
      expect(payment.body.status).toBe('APPROVED');
      expect(payment.body.events[payment.body.events.length - 1]).toMatchObject({
        toStatus: 'APPROVED',
        source: 'WEBHOOK',
        metadata: { eventId },
      });

      const order = await request(app).get(`/api/v1/orders/${created.orderId}`);

      expect(order.status).toBe(200);
      expect(order.body.status).toBe('PAID');

      const stored = await prisma.webhookEvent.findUnique({
        where: { eventId },
      });

      expect(stored).toMatchObject({
        eventId,
        providerPaymentId: created.providerPaymentId,
        status: 'approved',
        paymentId: created.paymentId,
      });
    });

    it('ignores a repeated eventId without duplicating effects', async () => {
      const created = await createOrderAndPayment();
      const eventId = newEventId();
      const payload = {
        eventId,
        providerPaymentId: created.providerPaymentId,
        status: 'approved',
      };

      const first = await sendWebhook(payload, { secret: WEBHOOK_SECRET });

      expect(first.status).toBe(200);
      expect(first.body).toMatchObject({ received: true, duplicate: false });

      const second = await sendWebhook(
        { ...payload, status: 'declined' },
        { secret: WEBHOOK_SECRET },
      );

      expect(second.status).toBe(200);
      expect(second.body).toEqual({ received: true, duplicate: true });

      const payment = await request(app).get(
        `/api/v1/payments/${created.paymentId}`,
      );

      expect(payment.body.status).toBe('APPROVED');

      const order = await request(app).get(`/api/v1/orders/${created.orderId}`);

      expect(order.body.status).toBe('PAID');

      const events = await prisma.webhookEvent.count({ where: { eventId } });

      expect(events).toBe(1);
    });

    it('returns 409 ORDER_CANCELED when the order was canceled', async () => {
      const created = await createOrderAndPayment();

      const canceled = await request(app).post(
        `/api/v1/orders/${created.orderId}/cancel`,
      );

      expect(canceled.status).toBe(200);

      const eventId = newEventId();

      const response = await sendWebhook(
        {
          eventId,
          providerPaymentId: created.providerPaymentId,
          status: 'approved',
        },
        { secret: WEBHOOK_SECRET },
      );

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('ORDER_CANCELED');

      const order = await request(app).get(`/api/v1/orders/${created.orderId}`);

      expect(order.body.status).toBe('CANCELED');

      // The event marker is rolled back so a later retry is not ignored.
      const events = await prisma.webhookEvent.count({ where: { eventId } });

      expect(events).toBe(0);
    });

    it('returns 404 when the provider payment does not exist', async () => {
      const eventId = newEventId();

      const response = await sendWebhook(
        {
          eventId,
          providerPaymentId: `unknown-${randomUUID()}`,
          status: 'approved',
        },
        { secret: WEBHOOK_SECRET },
      );

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('PAYMENT_NOT_FOUND');

      const events = await prisma.webhookEvent.count({ where: { eventId } });

      expect(events).toBe(0);
    });

    it('validates the payload before processing', async () => {
      const response = await sendWebhook(
        {
          eventId: newEventId(),
          providerPaymentId: '',
          status: 'approved',
        },
        { secret: WEBHOOK_SECRET },
      );

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
