import { z } from 'zod';

import { paginationSchema } from '../../shared/http/pagination';

export const PAYMENT_STATUSES = [
  'PENDING',
  'APPROVED',
  'DECLINED',
  'FAILED',
  'CANCELED',
  'REFUNDED',
] as const;

export const PAYMENT_METHODS = ['PIX'] as const;

export const createPaymentSchema = z
  .object({
    method: z.enum(PAYMENT_METHODS).default('PIX'),
  })
  .default({ method: 'PIX' });

export const paymentParamsSchema = z.object({
  id: z.uuid('Identificador inválido'),
});

export const orderPaymentParamsSchema = z.object({
  id: z.uuid('Identificador de pedido inválido'),
});

export const listPaymentsQuerySchema = paginationSchema.extend({
  status: z.enum(PAYMENT_STATUSES).optional(),
  orderId: z.uuid('Identificador de pedido inválido').optional(),
});

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(1, 'Idempotency-Key não pode ser vazio')
  .max(100, 'Idempotency-Key deve ter no máximo 100 caracteres');

export const SIMULATION_OUTCOMES = [
  'APPROVED',
  'DECLINED',
  'CANCELED',
] as const;

export const simulatePaymentSchema = z.object({
  outcome: z.enum(SIMULATION_OUTCOMES),
});

export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
export type PaymentParams = z.infer<typeof paymentParamsSchema>;
export type OrderPaymentParams = z.infer<typeof orderPaymentParamsSchema>;
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;
export type SimulatePaymentInput = z.infer<typeof simulatePaymentSchema>;
export type SimulationOutcome = SimulatePaymentInput['outcome'];
