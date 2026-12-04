import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app';
import { prisma } from '../../src/shared/prisma';
import { ControllableGateway } from '../helpers/controllable-gateway';
import { createPayment, resetTestPayments } from '../helpers/payments';

const WEBHOOK_SECRET = 'task16-webhook-secret';

const gateway = new ControllableGateway();
const app = createApp({ paymentGateway: gateway, webhookSecret: WEBHOOK_SECRET });
const unconfiguredApp = createApp({
  paymentGateway: gateway,
  webhookSecret: '',
});

function newEventId(): string {
  return `task16-webhook-${randomUUID()}`;
}

function sendWebhook(
  body: { eventId: string; providerPaymentId: string; status: string },
  options: { secret?: string; application?: typeof app } = {},
) {
  const application = options.application ?? app;
  const requestBuilder = request(application).post(
    '/api/v1/webhooks/juntos-sefaz',
  );

  if (options.secret !== undefined) {
    requestBuilder.set('x-webhook-secret', options.secret);
  }

  return requestBuilder.send(body);
}

describe('POST /api/v1/webhooks/juntos-sefaz', () => {
  beforeEach(resetTestPayments);
  afterEach(resetTestPayments);

  describe('authentication', () => {
    it('returns 503 when WEBHOOK_SECRET is not configured', async () => {
      const response = await sendWebhook(
        {
          eventId: newEventId(),
          providerPaymentId: 'any-provider-id',
          status: 'approved',
        },
        { application: unconfiguredApp },
      );

      expect(response.status).toBe(503);
      expect(response.body.error.code).toBe('WEBHOOK_NOT_CONFIGURED');
    });

    it('returns 401 when the secret header is missing', async () => {
      const response = await sendWebhook({
        eventId: newEventId(),
        providerPaymentId: 'any-provider-id',
        status: 'approved',
      });

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 401 when the secret header is wrong', async () => {
      const response = await sendWebhook(
        {
          eventId: newEventId(),
          providerPaymentId: 'any-provider-id',
          status: 'approved',
        },
        { secret: 'wrong-secret' },
      );

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });
  });

  describe('processing', () => {
    it('approves the payment and records the event', async () => {
      const created = await createPayment(app);
      const eventId = newEventId();

      const response = await sendWebhook(
        {
          eventId,
          providerPaymentId: created.providerPaymentId as string,
          status: 'approved',
        },
        { secret: WEBHOOK_SECRET },
      );

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        received: true,
        duplicate: false,
        paymentId: created.id,
      });

      const payment = await request(app).get(
        `/api/v1/payments/${created.id}`,
      );

      expect(payment.status).toBe(200);
      expect(payment.body.status).toBe('APPROVED');
      expect(payment.body.events[payment.body.events.length - 1]).toMatchObject({
        fromStatus: 'PENDING',
        toStatus: 'APPROVED',
        source: 'WEBHOOK',
        metadata: { eventId },
      });

      const stored = await prisma.webhookEvent.findUnique({
        where: { eventId },
      });

      expect(stored).toMatchObject({
        eventId,
        providerPaymentId: created.providerPaymentId,
        status: 'approved',
        paymentId: created.id,
      });
    });

    it('declines the payment', async () => {
      const created = await createPayment(app);

      const response = await sendWebhook(
        {
          eventId: newEventId(),
          providerPaymentId: created.providerPaymentId as string,
          status: 'declined',
        },
        { secret: WEBHOOK_SECRET },
      );

      expect(response.status).toBe(200);

      const payment = await request(app).get(
        `/api/v1/payments/${created.id}`,
      );

      expect(payment.body.status).toBe('DECLINED');
    });

    it('ignores a repeated eventId without duplicating effects', async () => {
      const created = await createPayment(app);
      const eventId = newEventId();
      const payload = {
        eventId,
        providerPaymentId: created.providerPaymentId as string,
        status: 'approved',
      };

      const first = await sendWebhook(payload, { secret: WEBHOOK_SECRET });

      expect(first.status).toBe(200);
      expect(first.body).toMatchObject({ received: true, duplicate: false });

      const second = await sendWebhook(
        { ...payload, status: 'declined' },
        { secret: WEBHOOK_SECRET },
      );

      expect(second.status).toBe(200);
      expect(second.body).toEqual({ received: true, duplicate: true });

      const payment = await request(app).get(
        `/api/v1/payments/${created.id}`,
      );

      expect(payment.body.status).toBe('APPROVED');

      const events = await prisma.webhookEvent.count({ where: { eventId } });

      expect(events).toBe(1);
    });

    it('returns 409 PAYMENT_CANCELED when the payment was canceled', async () => {
      const created = await createPayment(app);

      const canceled = await request(app).post(
        `/api/v1/payments/${created.id}/cancel`,
      );

      expect(canceled.status).toBe(200);

      const eventId = newEventId();

      const response = await sendWebhook(
        {
          eventId,
          providerPaymentId: created.providerPaymentId as string,
          status: 'approved',
        },
        { secret: WEBHOOK_SECRET },
      );

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('PAYMENT_CANCELED');

      const payment = await request(app).get(
        `/api/v1/payments/${created.id}`,
      );

      expect(payment.body.status).toBe('CANCELED');

      // The event marker is rolled back so a later retry is not ignored.
      const events = await prisma.webhookEvent.count({ where: { eventId } });

      expect(events).toBe(0);
    });

    it('returns 404 when the provider payment does not exist', async () => {
      const eventId = newEventId();

      const response = await sendWebhook(
        {
          eventId,
          providerPaymentId: `unknown-${randomUUID()}`,
          status: 'approved',
        },
        { secret: WEBHOOK_SECRET },
      );

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('PAYMENT_NOT_FOUND');

      const events = await prisma.webhookEvent.count({ where: { eventId } });

      expect(events).toBe(0);
    });

    it('validates the payload before processing', async () => {
      const response = await sendWebhook(
        {
          eventId: newEventId(),
          providerPaymentId: '',
          status: 'approved',
        },
        { secret: WEBHOOK_SECRET },
      );

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
