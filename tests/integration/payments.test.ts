import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app';
import { prisma } from '../../src/shared/prisma';
import { ControllableGateway } from '../helpers/controllable-gateway';
import {
  createPayment,
  resetTestPayments,
  SEEDED_PAYMENT_IDS,
} from '../helpers/payments';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const gateway = new ControllableGateway();
const app = createApp({ paymentGateway: gateway });

describe('payments', () => {
  beforeEach(resetTestPayments);
  afterEach(resetTestPayments);

  describe('POST /api/v1/payments', () => {
    it('creates a PIX payment and an initial event', async () => {
      const response = await request(app).post('/api/v1/payments').send({
        amountInCents: 4990,
        description: 'E-book de Node.js',
      });

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        amountInCents: 4990,
        currency: 'BRL',
        description: 'E-book de Node.js',
        method: 'PIX',
        status: 'PENDING',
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

    it('defaults the method to PIX and generates a description', async () => {
      const response = await request(app)
        .post('/api/v1/payments')
        .send({ amountInCents: 1000 });

      expect(response.status).toBe(201);
      expect(response.body.method).toBe('PIX');
      expect(typeof response.body.description).toBe('string');
      expect(response.body.description.length).toBeGreaterThan(0);
    });

    it('replays the payment for a repeated Idempotency-Key without calling the gateway', async () => {
      const key = `sequential-${randomUUID()}`;
      const callsBefore = gateway.createCalls;

      const first = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', key)
        .send({ amountInCents: 4990, description: 'Idempotente' });

      const second = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', key)
        .send({ amountInCents: 4990, description: 'Idempotente' });

      expect(first.status).toBe(201);
      expect(second.status).toBe(200);
      expect(second.body.id).toBe(first.body.id);
      expect(gateway.createCalls - callsBefore).toBe(1);

      const count = await prisma.payment.count({
        where: { idempotencyKey: key },
      });

      expect(count).toBe(1);
    });

    it('rejects the same Idempotency-Key with a different amount', async () => {
      const key = `conflict-${randomUUID()}`;

      const first = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', key)
        .send({ amountInCents: 1000 });

      const second = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', key)
        .send({ amountInCents: 2000 });

      expect(first.status).toBe(201);
      expect(second.status).toBe(409);
      expect(second.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(second.body.error.details.idempotencyKey).toBe(key);

      const count = await prisma.payment.count({
        where: { idempotencyKey: key },
      });

      expect(count).toBe(1);
    });

    it('keeps a single payment for concurrent requests with the same Idempotency-Key', async () => {
      const key = `concurrent-${randomUUID()}`;

      const responses = await Promise.all([
        request(app)
          .post('/api/v1/payments')
          .set('Idempotency-Key', key)
          .send({ amountInCents: 4990 }),
        request(app)
          .post('/api/v1/payments')
          .set('Idempotency-Key', key)
          .send({ amountInCents: 4990 }),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([
        200, 201,
      ]);
      expect(responses[0].body.id).toBe(responses[1].body.id);

      const count = await prisma.payment.count({
        where: { idempotencyKey: key },
      });

      expect(count).toBe(1);
    });

    it('maps a gateway timeout to 502 and persists nothing', async () => {
      gateway.failNextCreate = true;

      try {
        const response = await request(app)
          .post('/api/v1/payments')
          .send({ amountInCents: 4990 });

        expect(response.status).toBe(502);
        expect(response.body.error.code).toBe(
          'PAYMENT_PROVIDER_UNAVAILABLE',
        );
      } finally {
        gateway.failNextCreate = false;
      }

      const count = await prisma.payment.count({
        where: { id: { notIn: [...SEEDED_PAYMENT_IDS] } },
      });

      expect(count).toBe(0);
    });

    it.each([
      ['a missing amount', { description: 'Sem valor' }],
      ['a zero amount', { amountInCents: 0 }],
      ['a fractional amount', { amountInCents: 10.5 }],
      ['a negative amount', { amountInCents: -100 }],
      ['an unsupported method', { amountInCents: 1000, method: 'BOLETO' }],
      [
        'a description above 200 characters',
        { amountInCents: 1000, description: 'x'.repeat(201) },
      ],
    ])('rejects %s', async (_label, body) => {
      const response = await request(app)
        .post('/api/v1/payments')
        .send(body);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects an Idempotency-Key longer than 100 characters', async () => {
      const response = await request(app)
        .post('/api/v1/payments')
        .set('Idempotency-Key', 'x'.repeat(101))
        .send({ amountInCents: 1000 });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/v1/payments/:id', () => {
    it('returns an existing payment', async () => {
      const created = await createPayment(app);

      const response = await request(app).get(
        `/api/v1/payments/${created.id}`,
      );

      expect(response.status).toBe(200);
      expect(response.body.id).toBe(created.id);
      expect(response.body.events).toHaveLength(1);
    });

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
    it('lists payments with pagination metadata', async () => {
      const response = await request(app).get('/api/v1/payments');

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body.data)).toBe(true);
      expect(response.body.data.length).toBeGreaterThanOrEqual(2);
      expect(response.body.meta).toMatchObject({
        page: 1,
        pageSize: 20,
      });
    });

    it('filters by status', async () => {
      const created = await createPayment(app, { amountInCents: 1234 });

      const response = await request(app)
        .get('/api/v1/payments')
        .query({ status: 'PENDING', pageSize: 100 });

      expect(response.status).toBe(200);
      expect(response.body.data.some((item: { id: string }) => item.id === created.id)).toBe(
        true,
      );

      const approved = await request(app)
        .get('/api/v1/payments')
        .query({ status: 'APPROVED', pageSize: 100 });

      expect(approved.status).toBe(200);
      expect(
        approved.body.data.every(
          (item: { status: string }) => item.status === 'APPROVED',
        ),
      ).toBe(true);
    });

    it('rejects invalid filters', async () => {
      const invalidStatus = await request(app)
        .get('/api/v1/payments')
        .query({ status: 'UNKNOWN' });

      expect(invalidStatus.status).toBe(400);
      expect(invalidStatus.body.error.code).toBe('VALIDATION_ERROR');

      const invalidPage = await request(app)
        .get('/api/v1/payments')
        .query({ page: 0 });

      expect(invalidPage.status).toBe(400);
      expect(invalidPage.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
