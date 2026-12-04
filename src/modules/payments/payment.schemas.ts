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

export const MAX_AMOUNT_IN_CENTS = 100_000_000;

export const createPaymentSchema = z.object({
  amountInCents: z
    .number()
    .int('amountInCents deve ser um número inteiro')
    .positive('amountInCents deve ser maior que zero')
    .max(
      MAX_AMOUNT_IN_CENTS,
      `amountInCents deve ser no máximo ${MAX_AMOUNT_IN_CENTS}`,
    ),
  description: z
    .string()
    .trim()
    .min(1, 'description não pode ser vazio')
    .max(200, 'description deve ter no máximo 200 caracteres')
    .optional(),
  method: z.enum(PAYMENT_METHODS).default('PIX'),
});

export const paymentParamsSchema = z.object({
  id: z.uuid('Identificador de pagamento inválido'),
});

export const listPaymentsQuerySchema = paginationSchema.extend({
  status: z.enum(PAYMENT_STATUSES).optional(),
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
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;
export type SimulatePaymentInput = z.infer<typeof simulatePaymentSchema>;
export type SimulationOutcome = SimulatePaymentInput['outcome'];
