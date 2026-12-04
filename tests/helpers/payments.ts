import { randomUUID } from 'node:crypto';

import type { Express } from 'express';
import request from 'supertest';
import { expect } from 'vitest';

import { prisma } from '../../src/shared/prisma';

export const SEEDED_PAYMENT_IDS = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
] as const;

export interface PaymentBody {
  id: string;
  amountInCents: number;
  currency: string;
  description: string | null;
  method: 'PIX';
  status: string;
  provider: string;
  providerPaymentId: string | null;
  providerStatus: string | null;
  pixCode: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
  events?: unknown[];
}

export interface CreatePaymentOverrides {
  amountInCents?: number;
  description?: string;
  method?: string;
}

/**
 * Removes every payment created by the test suite while keeping the seeded
 * demo payments. PaymentEvent rows are removed by the cascade.
 */
export async function resetTestPayments(): Promise<void> {
  await prisma.webhookEvent.deleteMany();
  await prisma.payment.deleteMany({
    where: { id: { notIn: [...SEEDED_PAYMENT_IDS] } },
  });
}

export async function createPayment(
  app: Express,
  overrides: CreatePaymentOverrides = {},
): Promise<PaymentBody> {
  const response = await request(app)
    .post('/api/v1/payments')
    .send({
      amountInCents: 4990,
      description: `Pagamento de teste ${randomUUID()}`,
      ...overrides,
    });

  expect(response.status).toBe(201);

  return response.body as PaymentBody;
}
