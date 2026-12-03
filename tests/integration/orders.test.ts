import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app';
import { prisma } from '../../src/shared/prisma';
import { disconnectDatabase } from '../helpers/db';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TEST_PREFIX = 'Task 06 Product';
const TEST_DOMAIN = '@task06.test';

const app = createApp();

async function createCustomer(overrides: Record<string, unknown> = {}) {
  const response = await request(app)
    .post('/api/v1/customers')
    .send({
      name: 'Cliente Task 06',
      email: `task06-${randomUUID()}${TEST_DOMAIN}`,
      ...overrides,
    });

  expect(response.status).toBe(201);
  return response.body as { id: string };
}

async function createProduct(
  priceInCents: number,
  overrides: Record<string, unknown> = {},
) {
  const response = await request(app)
    .post('/api/v1/products')
    .send({
      name: `${TEST_PREFIX} ${randomUUID()}`,
      description: 'Produto criado pela suíte de pedidos.',
      priceInCents,
      ...overrides,
    });

  expect(response.status).toBe(201);
  return response.body as {
    id: string;
    name: string;
    priceInCents: number;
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

  if (customerIds.length > 0 || productIds.length > 0) {
    await prisma.order.deleteMany({
      where: {
        OR: [
          { customerId: { in: customerIds } },
          { items: { some: { productId: { in: productIds } } } },
        ],
      },
    });
  }

  await prisma.product.deleteMany({
    where: { id: { in: productIds } },
  });
  await prisma.customer.deleteMany({
    where: { id: { in: customerIds } },
  });
}

describe('orders', () => {
  beforeAll(deleteTestData);

  afterAll(async () => {
    await deleteTestData();
    await disconnectDatabase();
  });

  describe('POST /api/v1/orders', () => {
    it('creates an order with server-side total and price snapshots', async () => {
      const customer = await createCustomer();
      const firstProduct = await createProduct(4990);
      const secondProduct = await createProduct(9990);

      const response = await request(app)
        .post('/api/v1/orders')
        .send({
          customerId: customer.id,
          items: [
            { productId: firstProduct.id, quantity: 1 },
            { productId: secondProduct.id, quantity: 2 },
          ],
        });

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        customerId: customer.id,
        status: 'PENDING_PAYMENT',
        totalInCents: 4990 + 9990 * 2,
      });
      expect(response.body.id).toMatch(UUID_PATTERN);
      expect(typeof response.body.createdAt).toBe('string');
      expect(response.body.items).toHaveLength(2);

      expect(response.body.items).toContainEqual(
        expect.objectContaining({
          productId: firstProduct.id,
          productName: firstProduct.name,
          unitPriceInCents: 4990,
          quantity: 1,
        }),
      );
      expect(response.body.items).toContainEqual(
        expect.objectContaining({
          productId: secondProduct.id,
          productName: secondProduct.name,
          unitPriceInCents: 9990,
          quantity: 2,
        }),
      );
    });

    it('sums repeated products into a single item', async () => {
      const customer = await createCustomer();
      const product = await createProduct(2500);

      const response = await request(app)
        .post('/api/v1/orders')
        .send({
          customerId: customer.id,
          items: [
            { productId: product.id, quantity: 1 },
            { productId: product.id, quantity: 2 },
          ],
        });

      expect(response.status).toBe(201);
      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0]).toMatchObject({
        productId: product.id,
        quantity: 3,
        unitPriceInCents: 2500,
      });
      expect(response.body.totalInCents).toBe(7500);
    });

    it('returns CUSTOMER_NOT_FOUND for an unknown customer', async () => {
      const product = await createProduct(4990);

      const response = await request(app)
        .post('/api/v1/orders')
        .send({
          customerId: randomUUID(),
          items: [{ productId: product.id, quantity: 1 }],
        });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('CUSTOMER_NOT_FOUND');
    });

    it('returns PRODUCT_NOT_FOUND when a product does not exist', async () => {
      const customer = await createCustomer();

      const response = await request(app)
        .post('/api/v1/orders')
        .send({
          customerId: customer.id,
          items: [{ productId: randomUUID(), quantity: 1 }],
        });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('PRODUCT_NOT_FOUND');
    });

    it('rejects an inactive product', async () => {
      const customer = await createCustomer();
      const product = await createProduct(4990);

      await request(app)
        .patch(`/api/v1/products/${product.id}`)
        .send({ active: false });

      const response = await request(app)
        .post('/api/v1/orders')
        .send({
          customerId: customer.id,
          items: [{ productId: product.id, quantity: 1 }],
        });

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe('PRODUCT_INACTIVE');
    });

    it('rejects an empty items list', async () => {
      const customer = await createCustomer();

      const response = await request(app)
        .post('/api/v1/orders')
        .send({ customerId: customer.id, items: [] });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(response.body.error.details).toContainEqual(
        expect.objectContaining({ field: 'items' }),
      );
    });

    it('rejects quantity zero', async () => {
      const customer = await createCustomer();
      const product = await createProduct(4990);

      const response = await request(app)
        .post('/api/v1/orders')
        .send({
          customerId: customer.id,
          items: [{ productId: product.id, quantity: 0 }],
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects quantity above the limit', async () => {
      const customer = await createCustomer();
      const product = await createProduct(4990);

      const response = await request(app)
        .post('/api/v1/orders')
        .send({
          customerId: customer.id,
          items: [{ productId: product.id, quantity: 100 }],
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects a non-UUID customer id', async () => {
      const response = await request(app)
        .post('/api/v1/orders')
        .send({
          customerId: 'not-a-uuid',
          items: [{ productId: randomUUID(), quantity: 1 }],
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('snapshot behavior', () => {
    it('keeps the price snapshot after the product changes', async () => {
      const customer = await createCustomer();
      const product = await createProduct(4990);

      const created = await request(app)
        .post('/api/v1/orders')
        .send({
          customerId: customer.id,
          items: [{ productId: product.id, quantity: 2 }],
        });

      expect(created.status).toBe(201);

      await request(app)
        .patch(`/api/v1/products/${product.id}`)
        .send({ priceInCents: 12000, name: `${TEST_PREFIX} Renomeado` });

      const response = await request(app).get(
        `/api/v1/orders/${created.body.id}`,
      );

      expect(response.status).toBe(200);
      expect(response.body.totalInCents).toBe(9980);
      expect(response.body.items[0]).toMatchObject({
        productId: product.id,
        productName: product.name,
        unitPriceInCents: 4990,
        quantity: 2,
      });
    });
  });

  describe('GET /api/v1/orders', () => {
    it('filters by customerId and status', async () => {
      const firstCustomer = await createCustomer();
      const secondCustomer = await createCustomer();
      const product = await createProduct(4990);

      const firstOrder = await request(app)
        .post('/api/v1/orders')
        .send({
          customerId: firstCustomer.id,
          items: [{ productId: product.id, quantity: 1 }],
        });
      const secondOrder = await request(app)
        .post('/api/v1/orders')
        .send({
          customerId: secondCustomer.id,
          items: [{ productId: product.id, quantity: 1 }],
        });

      await prisma.order.update({
        where: { id: secondOrder.body.id },
        data: { status: 'CANCELED' },
      });

      const byCustomer = await request(app)
        .get('/api/v1/orders')
        .query({ customerId: firstCustomer.id, pageSize: 100 });

      expect(byCustomer.status).toBe(200);
      expect(byCustomer.body.meta.total).toBe(1);
      expect(byCustomer.body.data[0].id).toBe(firstOrder.body.id);

      const byStatus = await request(app)
        .get('/api/v1/orders')
        .query({
          customerId: secondCustomer.id,
          status: 'CANCELED',
          pageSize: 100,
        });

      expect(byStatus.status).toBe(200);
      expect(byStatus.body.meta.total).toBe(1);
      expect(byStatus.body.data[0].id).toBe(secondOrder.body.id);
    });

    it('rejects an invalid status filter', async () => {
      const response = await request(app)
        .get('/api/v1/orders')
        .query({ status: 'INVALID' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects invalid pagination values', async () => {
      const response = await request(app)
        .get('/api/v1/orders')
        .query({ pageSize: 101 });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/v1/orders/:id', () => {
    it('returns order details with customer, items and payments', async () => {
      const customer = await createCustomer();
      const product = await createProduct(4990);

      const created = await request(app)
        .post('/api/v1/orders')
        .send({
          customerId: customer.id,
          items: [{ productId: product.id, quantity: 1 }],
        });

      const response = await request(app).get(
        `/api/v1/orders/${created.body.id}`,
      );

      expect(response.status).toBe(200);
      expect(response.body.id).toBe(created.body.id);
      expect(response.body.customer).toMatchObject({
        id: customer.id,
        name: 'Cliente Task 06',
      });
      expect(response.body.items).toHaveLength(1);
      expect(response.body.payments).toEqual([]);
    });

    it('returns ORDER_NOT_FOUND for an unknown id', async () => {
      const response = await request(app).get(
        `/api/v1/orders/${randomUUID()}`,
      );

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('ORDER_NOT_FOUND');
      expect(typeof response.body.error.requestId).toBe('string');
    });

    it('rejects a malformed id', async () => {
      const response = await request(app).get('/api/v1/orders/not-a-uuid');

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
