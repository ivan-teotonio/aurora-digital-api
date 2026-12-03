import { Router } from 'express';

import type { PaymentGateway } from '../../integrations/payment-gateway';
import { validate } from '../../shared/http/validate';
import { createOrderController } from './order.controller';
import {
  createOrderSchema,
  listOrdersQuerySchema,
  orderParamsSchema,
} from './order.schemas';

export function createOrderRoutes(gateway: PaymentGateway): Router {
  const routes = Router();
  const controller = createOrderController(gateway);

  routes.post(
    '/',
    validate({ body: createOrderSchema }),
    controller.create,
  );

  routes.get(
    '/',
    validate({ query: listOrdersQuerySchema }),
    controller.list,
  );

  routes.get(
    '/:id',
    validate({ params: orderParamsSchema }),
    controller.getById,
  );

  routes.post(
    '/:id/cancel',
    validate({ params: orderParamsSchema }),
    controller.cancel,
  );

  return routes;
}
