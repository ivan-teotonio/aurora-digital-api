import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app';
import { prisma } from '../../src/shared/prisma';
import {
  ControllableGateway,
} from '../helpers/controllable-gateway';
import { disconnectDatabase } from '../helpers/db';

const TEST_PREFIX = 'Task 09 Payment Product';
const TEST_DOMAIN = '@task09-payment.test';

const gateway = new ControllableGateway();
const app = createApp({ paymentGateway: gateway });
const simulationDisabledApp = createApp({
  paymentGateway: gateway,
  enableSimulation: false,
});
const securedApp = createApp({
  paymentGateway: gateway,
  apiKey: 'task09-secret',
});

interface OrderAndPayment {
  orderId: string;
  totalInCents: number;
  paymentId: string;
  providerPaymentId: string;
}

async function createOrderAndPayment(
  application = app,
): Promise<OrderAndPayment> {
  const customer = await request(application)
    .post('/api/v1/customers')
    .send({
      name: 'Cliente Task 09 Pagamento',
      email: `task09-payment-${randomUUID()}${TEST_DOMAIN}`,
    });

  expect(customer.status).toBe(201);

  const product = await request(application)
    .post('/api/v1/products')
    .send({
      name: `${TEST_PREFIX} ${randomUUID()}`,
      description: 'Produto criado pela suíte de status de pagamento.',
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
    totalInCents: order.body.totalInCents,
    paymentId: payment.body.id,
    providerPaymentId: payment.body.providerPaymentId,
  };
}

async function deleteTestData(): Promise<void> {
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

describe('payment status', () => {
  beforeAll(deleteTestData);

  afterAll(async () => {
    await deleteTestData();
    await disconnectDatabase();
  });

  describe('POST /api/v1/payments/:id/sync', () => {
    it('keeps a pending payment pending and updates lastSyncedAt', async () => {
      const created = await createOrderAndPayment();

      const response = await request(app).post(
        `/api/v1/payments/${created.paymentId}/sync`,
      );

      expect(response.status).toBe(200);
      expect(response.body.payment.status).toBe('PENDING');
      expect(response.body.order.status).toBe('PENDING_PAYMENT');
      expect(typeof response.body.payment.lastSyncedAt).toBe('string');

      const detail = await request(app).get(
        `/api/v1/payments/${created.paymentId}`,
      );

      expect(detail.body.events).toHaveLength(1);
    });

    it('approves the payment and pays the order', async () => {
      const created = await createOrderAndPayment();

      gateway.setStatus(created.providerPaymentId, 'approved');

      const response = await request(app).post(
        `/api/v1/payments/${created.paymentId}/sync`,
      );

      expect(response.status).toBe(200);
      expect(response.body.payment).toMatchObject({
        id: created.paymentId,
        status: 'APPROVED',
        providerStatus: 'approved',
      });
      expect(response.body.order).toMatchObject({
        id: created.orderId,
        status: 'PAID',
      });

      const order = await request(app).get(`/api/v1/orders/${created.orderId}`);
      expect(order.body.status).toBe('PAID');

      const detail = await request(app).get(
        `/api/v1/payments/${created.paymentId}`,
      );

      expect(detail.body.events).toHaveLength(2);
      expect(detail.body.events[1]).toMatchObject({
        fromStatus: 'PENDING',
        toStatus: 'APPROVED',
        source: 'GATEWAY',
      });
    });

    it('declines the payment and keeps the order pending', async () => {
      const created = await createOrderAndPayment();

      gateway.setStatus(created.providerPaymentId, 'declined');

      const response = await request(app).post(
        `/api/v1/payments/${created.paymentId}/sync`,
      );

      expect(response.status).toBe(200);
      expect(response.body.payment.status).toBe('DECLINED');
      expect(response.body.order.status).toBe('PENDING_PAYMENT');
    });

    it('ignores an unknown provider status without duplicating events', async () => {
      const created = await createOrderAndPayment();

      gateway.setStatus(created.providerPaymentId, 'in_review');

      const response = await request(app).post(
        `/api/v1/payments/${created.paymentId}/sync`,
      );

      expect(response.status).toBe(200);
      expect(response.body.payment.status).toBe('PENDING');
      expect(response.body.payment.lastSyncedAt).not.toBeNull();

      const detail = await request(app).get(
        `/api/v1/payments/${created.paymentId}`,
      );

      expect(detail.body.events).toHaveLength(1);
    });

    it('returns PAYMENT_NOT_FOUND for an unknown payment', async () => {
      const response = await request(app).post(
        `/api/v1/payments/${randomUUID()}/sync`,
      );

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('PAYMENT_NOT_FOUND');
    });

    it('keeps the local state when the gateway fails', async () => {
      const created = await createOrderAndPayment();

      gateway.failNextGet = true;

      const response = await request(app).post(
        `/api/v1/payments/${created.paymentId}/sync`,
      );

      expect(response.status).toBe(502);
      expect(response.body.error.code).toBe('PAYMENT_PROVIDER_UNAVAILABLE');

      const detail = await request(app).get(
        `/api/v1/payments/${created.paymentId}`,
      );

      expect(detail.body.status).toBe('PENDING');
      expect(detail.body.events).toHaveLength(1);
    });

    it('rejects an invalid transition and keeps the previous status', async () => {
      const created = await createOrderAndPayment();

      gateway.setStatus(created.providerPaymentId, 'approved');
      const approved = await request(app).post(
        `/api/v1/payments/${created.paymentId}/sync`,
      );
      expect(approved.status).toBe(200);

      gateway.setStatus(created.providerPaymentId, 'declined');
      const response = await request(app).post(
        `/api/v1/payments/${created.paymentId}/sync`,
      );

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('PAYMENT_INVALID_TRANSITION');

      const detail = await request(app).get(
        `/api/v1/payments/${created.paymentId}`,
      );

      expect(detail.body.status).toBe('APPROVED');

      const order = await request(app).get(`/api/v1/orders/${created.orderId}`);
      expect(order.body.status).toBe('PAID');
    });
  });

  describe('POST /api/v1/payments/:id/simulate', () => {
    it('approves the payment and pays the order', async () => {
      const created = await createOrderAndPayment();

      const response = await request(app)
        .post(`/api/v1/payments/${created.paymentId}/simulate`)
        .send({ outcome: 'APPROVED' });

      expect(response.status).toBe(200);
      expect(response.body.payment.status).toBe('APPROVED');
      expect(response.body.order.status).toBe('PAID');
      expect(gateway.approveCalls).toBeGreaterThan(0);

      const detail = await request(app).get(
        `/api/v1/payments/${created.paymentId}`,
      );

      expect(detail.body.events).toHaveLength(2);
      expect(detail.body.events[1]).toMatchObject({
        fromStatus: 'PENDING',
        toStatus: 'APPROVED',
        source: 'SIMULATION',
      });
    });

    it('declines the payment and keeps the order pending', async () => {
      const created = await createOrderAndPayment();

      const response = await request(app)
        .post(`/api/v1/payments/${created.paymentId}/simulate`)
        .send({ outcome: 'DECLINED' });

      expect(response.status).toBe(200);
      expect(response.body.payment.status).toBe('DECLINED');
      expect(response.body.order.status).toBe('PENDING_PAYMENT');
    });

    it('cancels the payment without canceling the order', async () => {
      const created = await createOrderAndPayment();

      const response = await request(app)
        .post(`/api/v1/payments/${created.paymentId}/simulate`)
        .send({ outcome: 'CANCELED' });

      expect(response.status).toBe(200);
      expect(response.body.payment.status).toBe('CANCELED');
      expect(response.body.order.status).toBe('PENDING_PAYMENT');
    });

    it('returns SIMULATION_DISABLED when simulation is off', async () => {
      const created = await createOrderAndPayment();

      const response = await request(simulationDisabledApp)
        .post(`/api/v1/payments/${created.paymentId}/simulate`)
        .send({ outcome: 'APPROVED' });

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('SIMULATION_DISABLED');
    });

    it('rejects an invalid outcome', async () => {
      const created = await createOrderAndPayment();

      const response = await request(app)
        .post(`/api/v1/payments/${created.paymentId}/simulate`)
        .send({ outcome: 'REFUNDED' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('requires the API key when it is configured', async () => {
      const created = await createOrderAndPayment();

      const missing = await request(securedApp)
        .post(`/api/v1/payments/${created.paymentId}/simulate`)
        .send({ outcome: 'APPROVED' });

      expect(missing.status).toBe(401);
      expect(missing.body.error.code).toBe('UNAUTHORIZED');

      const wrong = await request(securedApp)
        .post(`/api/v1/payments/${created.paymentId}/simulate`)
        .set('x-api-key', 'wrong-key')
        .send({ outcome: 'APPROVED' });

      expect(wrong.status).toBe(401);
      expect(wrong.body.error.code).toBe('UNAUTHORIZED');

      const valid = await request(securedApp)
        .post(`/api/v1/payments/${created.paymentId}/simulate`)
        .set('x-api-key', 'task09-secret')
        .send({ outcome: 'APPROVED' });

      expect(valid.status).toBe(200);
      expect(valid.body.payment.status).toBe('APPROVED');
    });

    it('keeps the local state when the gateway action fails', async () => {
      const created = await createOrderAndPayment();

      gateway.failNextApprove = true;

      const response = await request(app)
        .post(`/api/v1/payments/${created.paymentId}/simulate`)
        .send({ outcome: 'APPROVED' });

      expect(response.status).toBe(502);
      expect(response.body.error.code).toBe('PAYMENT_PROVIDER_UNAVAILABLE');

      const detail = await request(app).get(
        `/api/v1/payments/${created.paymentId}`,
      );

      expect(detail.body.status).toBe('PENDING');
    });

    it('returns PAYMENT_NOT_FOUND for an unknown payment', async () => {
      const response = await request(app)
        .post(`/api/v1/payments/${randomUUID()}/simulate`)
        .send({ outcome: 'APPROVED' });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('PAYMENT_NOT_FOUND');
    });
  });
});
