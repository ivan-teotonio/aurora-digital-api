import { Router } from 'express';

import type { PaymentGateway } from '../../integrations/payment-gateway';
import { validate } from '../../shared/http/validate';
import { createPaymentController } from './payment.controller';
import {
  createPaymentSchema,
  listPaymentsQuerySchema,
  orderPaymentParamsSchema,
  paymentParamsSchema,
} from './payment.schemas';

export function createPaymentRoutes(
  gateway: PaymentGateway,
  providerName: string,
): Router {
  const routes = Router();
  const controller = createPaymentController(gateway, providerName);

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

  return routes;
}
