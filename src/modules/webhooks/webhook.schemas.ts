import { z } from 'zod';

export const WEBHOOK_STATUSES = [
  'pending',
  'approved',
  'declined',
  'failed',
  'cancelled',
  'canceled',
  'refunded',
] as const;

export const webhookPayloadSchema = z.object({
  eventId: z.string().trim().min(1).max(120),
  providerPaymentId: z.string().trim().min(1).max(120),
  status: z.string().trim().toLowerCase().pipe(z.enum(WEBHOOK_STATUSES)),
});

export type WebhookPayload = z.infer<typeof webhookPayloadSchema>;
