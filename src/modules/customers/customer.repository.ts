import type { Customer, Prisma } from '@prisma/client';

import { toSkip } from '../../shared/http/pagination';
import { prisma } from '../../shared/prisma';

export interface CustomerFilters {
  page: number;
  pageSize: number;
}

export interface CustomerListResult {
  items: Customer[];
  total: number;
}

export const customerRepository = {
  create(data: Prisma.CustomerCreateInput): Promise<Customer> {
    return prisma.customer.create({ data });
  },

  findById(id: string): Promise<Customer | null> {
    return prisma.customer.findUnique({ where: { id } });
  },

  findByEmail(email: string): Promise<Customer | null> {
    return prisma.customer.findUnique({ where: { email } });
  },

  async findMany(filters: CustomerFilters): Promise<CustomerListResult> {
    const [items, total] = await Promise.all([
      prisma.customer.findMany({
        orderBy: { createdAt: 'desc' },
        skip: toSkip(filters.page, filters.pageSize),
        take: filters.pageSize,
      }),
      prisma.customer.count(),
    ]);

    return { items, total };
  },
};
