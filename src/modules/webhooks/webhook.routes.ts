import { Router, type RequestHandler } from 'express';

import type { PaymentGateway } from '../../integrations/payment-gateway';
import { AppError } from '../../shared/errors/app-error';
import { asyncHandler } from '../../shared/http/async-handler';
import { secureEquals } from '../../shared/http/secret';
import { validate } from '../../shared/http/validate';
import { createPaymentService } from '../payments/payment.service';
import { webhookPayloadSchema, type WebhookPayload } from './webhook.schemas';
import { createWebhookService } from './webhook.service';

export interface WebhookRoutesOptions {
  webhookSecret: string;
}

function webhookSecretGuard(secret: string): RequestHandler {
  return (req, _res, next) => {
    if (!secret) {
      next(
        new AppError(
          503,
          'WEBHOOK_NOT_CONFIGURED',
          'Webhook desabilitado: configure WEBHOOK_SECRET',
        ),
      );
      return;
    }

    const provided = req.header('x-webhook-secret');

    if (provided === undefined || !secureEquals(provided, secret)) {
      next(
        new AppError(401, 'UNAUTHORIZED', 'Webhook secret inválido ou ausente'),
      );
      return;
    }

    next();
  };
}

export function createWebhookRoutes(
  gateway: PaymentGateway,
  providerName: string,
  options: WebhookRoutesOptions,
): Router {
  const routes = Router();
  const paymentService = createPaymentService(gateway, providerName);
  const webhookService = createWebhookService(paymentService);

  routes.post(
    '/juntos-sefaz',
    webhookSecretGuard(options.webhookSecret),
    validate({ body: webhookPayloadSchema }),
    asyncHandler(async (req, res) => {
      const result = await webhookService.handle(req.body as WebhookPayload);

      res.status(200).json(result);
    }),
  );

  return routes;
}
