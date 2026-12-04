import { Prisma } from '@prisma/client';

import { logger } from '../../shared/logger';
import { prisma } from '../../shared/prisma';
import type { PaymentService } from '../payments/payment.service';
import type { WebhookPayload } from './webhook.schemas';

export interface WebhookResult {
  received: true;
  duplicate: boolean;
  paymentId?: string;
}

export interface WebhookService {
  handle(payload: WebhookPayload): Promise<WebhookResult>;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

export function createWebhookService(
  paymentService: PaymentService,
): WebhookService {
  return {
    async handle(payload: WebhookPayload): Promise<WebhookResult> {
      let eventId: string;

      try {
        const event = await prisma.webhookEvent.create({
          data: {
            eventId: payload.eventId,
            providerPaymentId: payload.providerPaymentId,
            status: payload.status,
          },
        });

        eventId = event.id;
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          // The event was already processed (or is being processed right now).
          // Returning success keeps the provider from retrying forever.
          return { received: true, duplicate: true };
        }

        throw error;
      }

      try {
        const result =
          await paymentService.applyProviderStatusByProviderPaymentId(
            payload.providerPaymentId,
            payload.status,
            { eventId: payload.eventId },
          );

        await prisma.webhookEvent.update({
          where: { id: eventId },
          data: { paymentId: result.payment.id },
        });

        return {
          received: true,
          duplicate: false,
          paymentId: result.payment.id,
        };
      } catch (error) {
        // The event was not applied. Remove the marker so a later retry with
        // the same eventId can be processed instead of being ignored.
        try {
          await prisma.webhookEvent.delete({ where: { id: eventId } });
        } catch (deleteError) {
          logger.warn(
            { err: deleteError, eventId: payload.eventId },
            'Failed to roll back a webhook event after a processing error',
          );
        }

        throw error;
      }
    },
  };
}
