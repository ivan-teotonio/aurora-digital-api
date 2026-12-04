import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { prisma } from '../../src/shared/prisma';
import { disconnectDatabase } from '../helpers/db';
import { SEEDED_PAYMENT_IDS } from '../helpers/payments';

const KEY_PREFIX = 'db-test-';

describe('database', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.payment.deleteMany({
      where: { idempotencyKey: { startsWith: KEY_PREFIX } },
    });
    await disconnectDatabase();
  });

  it('connects and has the seeded demo payments', async () => {
    const payments = await prisma.payment.findMany({
      where: { id: { in: [...SEEDED_PAYMENT_IDS] } },
      orderBy: { id: 'asc' },
    });

    expect(payments).toHaveLength(2);
    expect(payments.map((payment) => payment.status)).toEqual([
      'APPROVED',
      'DECLINED',
    ]);
    expect(payments.every((payment) => payment.amountInCents > 0)).toBe(true);
  });

  it('enforces a unique Idempotency-Key globally', async () => {
    const key = `${KEY_PREFIX}${randomUUID()}`;
    const data = {
      amountInCents: 2500,
      idempotencyKey: key,
    };

    await prisma.payment.create({ data });

    await expect(
      prisma.payment.create({ data }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('cascades payment events when a payment is deleted', async () => {
    const payment = await prisma.payment.create({
      data: {
        amountInCents: 3000,
        events: {
          create: {
            fromStatus: null,
            toStatus: 'PENDING',
            source: 'API',
          },
        },
      },
    });

    expect(
      await prisma.paymentEvent.count({ where: { paymentId: payment.id } }),
    ).toBe(1);

    await prisma.payment.delete({ where: { id: payment.id } });

    expect(
      await prisma.paymentEvent.count({ where: { paymentId: payment.id } }),
    ).toBe(0);
  });
});
