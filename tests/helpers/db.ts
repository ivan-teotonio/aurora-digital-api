import { prisma } from '../../src/shared/prisma';

export async function resetDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "WebhookEvent", "PaymentEvent", "Payment", "OrderItem", "Order", "Product", "Customer" RESTART IDENTITY CASCADE',
  );
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
}
