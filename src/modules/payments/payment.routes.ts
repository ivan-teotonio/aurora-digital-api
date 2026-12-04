import { Router } from 'express';

import type { PaymentGateway } from '../../integrations/payment-gateway';
import { apiKeyGuard } from '../../shared/http/api-key';
import { validate } from '../../shared/http/validate';
import {
  createPaymentController,
  type PaymentControllerOptions,
} from './payment.controller';
import {
  createPaymentSchema,
  listPaymentsQuerySchema,
  paymentParamsSchema,
  simulatePaymentSchema,
} from './payment.schemas';

export interface PaymentRoutesOptions extends PaymentControllerOptions {
  apiKey: string;
}

export function createPaymentRoutes(
  gateway: PaymentGateway,
  providerName: string,
  options: PaymentRoutesOptions,
): Router {
  const routes = Router();
  const controller = createPaymentController(gateway, providerName, {
    enableSimulation: options.enableSimulation,
  });
  const adminGuard = apiKeyGuard(options.apiKey);

  routes.post(
    '/payments',
    validate({ body: createPaymentSchema }),
    controller.create,
  );

  routes.get(
    '/payments',
    validate({ query: listPaymentsQuerySchema }),
    controller.list,
  );

  routes.get(
    '/payments/:id',
    validate({ params: paymentParamsSchema }),
    controller.getById,
  );

  routes.post(
    '/payments/:id/sync',
    validate({ params: paymentParamsSchema }),
    controller.sync,
  );

  routes.post(
    '/payments/:id/simulate',
    adminGuard,
    validate({ params: paymentParamsSchema, body: simulatePaymentSchema }),
    controller.simulate,
  );

  routes.post(
    '/payments/:id/cancel',
    adminGuard,
    validate({ params: paymentParamsSchema }),
    controller.cancel,
  );

  return routes;
}
