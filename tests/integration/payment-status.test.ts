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

const gateway = new ControllableGateway();
const app = createApp({ paymentGateway: gateway });
const simulationDisabledApp = createApp({
  paymentGateway: gateway,
  enableSimulation: false,
});

describe('payment status', () => {
  beforeEach(resetTestPayments);
  afterEach(resetTestPayments);

  describe('POST /api/v1/payments/:id/sync', () => {
    it('keeps a pending payment pending and updates lastSyncedAt', async () => {
      const created = await createPayment(app);

      const response = await request(app).post(
        `/api/v1/payments/${created.id}/sync`,
      );

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('PENDING');
      expect(typeof response.body.lastSyncedAt).toBe('string');
      expect(response.body.events).toHaveLength(1);
    });

    it('approves the payment', async () => {
      const created = await createPayment(app);

      gateway.setStatus(created.providerPaymentId as string, 'approved');

      const response = await request(app).post(
        `/api/v1/payments/${created.id}/sync`,
      );

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        id: created.id,
        status: 'APPROVED',
        providerStatus: 'approved',
      });
      expect(response.body.events).toHaveLength(2);
      expect(response.body.events[1]).toMatchObject({
        fromStatus: 'PENDING',
        toStatus: 'APPROVED',
        source: 'GATEWAY',
      });
    });

    it('declines the payment', async () => {
      const created = await createPayment(app);

      gateway.setStatus(created.providerPaymentId as string, 'declined');

      const response = await request(app).post(
        `/api/v1/payments/${created.id}/sync`,
      );

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('DECLINED');
    });

    it('ignores an unknown provider status without duplicating events', async () => {
      const created = await createPayment(app);

      gateway.setStatus(created.providerPaymentId as string, 'in_review');

      const response = await request(app).post(
        `/api/v1/payments/${created.id}/sync`,
      );

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('PENDING');
      expect(response.body.lastSyncedAt).not.toBeNull();
      expect(response.body.events).toHaveLength(1);
    });

    it('keeps the local state when the gateway fails', async () => {
      const created = await createPayment(app);

      gateway.failNextGet = true;

      const response = await request(app).post(
        `/api/v1/payments/${created.id}/sync`,
      );

      expect(response.status).toBe(502);
      expect(response.body.error.code).toBe('PAYMENT_PROVIDER_UNAVAILABLE');

      const detail = await request(app).get(
        `/api/v1/payments/${created.id}`,
      );

      expect(detail.body.status).toBe('PENDING');
      expect(detail.body.events).toHaveLength(1);
    });

    it('rejects an invalid transition and keeps the previous status', async () => {
      const created = await createPayment(app);

      gateway.setStatus(created.providerPaymentId as string, 'approved');
      const approved = await request(app).post(
        `/api/v1/payments/${created.id}/sync`,
      );
      expect(approved.status).toBe(200);

      gateway.setStatus(created.providerPaymentId as string, 'declined');
      const response = await request(app).post(
        `/api/v1/payments/${created.id}/sync`,
      );

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('PAYMENT_INVALID_TRANSITION');

      const detail = await request(app).get(
        `/api/v1/payments/${created.id}`,
      );

      expect(detail.body.status).toBe('APPROVED');
    });

    it('rejects a canceled payment coming back to paid', async () => {
      const created = await createPayment(app);

      const canceled = await request(app).post(
        `/api/v1/payments/${created.id}/cancel`,
      );
      expect(canceled.status).toBe(200);

      gateway.setStatus(created.providerPaymentId as string, 'approved');
      const response = await request(app).post(
        `/api/v1/payments/${created.id}/sync`,
      );

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('PAYMENT_CANCELED');
    });

    it('returns PAYMENT_NOT_SYNCABLE for a payment without a provider reference', async () => {
      const response = await request(app).post(
        `/api/v1/payments/${SEEDED_PAYMENT_IDS[0]}/sync`,
      );

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('PAYMENT_NOT_SYNCABLE');
    });

    it('returns PAYMENT_NOT_FOUND for an unknown payment', async () => {
      const response = await request(app).post(
        `/api/v1/payments/${randomUUID()}/sync`,
      );

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('PAYMENT_NOT_FOUND');
    });
  });

  describe('POST /api/v1/payments/:id/simulate', () => {
    it('approves the payment', async () => {
      const created = await createPayment(app);
      const callsBefore = gateway.approveCalls;

      const response = await request(app)
        .post(`/api/v1/payments/${created.id}/simulate`)
        .send({ outcome: 'APPROVED' });

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('APPROVED');
      expect(gateway.approveCalls - callsBefore).toBe(1);
      expect(response.body.events).toHaveLength(2);
      expect(response.body.events[1]).toMatchObject({
        fromStatus: 'PENDING',
        toStatus: 'APPROVED',
        source: 'SIMULATION',
      });
    });

    it('declines the payment', async () => {
      const created = await createPayment(app);

      const response = await request(app)
        .post(`/api/v1/payments/${created.id}/simulate`)
        .send({ outcome: 'DECLINED' });

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('DECLINED');
    });

    it('cancels the payment', async () => {
      const created = await createPayment(app);

      const response = await request(app)
        .post(`/api/v1/payments/${created.id}/simulate`)
        .send({ outcome: 'CANCELED' });

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('CANCELED');
    });

    it('returns SIMULATION_DISABLED when simulation is off', async () => {
      const created = await createPayment(app);

      const response = await request(simulationDisabledApp)
        .post(`/api/v1/payments/${created.id}/simulate`)
        .send({ outcome: 'APPROVED' });

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('SIMULATION_DISABLED');
    });

    it('rejects an invalid outcome', async () => {
      const created = await createPayment(app);

      const response = await request(app)
        .post(`/api/v1/payments/${created.id}/simulate`)
        .send({ outcome: 'REFUNDED' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('keeps the local state when the gateway action fails', async () => {
      const created = await createPayment(app);

      gateway.failNextApprove = true;

      const response = await request(app)
        .post(`/api/v1/payments/${created.id}/simulate`)
        .send({ outcome: 'APPROVED' });

      expect(response.status).toBe(502);
      expect(response.body.error.code).toBe('PAYMENT_PROVIDER_UNAVAILABLE');

      const detail = await request(app).get(
        `/api/v1/payments/${created.id}`,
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

  describe('POST /api/v1/payments/:id/cancel', () => {
    it('cancels a pending payment and the provider payment', async () => {
      const created = await createPayment(app);
      const callsBefore = gateway.cancelCalls;

      const response = await request(app).post(
        `/api/v1/payments/${created.id}/cancel`,
      );

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('CANCELED');
      expect(response.body.providerStatus).toBe('cancelled');
      expect(gateway.cancelCalls - callsBefore).toBe(1);
      expect(response.body.events[1]).toMatchObject({
        fromStatus: 'PENDING',
        toStatus: 'CANCELED',
        source: 'API',
        metadata: { providerCancel: 'ok' },
      });
    });

    it('keeps the local cancel when the gateway fails', async () => {
      const created = await createPayment(app);

      gateway.failNextCancel = true;

      const response = await request(app).post(
        `/api/v1/payments/${created.id}/cancel`,
      );

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('CANCELED');
      expect(response.body.events[1].metadata).toMatchObject({
        providerCancel: 'failed',
      });

      const detail = await request(app).get(
        `/api/v1/payments/${created.id}`,
      );

      expect(detail.body.status).toBe('CANCELED');
    });

    it('cancels a payment that has no provider reference', async () => {
      const payment = await prisma.payment.create({
        data: { amountInCents: 1500, description: 'Pagamento sem provedor' },
      });

      const response = await request(app).post(
        `/api/v1/payments/${payment.id}/cancel`,
      );

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('CANCELED');
      expect(response.body.events).toHaveLength(1);
      expect(response.body.events[0].metadata).toMatchObject({
        providerCancel: 'skipped',
      });
    });

    it('rejects canceling a payment that is not pending', async () => {
      const created = await createPayment(app);

      const approved = await request(app)
        .post(`/api/v1/payments/${created.id}/simulate`)
        .send({ outcome: 'APPROVED' });
      expect(approved.status).toBe(200);

      const response = await request(app).post(
        `/api/v1/payments/${created.id}/cancel`,
      );

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('PAYMENT_NOT_CANCELABLE');
      expect(response.body.error.details.status).toBe('APPROVED');
    });

    it('returns PAYMENT_NOT_FOUND for an unknown payment', async () => {
      const response = await request(app).post(
        `/api/v1/payments/${randomUUID()}/cancel`,
      );

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('PAYMENT_NOT_FOUND');
    });
  });
});
