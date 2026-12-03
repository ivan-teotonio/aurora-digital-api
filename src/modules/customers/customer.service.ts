import { Prisma, type Customer } from '@prisma/client';

import { AppError } from '../../shared/errors/app-error';
import { pageMeta, type PageMeta } from '../../shared/http/pagination';
import { customerRepository } from './customer.repository';
import type {
  CreateCustomerInput,
  ListCustomersQuery,
} from './customer.schemas';

export interface CustomerListResponse {
  data: Customer[];
  meta: PageMeta;
}

function emailConflict(): AppError {
  return new AppError(409, 'CUSTOMER_EMAIL_CONFLICT', 'E-mail já cadastrado');
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

async function findByIdOrFail(id: string): Promise<Customer> {
  const customer = await customerRepository.findById(id);

  if (!customer) {
    throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Cliente não encontrado');
  }

  return customer;
}

export const customerService = {
  async create(input: CreateCustomerInput): Promise<Customer> {
    const existing = await customerRepository.findByEmail(input.email);

    if (existing) {
      throw emailConflict();
    }

    try {
      return await customerRepository.create(input);
    } catch (error) {
      // Covers a concurrent request that inserted the same email.
      if (isUniqueConstraintError(error)) {
        throw emailConflict();
      }

      throw error;
    }
  },

  getById(id: string): Promise<Customer> {
    return findByIdOrFail(id);
  },

  async list(filters: ListCustomersQuery): Promise<CustomerListResponse> {
    const { page, pageSize } = filters;

    const { items, total } = await customerRepository.findMany({
      page,
      pageSize,
    });

    return {
      data: items,
      meta: pageMeta(total, page, pageSize),
    };
  },
};
