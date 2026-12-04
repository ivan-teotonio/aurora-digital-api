import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app';
import { prisma } from '../../src/shared/prisma';
import { disconnectDatabase } from '../helpers/db';

const TEST_PREFIX = 'Task 12 Security Product';
const API_KEY = 'task12-secret';

const app = createApp({ apiKey: API_KEY });
const openApp = createApp({ apiKey: '' });

function buildProduct(overrides: Record<string, unknown> = {}) {
  return {
    name: `${TEST_PREFIX} ${Date.now()} ${Math.random()}`,
    description: 'Produto criado pela suíte de segurança.',
    priceInCents: 1990,
    ...overrides,
  };
}

async function deleteTestProducts(): Promise<void> {
  await prisma.product.deleteMany({
    where: { name: { startsWith: TEST_PREFIX } },
  });
}

describe('security hardening', () => {
  beforeAll(deleteTestProducts);

  afterAll(async () => {
    await deleteTestProducts();
    await disconnectDatabase();
  });

  describe('API key protection', () => {
    it('rejects product creation without the API key', async () => {
      const response = await request(app)
        .post('/api/v1/products')
        .send(buildProduct());

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
      expect(response.body.error.requestId).toBeDefined();
    });

    it('rejects product creation with a wrong API key', async () => {
      const response = await request(app)
        .post('/api/v1/products')
        .set('x-api-key', 'wrong-key')
        .send(buildProduct());

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });

    it('creates and updates products with a valid API key', async () => {
      const created = await request(app)
        .post('/api/v1/products')
        .set('x-api-key', API_KEY)
        .send(buildProduct());

      expect(created.status).toBe(201);

      const updated = await request(app)
        .patch(`/api/v1/products/${created.body.id}`)
        .set('x-api-key', API_KEY)
        .send({ active: false });

      expect(updated.status).toBe(200);
      expect(updated.body.active).toBe(false);
    });

    it('rejects product updates without the API key', async () => {
      const created = await request(app)
        .post('/api/v1/products')
        .set('x-api-key', API_KEY)
        .send(buildProduct());

      expect(created.status).toBe(201);

      const response = await request(app)
        .patch(`/api/v1/products/${created.body.id}`)
        .send({ active: false });

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });

    it('keeps product reads public', async () => {
      const response = await request(app).get('/api/v1/products');

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body.data)).toBe(true);
    });

    it('keeps the API open when no key is configured', async () => {
      const response = await request(openApp)
        .post('/api/v1/products')
        .send(buildProduct());

      expect(response.status).toBe(201);
    });

    it('protects payment simulation with the API key', async () => {
      const response = await request(app)
        .post('/api/v1/payments/00000000-0000-4000-8000-000000000000/simulate')
        .send({ outcome: 'APPROVED' });

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });
  });

  describe('HTTP headers', () => {
    it('sets Helmet headers and keeps Swagger usable over HTTP', async () => {
      const response = await request(app).get('/api/v1/products');

      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(response.headers['content-security-policy']).toBeDefined();
      expect(response.headers['content-security-policy']).not.toContain(
        'upgrade-insecure-requests',
      );
    });
  });

  describe('CORS', () => {
    it('allows the configured origin', async () => {
      const corsApp = createApp({
        apiKey: '',
        corsOrigin: 'https://example.com',
      });

      const response = await request(corsApp)
        .get('/api/v1/products')
        .set('origin', 'https://example.com');

      expect(response.status).toBe(200);
      expect(response.headers['access-control-allow-origin']).toBe(
        'https://example.com',
      );
    });

    it('does not echo unknown origins', async () => {
      const corsApp = createApp({
        apiKey: '',
        corsOrigin: 'https://example.com',
      });

      const response = await request(corsApp)
        .get('/api/v1/products')
        .set('origin', 'https://evil.example');

      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('accepts a comma-separated list of origins', async () => {
      const corsApp = createApp({
        apiKey: '',
        corsOrigin: 'https://one.example, https://two.example',
      });

      const response = await request(corsApp)
        .get('/api/v1/products')
        .set('origin', 'https://two.example');

      expect(response.headers['access-control-allow-origin']).toBe(
        'https://two.example',
      );
    });
  });

  describe('rate limiting', () => {
    it('returns 429 with the standard error envelope', async () => {
      const limitedApp = createApp({
        apiKey: '',
        rateLimitMax: 2,
        rateLimitWindowMs: 60_000,
      });

      const first = await request(limitedApp).get('/health');
      const second = await request(limitedApp).get('/health');
      const third = await request(limitedApp).get('/health');

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(third.status).toBe(429);
      expect(third.body.error.code).toBe('RATE_LIMITED');
      expect(third.body.error.requestId).toBeDefined();
      expect(third.headers['ratelimit-policy']).toBeDefined();
    });
  });

  describe('request body limits', () => {
    it('rejects payloads above the configured limit', async () => {
      const response = await request(app)
        .post('/api/v1/products')
        .set('x-api-key', API_KEY)
        .send(buildProduct({ description: 'x'.repeat(200_000) }));

      expect(response.status).toBe(413);
    });
  });
});
