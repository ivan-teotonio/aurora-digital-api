import { PrismaClient, type PaymentStatus } from '@prisma/client';

const prisma = new PrismaClient();

interface DemoPayment {
  id: string;
  amountInCents: number;
  description: string;
  status: PaymentStatus;
}

// Fixed ids make the seed predictable for manual tests (Insomnia, cURL, Swagger).
const DEMO_PAYMENTS: readonly DemoPayment[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    amountInCents: 4990,
    description: 'E-book de Node.js',
    status: 'APPROVED',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    amountInCents: 9990,
    description: 'Curso de TypeScript',
    status: 'DECLINED',
  },
] as const;

async function upsertDemoPayment(demo: DemoPayment): Promise<void> {
  const existing = await prisma.payment.findUnique({ where: { id: demo.id } });

  if (existing) {
    return;
  }

  await prisma.payment.create({
    data: {
      id: demo.id,
      amountInCents: demo.amountInCents,
      description: demo.description,
      status: demo.status,
      providerStatus: demo.status.toLowerCase(),
      events: {
        create: {
          fromStatus: null,
          toStatus: demo.status,
          source: 'API',
          metadata: { seeded: true },
        },
      },
    },
  });
}

async function main(): Promise<void> {
  for (const payment of DEMO_PAYMENTS) {
    await upsertDemoPayment(payment);
  }

  console.log(
    `Seed concluído: ${DEMO_PAYMENTS.length} pagamentos de demonstração.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error('Falha no seed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
