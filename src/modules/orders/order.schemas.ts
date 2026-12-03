import { z } from 'zod';

import { paginationSchema } from '../../shared/http/pagination';

export const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PAID',
  'CANCELED',
] as const;

const orderItemInputSchema = z.object({
  productId: z.uuid('Identificador de produto inválido'),
  quantity: z.number().int().min(1).max(99),
});

export const createOrderSchema = z.object({
  customerId: z.uuid('Identificador de cliente inválido'),
  items: z.array(orderItemInputSchema).min(1).max(20),
});

export const orderParamsSchema = z.object({
  id: z.uuid('Identificador inválido'),
});

export const listOrdersQuerySchema = paginationSchema.extend({
  status: z.enum(ORDER_STATUSES).optional(),
  customerId: z.uuid('Identificador de cliente inválido').optional(),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type OrderParams = z.infer<typeof orderParamsSchema>;
export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;
