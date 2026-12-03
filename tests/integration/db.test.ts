import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { prisma } from '../../src/shared/prisma';
import { disconnectDatabase } from '../helpers/db';

describe('database', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('connects and has seeded products', async () => {
    const products = await prisma.product.findMany();

    expect(products.length).toBeGreaterThanOrEqual(3);
    expect(products.every((product) => product.active)).toBe(true);
  });

  it('has the demo customer with a normalized price seed', async () => {
    const customer = await prisma.customer.findUnique({
      where: { email: 'cliente@aurora.dev' },
    });
    const ebook = await prisma.product.findFirst({
      where: { name: 'E-book de Node.js' },
    });

    expect(customer).not.toBeNull();
    expect(ebook?.priceInCents).toBe(4990);
  });

  it('allows only one PENDING payment per order', async () => {
    const customer = await prisma.customer.create({
      data: { name: 'Cliente Teste', email: `db-test-${Date.now()}@aurora.dev` },
    });
    const order = await prisma.order.create({
      data: { customerId: customer.id, totalInCents: 4990 },
    });
    const paymentData = {
      orderId: order.id,
      amountInCents: 4990,
      status: 'PENDING' as const,
    };

    await prisma.payment.create({ data: paymentData });

    await expect(prisma.payment.create({ data: paymentData })).rejects.toMatchObject({
      code: 'P2002',
    });

    await prisma.payment.deleteMany({ where: { orderId: order.id } });
    await prisma.order.delete({ where: { id: order.id } });
    await prisma.customer.delete({ where: { id: customer.id } });
  });
});
