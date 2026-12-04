import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app';
import { ControllableGateway } from '../helpers/controllable-gateway';
import {
  createPayment,
  resetTestPayments,
} from '../helpers/payments';
import { disconnectDatabase } from '../helpers/db';

const API_KEY = 'task16-secret';
const gateway = new ControllableGateway();

const app = createApp({ apiKey: API_KEY, paymentGateway: gateway });
const openApp = createApp({ apiKey: '', paymentGateway: gateway });

describe('security hardening', () => {
  beforeEach(resetTestPayments);
  afterEach(resetTestPayments);
  afterAll(disconnectDatabase);

  describe('API key protection', () => {
    it('rejects payment simulation without the API key', async () => {
      const response = await request(app)
        .post('/api/v1/payments/00000000-0000-4000-8000-000000000000/simulate')
        .send({ outcome: 'APPROVED' });

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
      expect(response.body.error.requestId).toBeDefined();
    });

    it('rejects payment cancellation without the API key', async () => {
      const response = await request(app).post(
        '/api/v1/payments/00000000-0000-4000-8000-000000000000/cancel',
      );

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });

    it('rejects a wrong API key', async () => {
      const response = await request(app)
        .post('/api/v1/payments/00000000-0000-4000-8000-000000000000/simulate')
        .set('x-api-key', 'wrong-key')
        .send({ outcome: 'APPROVED' });

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });

    it('simulates a payment with a valid API key', async () => {
      const created = await createPayment(openApp);

      const response = await request(app)
        .post(`/api/v1/payments/${created.id}/simulate`)
        .set('x-api-key', API_KEY)
        .send({ outcome: 'APPROVED' });

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('APPROVED');
    });

    it('keeps payment reads public', async () => {
      const response = await request(app).get('/api/v1/payments');

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body.data)).toBe(true);
    });

    it('keeps payment creation public', async () => {
      const response = await request(app)
        .post('/api/v1/payments')
        .send({ amountInCents: 1990, description: 'Criação pública' });

      expect(response.status).toBe(201);
    });

    it('keeps the API open when no key is configured', async () => {
      const created = await createPayment(openApp);

      const response = await request(openApp)
        .post(`/api/v1/payments/${created.id}/simulate`)
        .send({ outcome: 'APPROVED' });

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('APPROVED');
    });
  });

  describe('HTTP headers', () => {
    it('sets Helmet headers and keeps Swagger usable over HTTP', async () => {
      const response = await request(app).get('/api/v1/payments');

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
        .get('/api/v1/payments')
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
        .get('/api/v1/payments')
        .set('origin', 'https://evil.example');

      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('accepts a comma-separated list of origins', async () => {
      const corsApp = createApp({
        apiKey: '',
        corsOrigin: 'https://one.example, https://two.example',
      });

      const response = await request(corsApp)
        .get('/api/v1/payments')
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
        .post('/api/v1/payments')
        .send({ amountInCents: 1990, description: 'x'.repeat(200_000) });

      expect(response.status).toBe(413);
    });
  });
});
