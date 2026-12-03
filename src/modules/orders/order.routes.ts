import { Router } from 'express';

import { validate } from '../../shared/http/validate';
import { orderController } from './order.controller';
import {
  createOrderSchema,
  listOrdersQuerySchema,
  orderParamsSchema,
} from './order.schemas';

export const orderRoutes = Router();

orderRoutes.post(
  '/',
  validate({ body: createOrderSchema }),
  orderController.create,
);

orderRoutes.get(
  '/',
  validate({ query: listOrdersQuerySchema }),
  orderController.list,
);

orderRoutes.get(
  '/:id',
  validate({ params: orderParamsSchema }),
  orderController.getById,
);
