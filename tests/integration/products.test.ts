import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app';
import { prisma } from '../../src/shared/prisma';
import { disconnectDatabase } from '../helpers/db';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TEST_PREFIX = 'Task 04 Product';

const app = createApp();

function buildProduct(overrides: Record<string, unknown> = {}) {
  return {
    name: `${TEST_PREFIX} ${randomUUID()}`,
    description: 'Produto criado pela suíte de integração.',
    priceInCents: 4990,
    ...overrides,
  };
}

async function deleteTestProducts(): Promise<void> {
  await prisma.product.deleteMany({
    where: { name: { startsWith: TEST_PREFIX } },
  });
}

describe('products', () => {
  beforeAll(deleteTestProducts);

  afterAll(async () => {
    await deleteTestProducts();
    await disconnectDatabase();
  });

  describe('POST /api/v1/products', () => {
    it('creates a product with server defaults', async () => {
      const payload = buildProduct();

      const response = await request(app)
        .post('/api/v1/products')
        .send(payload);

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        name: payload.name,
        description: payload.description,
        priceInCents: 4990,
        active: true,
      });
      expect(response.body.id).toMatch(UUID_PATTERN);
      expect(typeof response.body.createdAt).toBe('string');
      expect(typeof response.body.updatedAt).toBe('string');
    });

    it('rejects a non-positive price', async () => {
      const response = await request(app)
        .post('/api/v1/products')
        .send(buildProduct({ priceInCents: 0 }));

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(response.body.error.details).toContainEqual(
        expect.objectContaining({ field: 'priceInCents' }),
      );
    });

    it('rejects a name shorter than two characters', async () => {
      const response = await request(app)
        .post('/api/v1/products')
        .send(buildProduct({ name: 'A' }));

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(response.body.error.details).toContainEqual(
        expect.objectContaining({ field: 'name' }),
      );
    });

    it('rejects a non-integer price', async () => {
      const response = await request(app)
        .post('/api/v1/products')
        .send(buildProduct({ priceInCents: 49.9 }));

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/v1/products', () => {
    it('lists products with pagination metadata', async () => {
      const first = await request(app)
        .post('/api/v1/products')
        .send(buildProduct({ name: `${TEST_PREFIX} Listagem A` }));

      expect(first.status).toBe(201);

      const response = await request(app)
        .get('/api/v1/products')
        .query({ search: `${TEST_PREFIX} Listagem`, page: 1, pageSize: 10 });

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body.data)).toBe(true);
      expect(response.body.meta).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 1,
        totalPages: 1,
      });
      expect(response.body.data[0].id).toBe(first.body.id);
    });

    it('filters by active status', async () => {
      const active = await request(app)
        .post('/api/v1/products')
        .send(buildProduct({ name: `${TEST_PREFIX} Ativo` }));

      const inactive = await request(app)
        .post('/api/v1/products')
        .send(buildProduct({ name: `${TEST_PREFIX} Inativo` }));

      await request(app)
        .patch(`/api/v1/products/${inactive.body.id}`)
        .send({ active: false });

      const activeResponse = await request(app)
        .get('/api/v1/products')
        .query({ search: `${TEST_PREFIX} Ativo`, active: 'true' });

      const inactiveResponse = await request(app)
        .get('/api/v1/products')
        .query({ search: `${TEST_PREFIX} Inativo`, active: 'true' });

      expect(activeResponse.status).toBe(200);
      expect(activeResponse.body.data).toHaveLength(1);
      expect(activeResponse.body.data[0].id).toBe(active.body.id);

      expect(inactiveResponse.status).toBe(200);
      expect(inactiveResponse.body.data).toHaveLength(0);
    });

    it('searches by name and description, ignoring case', async () => {
      const byName = await request(app)
        .post('/api/v1/products')
        .send(
          buildProduct({
            name: `${TEST_PREFIX} Busca AZUL`,
            description: 'Sem palavra-chave no texto.',
          }),
        );

      const byDescription = await request(app)
        .post('/api/v1/products')
        .send(
          buildProduct({
            name: `${TEST_PREFIX} Busca Verde`,
            description: 'Conteúdo sobre node.js e testes.',
          }),
        );

      const nameResponse = await request(app)
        .get('/api/v1/products')
        .query({ search: 'azul', pageSize: 100 });
      const descriptionResponse = await request(app)
        .get('/api/v1/products')
        .query({ search: 'NODE.JS', pageSize: 100 });

      expect(nameResponse.status).toBe(200);
      expect(nameResponse.body.data.map((p: { id: string }) => p.id)).toContain(
        byName.body.id,
      );

      expect(descriptionResponse.status).toBe(200);
      expect(
        descriptionResponse.body.data.map((p: { id: string }) => p.id),
      ).toContain(byDescription.body.id);
    });

    it('rejects invalid pagination values', async () => {
      const response = await request(app)
        .get('/api/v1/products')
        .query({ page: 0 });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/v1/products/:id', () => {
    it('returns a product by id', async () => {
      const created = await request(app)
        .post('/api/v1/products')
        .send(buildProduct());

      const response = await request(app).get(
        `/api/v1/products/${created.body.id}`,
      );

      expect(response.status).toBe(200);
      expect(response.body.id).toBe(created.body.id);
      expect(response.body.name).toBe(created.body.name);
    });

    it('returns PRODUCT_NOT_FOUND for an unknown id', async () => {
      const response = await request(app).get(
        `/api/v1/products/${randomUUID()}`,
      );

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('PRODUCT_NOT_FOUND');
      expect(typeof response.body.error.requestId).toBe('string');
    });

    it('rejects a malformed id', async () => {
      const response = await request(app).get('/api/v1/products/not-a-uuid');

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('PATCH /api/v1/products/:id', () => {
    it('deactivates a product without deleting it', async () => {
      const created = await request(app)
        .post('/api/v1/products')
        .send(buildProduct());

      const response = await request(app)
        .patch(`/api/v1/products/${created.body.id}`)
        .send({ active: false });

      expect(response.status).toBe(200);
      expect(response.body.active).toBe(false);

      const stored = await prisma.product.findUnique({
        where: { id: created.body.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.active).toBe(false);
    });

    it('updates name, description and price', async () => {
      const created = await request(app)
        .post('/api/v1/products')
        .send(buildProduct());

      const response = await request(app)
        .patch(`/api/v1/products/${created.body.id}`)
        .send({
          name: `${TEST_PREFIX} Atualizado`,
          description: 'Nova descrição.',
          priceInCents: 9990,
        });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        name: `${TEST_PREFIX} Atualizado`,
        description: 'Nova descrição.',
        priceInCents: 9990,
        active: true,
      });
    });

    it('returns PRODUCT_NOT_FOUND for an unknown id', async () => {
      const response = await request(app)
        .patch(`/api/v1/products/${randomUUID()}`)
        .send({ active: false });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('PRODUCT_NOT_FOUND');
    });

    it('rejects an empty update body', async () => {
      const created = await request(app)
        .post('/api/v1/products')
        .send(buildProduct());

      const response = await request(app)
        .patch(`/api/v1/products/${created.body.id}`)
        .send({});

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
