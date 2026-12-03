import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app';
import { prisma } from '../../src/shared/prisma';
import { disconnectDatabase } from '../helpers/db';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TEST_DOMAIN = '@task05.test';

const app = createApp();

function buildCustomer(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Cliente Task 05',
    email: `task05-${randomUUID()}${TEST_DOMAIN}`,
    ...overrides,
  };
}

async function deleteTestCustomers(): Promise<void> {
  await prisma.customer.deleteMany({
    where: { email: { endsWith: TEST_DOMAIN } },
  });
}

describe('customers', () => {
  beforeAll(deleteTestCustomers);

  afterAll(async () => {
    await deleteTestCustomers();
    await disconnectDatabase();
  });

  describe('POST /api/v1/customers', () => {
    it('creates a customer with a normalized email', async () => {
      const email = `Task05-${randomUUID()}@TASK05.TEST`;

      const response = await request(app)
        .post('/api/v1/customers')
        .send({ name: '  Cliente Task 05  ', email });

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        name: 'Cliente Task 05',
        email: email.toLowerCase(),
      });
      expect(response.body.id).toMatch(UUID_PATTERN);
      expect(typeof response.body.createdAt).toBe('string');
      expect(typeof response.body.updatedAt).toBe('string');
    });

    it('rejects a duplicate email, ignoring case', async () => {
      const customer = buildCustomer();

      const first = await request(app)
        .post('/api/v1/customers')
        .send(customer);

      expect(first.status).toBe(201);

      const duplicate = await request(app)
        .post('/api/v1/customers')
        .send({ ...customer, email: customer.email.toUpperCase() });

      expect(duplicate.status).toBe(409);
      expect(duplicate.body.error.code).toBe('CUSTOMER_EMAIL_CONFLICT');
      expect(typeof duplicate.body.error.requestId).toBe('string');
    });

    it('rejects an invalid email', async () => {
      const response = await request(app)
        .post('/api/v1/customers')
        .send(buildCustomer({ email: 'nao-e-email' }));

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(response.body.error.details).toContainEqual(
        expect.objectContaining({ field: 'email' }),
      );
    });

    it('rejects a name shorter than two characters', async () => {
      const response = await request(app)
        .post('/api/v1/customers')
        .send(buildCustomer({ name: 'A' }));

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(response.body.error.details).toContainEqual(
        expect.objectContaining({ field: 'name' }),
      );
    });

    it('rejects a missing email', async () => {
      const response = await request(app)
        .post('/api/v1/customers')
        .send({ name: 'Cliente Task 05' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/v1/customers', () => {
    it('lists customers with pagination metadata', async () => {
      const created = await request(app)
        .post('/api/v1/customers')
        .send(buildCustomer());

      expect(created.status).toBe(201);

      const response = await request(app)
        .get('/api/v1/customers')
        .query({ page: 1, pageSize: 10 });

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body.data)).toBe(true);
      expect(response.body.meta).toMatchObject({
        page: 1,
        pageSize: 10,
      });
      expect(typeof response.body.meta.total).toBe('number');
      expect(typeof response.body.meta.totalPages).toBe('number');
      expect(
        response.body.data.map((customer: { id: string }) => customer.id),
      ).toContain(created.body.id);
    });

    it('applies pagination to the second page', async () => {
      const response = await request(app)
        .get('/api/v1/customers')
        .query({ page: 2, pageSize: 2 });

      expect(response.status).toBe(200);
      expect(response.body.meta.page).toBe(2);
      expect(response.body.data.length).toBeLessThanOrEqual(2);
    });

    it('rejects invalid pagination values', async () => {
      const response = await request(app)
        .get('/api/v1/customers')
        .query({ pageSize: 101 });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/v1/customers/:id', () => {
    it('returns a customer by id', async () => {
      const created = await request(app)
        .post('/api/v1/customers')
        .send(buildCustomer());

      const response = await request(app).get(
        `/api/v1/customers/${created.body.id}`,
      );

      expect(response.status).toBe(200);
      expect(response.body.id).toBe(created.body.id);
      expect(response.body.email).toBe(created.body.email);
    });

    it('returns CUSTOMER_NOT_FOUND for an unknown id', async () => {
      const response = await request(app).get(
        `/api/v1/customers/${randomUUID()}`,
      );

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('CUSTOMER_NOT_FOUND');
      expect(typeof response.body.error.requestId).toBe('string');
    });

    it('rejects a malformed id', async () => {
      const response = await request(app).get('/api/v1/customers/not-a-uuid');

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
