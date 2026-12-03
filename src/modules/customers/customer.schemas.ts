import { z } from 'zod';

import { paginationSchema } from '../../shared/http/pagination';

const customerName = z.string().trim().min(2).max(120);
const customerEmail = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));

export const createCustomerSchema = z.object({
  name: customerName,
  email: customerEmail,
});

export const customerParamsSchema = z.object({
  id: z.uuid('Identificador inválido'),
});

export const listCustomersQuerySchema = paginationSchema;

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type CustomerParams = z.infer<typeof customerParamsSchema>;
export type ListCustomersQuery = z.infer<typeof listCustomersQuerySchema>;
