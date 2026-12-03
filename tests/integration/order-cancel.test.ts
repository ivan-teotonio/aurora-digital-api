import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app';
import { prisma } from '../../src/shared/prisma';
import {
  ControllableGateway,
} from '../helpers/controllable-gateway';
import { disconnectDatabase } from '../helpers/db';

const TEST_PREFIX = 'Task 09 Cancel Product';
const TEST_DOMAIN = '@task09-cancel.test';

const gateway = new ControllableGateway();
const app = createApp({ paymentGateway: gateway });

interface CreatedOrder {
  orderId: string;
  paymentId?: string;
  providerPaymentId?: string;
}

async function createOrder(
  withPayment = false,
): Promise<CreatedOrder> {
  const customer = await request(app)
    .post('/api/v1/customers')
    .send({
      name: 'Cliente Task 09 Cancelamento',
      email: `task09-cancel-${randomUUID()}${TEST_DOMAIN}`,
    });

  expect(customer.status).toBe(201);

  const product = await request(app)
    .post('/api/v1/products')
    .send({
      name: `${TEST_PREFIX} ${randomUUID()}`,
      description: 'Produto criado pela suíte de cancelamento.',
      priceInCents: 4990,
    });

  expect(product.status).toBe(201);

  const order = await request(app)
    .post('/api/v1/orders')
    .send({
      customerId: customer.body.id,
      items: [{ productId: product.body.id, quantity: 1 }],
    });

  expect(order.status).toBe(201);

  if (!withPayment) {
    return { orderId: order.body.id };
  }

  const payment = await request(app)
    .post(`/api/v1/orders/${order.body.id}/payments`)
    .send({ method: 'PIX' });

  expect(payment.status).toBe(201);

  return {
    orderId: order.body.id,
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

describe('order cancellation', () => {
  beforeAll(deleteTestData);

  afterAll(async () => {
    await deleteTestData();
    await disconnectDatabase();
  });

  describe('POST /api/v1/orders/:id/cancel', () => {
    it('cancels a pending order without payments', async () => {
      const created = await createOrder(false);

      const response = await request(app).post(
        `/api/v1/orders/${created.orderId}/cancel`,
      );

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('CANCELED');
      expect(response.body.payments).toEqual([]);
    });

    it('cancels the order and its pending payment', async () => {
      const created = await createOrder(true);
      const callsBefore = gateway.cancelCalls;

      const response = await request(app).post(
        `/api/v1/orders/${created.orderId}/cancel`,
      );

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('CANCELED');
      expect(response.body.payments).toHaveLength(1);
      expect(response.body.payments[0]).toMatchObject({
        id: created.paymentId,
        status: 'CANCELED',
      });
      expect(response.body.payments[0].events).toHaveLength(2);
      expect(response.body.payments[0].events[1]).toMatchObject({
        fromStatus: 'PENDING',
        toStatus: 'CANCELED',
        source: 'API',
      });
      expect(gateway.cancelCalls - callsBefore).toBe(1);
    });

    it('keeps the local cancellation when the gateway cancel fails', async () => {
      const created = await createOrder(true);

      gateway.failNextCancel = true;

      const response = await request(app).post(
        `/api/v1/orders/${created.orderId}/cancel`,
      );

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('CANCELED');
      expect(response.body.payments[0].status).toBe('CANCELED');
    });

    it('is idempotent for an already canceled order', async () => {
      const created = await createOrder(false);

      await request(app).post(`/api/v1/orders/${created.orderId}/cancel`);

      const response = await request(app).post(
        `/api/v1/orders/${created.orderId}/cancel`,
      );

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('CANCELED');
    });

    it('returns ORDER_NOT_CANCELABLE for a paid order', async () => {
      const created = await createOrder(false);

      await prisma.order.update({
        where: { id: created.orderId },
        data: { status: 'PAID' },
      });

      const response = await request(app).post(
        `/api/v1/orders/${created.orderId}/cancel`,
      );

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('ORDER_NOT_CANCELABLE');
    });

    it('rejects a late approval after cancellation', async () => {
      const created = await createOrder(true);

      const canceled = await request(app).post(
        `/api/v1/orders/${created.orderId}/cancel`,
      );
      expect(canceled.status).toBe(200);

      gateway.setStatus(
        created.providerPaymentId as string,
        'approved',
      );

      const response = await request(app).post(
        `/api/v1/payments/${created.paymentId}/sync`,
      );

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('ORDER_CANCELED');

      const order = await request(app).get(`/api/v1/orders/${created.orderId}`);
      expect(order.body.status).toBe('CANCELED');

      const payment = await request(app).get(
        `/api/v1/payments/${created.paymentId}`,
      );
      expect(payment.body.status).toBe('CANCELED');
    });

    it('returns ORDER_NOT_FOUND for an unknown order', async () => {
      const response = await request(app).post(
        `/api/v1/orders/${randomUUID()}/cancel`,
      );

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('ORDER_NOT_FOUND');
    });

    it('rejects a malformed order id', async () => {
      const response = await request(app).post(
        '/api/v1/orders/not-a-uuid/cancel',
      );

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
