import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const PRODUCTS = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'E-book de Node.js',
    description: 'Guia prático de Node.js para iniciantes.',
    priceInCents: 4990,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Template de API',
    description: 'Modelo de API REST com TypeScript e testes.',
    priceInCents: 4990,
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    name: 'Curso de TypeScript',
    description: 'Introdução aos tipos do TypeScript.',
    priceInCents: 9990,
  },
] as const;

const DEMO_CUSTOMER = {
  id: '44444444-4444-4444-8444-444444444444',
  name: 'Cliente Demo',
  email: 'cliente@aurora.dev',
} as const;

async function main(): Promise<void> {
  for (const product of PRODUCTS) {
    await prisma.product.upsert({
      where: { id: product.id },
      create: { ...product, active: true },
      update: {
        name: product.name,
        description: product.description,
        priceInCents: product.priceInCents,
        active: true,
      },
    });
  }

  await prisma.customer.upsert({
    where: { id: DEMO_CUSTOMER.id },
    create: DEMO_CUSTOMER,
    update: {
      name: DEMO_CUSTOMER.name,
      email: DEMO_CUSTOMER.email,
    },
  });

  console.log(
    `Seed concluído: ${PRODUCTS.length} produtos e 1 cliente demo.`,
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
