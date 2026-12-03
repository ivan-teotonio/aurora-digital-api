import { Router } from 'express';

import type { PaymentGateway } from '../../integrations/payment-gateway';
import { validate } from '../../shared/http/validate';
import {
  createPaymentController,
  type PaymentControllerOptions,
} from './payment.controller';
import {
  createPaymentSchema,
  listPaymentsQuerySchema,
  orderPaymentParamsSchema,
  paymentParamsSchema,
  simulatePaymentSchema,
} from './payment.schemas';

export function createPaymentRoutes(
  gateway: PaymentGateway,
  providerName: string,
  options: PaymentControllerOptions,
): Router {
  const routes = Router();
  const controller = createPaymentController(gateway, providerName, options);

  routes.post(
    '/orders/:id/payments',
    validate({
      params: orderPaymentParamsSchema,
      body: createPaymentSchema,
    }),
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
    validate({ params: paymentParamsSchema, body: simulatePaymentSchema }),
    controller.simulate,
  );

  return routes;
}
