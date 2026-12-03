import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app';
import { FakePaymentGateway } from '../../src/integrations/fake-payment.gateway';
import {
  PaymentProviderError,
  type CreatePaymentInput,
  type ProviderPayment,
} from '../../src/integrations/payment-gateway';
import { prisma } from '../../src/shared/prisma';
import { disconnectDatabase } from '../helpers/db';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TEST_PREFIX = 'Task 08 Product';
const TEST_DOMAIN = '@task08.test';

class RecordingGateway extends FakePaymentGateway {
  createCalls = 0;
  failNextCreate = false;

  override async createPayment(input: CreatePaymentInput): Promise<ProviderPayment> {
    this.createCalls += 1;

    if (this.failNextCreate) {
      throw new PaymentProviderError(
        'PAYMENT_PROVIDER_UNAVAILABLE',
        502,
        'Tempo de resposta do gateway de pagamento esgotado',
      );
    }

    return super.createPayment(input);
  }
}

const gateway = new RecordingGateway();
const app = createApp({ paymentGateway: gateway });

interface CreatedOrder {
  id: string;
  customerId: string;
  totalInCents: number;
}

async function createCustomer(): Promise<{ id: string }> {
  const response = await request(app)
    .post('/api/v1/customers')
    .send({
      name: 'Cliente Task 08',
      email: `task08-${randomUUID()}${TEST_DOMAIN}`,
    });

  expect(response.status).toBe(201);
  return response.body as { id: string };
}

async function createProduct(priceInCents: number): Promise<{ id: string }> {
  const response = await request(app)
    .post('/api/v1/products')
    .send({
      name: `${TEST_PREFIX} ${randomUUID()}`,
      description: 'Produto criado pela suíte de pagamentos.',
      priceInCents,
    });

  expect(response.status).toBe(201);
  return response.body as { id: string };
}

async function createPendingOrder(priceInCents = 4990): Promise<CreatedOrder> {
  const customer = await createCustomer();
  const product = await createProduct(priceInCents);

  const response = await request(app)
    .post('/api/v1/orders')
    .send({
      customerId: customer.id,
      items: [{ productId: product.id, quantity: 2 }],
    });

  expect(response.status).toBe(201);

  return response.body as CreatedOrder;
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

describe('payments', () => {
  beforeAll(deleteTestData);

  afterAll(async () => {
    await deleteTestData();
    await disconnectDatabase();
  });

  describe('POST /api/v1/orders/:id/payments', () => {
    it('creates a PIX payment and an initial event', async () => {
      const order = await createPendingOrder(4990);

      const response = await request(app)
        .post(`/api/v1/orders/${order.id}/payments`)
        .send({ method: 'PIX' });

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        orderId: order.id,
        method: 'PIX',
        status: 'PENDING',
        amountInCents: order.totalInCents,
        provider: 'fake',
      });
      expect(response.body.id).toMatch(UUID_PATTERN);
      expect(typeof response.body.providerPaymentId).toBe('string');
      expect(typeof response.body.pixCode).toBe('string');
      expect(response.body.pixCode).toContain(response.body.providerPaymentId);

      const detail = await request(app).get(
        `/api/v1/payments/${response.body.id}`,
      );

      expect(detail.status).toBe(200);
      expect(detail.body.events).toHaveLength(1);
      expect(detail.body.events[0]).toMatchObject({
        fromStatus: null,
        toStatus: 'PENDING',
        source: 'API',
      });
    });

    it('defaults the method to PIX when the body is omitted', async () => {
      const order = await createPendingOrder();

      const response = await request(app).post(
        `/api/v1/orders/${order.id}/payments`,
      );

      expect(response.status).toBe(201);
      expect(response.body.method).toBe('PIX');
    });

    it('rejects a second payment while one is pending', async () => {
      const order = await createPendingOrder();

      const first = await request(app)
        .post(`/api/v1/orders/${order.id}/payments`)
        .send({ method: 'PIX' });

      expect(first.status).toBe(201);

      const second = await request(app)
        .post(`/api/v1/orders/${order.id}/payments`)
        .send({ method: 'PIX' });

      expect(second.status).toBe(409);
      expect(second.body.error.code).toBe('PAYMENT_ALREADY_PENDING');
      expect(second.body.error.details.paymentId).toBe(first.body.id);
    });

    it('replays the payment for a repeated Idempotency-Key without calling the gateway', async () => {
      const order = await createPendingOrder();
      const key = `sequential-${randomUUID()}`;
      const callsBefore = gateway.createCalls;

      const first = await request(app)
        .post(`/api/v1/orders/${order.id}/payments`)
        .set('Idempotency-Key', key)
        .send({ method: 'PIX' });

      const second = await request(app)
        .post(`/api/v1/orders/${order.id}/payments`)
        .set('Idempotency-Key', key)
        .send({ method: 'PIX' });

      expect(first.status).toBe(201);
      expect(second.status).toBe(200);
      expect(second.body.id).toBe(first.body.id);
      expect(gateway.createCalls - callsBefore).toBe(1);

      const count = await prisma.payment.count({
        where: { orderId: order.id, idempotencyKey: key },
      });

      expect(count).toBe(1);
    });

    it('keeps a single payment for concurrent requests with the same Idempotency-Key', async () => {
      const order = await createPendingOrder();
      const key = `concurrent-${randomUUID()}`;

      const responses = await Promise.all([
        request(app)
          .post(`/api/v1/orders/${order.id}/payments`)
          .set('Idempotency-Key', key)
          .send({ method: 'PIX' }),
        request(app)
          .post(`/api/v1/orders/${order.id}/payments`)
          .set('Idempotency-Key', key)
          .send({ method: 'PIX' }),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([
        200, 201,
      ]);
      expect(responses[0].body.id).toBe(responses[1].body.id);

      const count = await prisma.payment.count({
        where: { orderId: order.id, idempotencyKey: key },
      });

      expect(count).toBe(1);
    });

    it('returns ORDER_NOT_FOUND for an unknown order', async () => {
      const response = await request(app)
        .post(`/api/v1/orders/${randomUUID()}/payments`)
        .send({ method: 'PIX' });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('ORDER_NOT_FOUND');
    });

    it.each(['PAID', 'CANCELED'] as const)(
      'returns ORDER_NOT_PAYABLE for a %s order',
      async (status) => {
        const order = await createPendingOrder();

        await prisma.order.update({
          where: { id: order.id },
          data: { status },
        });

        const response = await request(app)
          .post(`/api/v1/orders/${order.id}/payments`)
          .send({ method: 'PIX' });

        expect(response.status).toBe(409);
        expect(response.body.error.code).toBe('ORDER_NOT_PAYABLE');
      },
    );

    it('maps a gateway timeout to 502 and persists nothing', async () => {
      const order = await createPendingOrder();

      gateway.failNextCreate = true;

      try {
        const response = await request(app)
          .post(`/api/v1/orders/${order.id}/payments`)
          .send({ method: 'PIX' });

        expect(response.status).toBe(502);
        expect(response.body.error.code).toBe(
          'PAYMENT_PROVIDER_UNAVAILABLE',
        );
      } finally {
        gateway.failNextCreate = false;
      }

      const count = await prisma.payment.count({
        where: { orderId: order.id },
      });

      expect(count).toBe(0);
    });

    it('rejects a non-UUID order id', async () => {
      const response = await request(app)
        .post('/api/v1/orders/not-a-uuid/payments')
        .send({ method: 'PIX' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects an unsupported method', async () => {
      const order = await createPendingOrder();

      const response = await request(app)
        .post(`/api/v1/orders/${order.id}/payments`)
        .send({ method: 'BOLETO' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects an Idempotency-Key longer than 100 characters', async () => {
      const order = await createPendingOrder();

      const response = await request(app)
        .post(`/api/v1/orders/${order.id}/payments`)
        .set('Idempotency-Key', 'x'.repeat(101))
        .send({ method: 'PIX' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/v1/payments/:id', () => {
    it('returns PAYMENT_NOT_FOUND for an unknown id', async () => {
      const response = await request(app).get(
        `/api/v1/payments/${randomUUID()}`,
      );

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('PAYMENT_NOT_FOUND');
    });

    it('rejects a malformed id', async () => {
      const response = await request(app).get('/api/v1/payments/not-a-uuid');

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/v1/payments', () => {
    it('filters by status and orderId with pagination', async () => {
      const firstOrder = await createPendingOrder();
      const secondOrder = await createPendingOrder();

      const firstPayment = await request(app)
        .post(`/api/v1/orders/${firstOrder.id}/payments`)
        .send({ method: 'PIX' });
      await request(app)
        .post(`/api/v1/orders/${secondOrder.id}/payments`)
        .send({ method: 'PIX' });

      expect(firstPayment.status).toBe(201);

      const response = await request(app)
        .get('/api/v1/payments')
        .query({
          orderId: firstOrder.id,
          status: 'PENDING',
          pageSize: 100,
        });

      expect(response.status).toBe(200);
      expect(response.body.meta.total).toBe(1);
      expect(response.body.data[0].id).toBe(firstPayment.body.id);

      const byStatus = await request(app)
        .get('/api/v1/payments')
        .query({ status: 'APPROVED', pageSize: 100 });

      expect(byStatus.status).toBe(200);
      expect(byStatus.body.data).toEqual([]);
    });

    it('rejects invalid filters', async () => {
      const invalidStatus = await request(app)
        .get('/api/v1/payments')
        .query({ status: 'UNKNOWN' });

      expect(invalidStatus.status).toBe(400);
      expect(invalidStatus.body.error.code).toBe('VALIDATION_ERROR');

      const invalidOrder = await request(app)
        .get('/api/v1/payments')
        .query({ orderId: 'not-a-uuid' });

      expect(invalidOrder.status).toBe(400);
      expect(invalidOrder.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
