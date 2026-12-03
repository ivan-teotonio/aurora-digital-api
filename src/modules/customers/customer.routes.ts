import { Router } from 'express';

import { validate } from '../../shared/http/validate';
import { customerController } from './customer.controller';
import {
  createCustomerSchema,
  customerParamsSchema,
  listCustomersQuerySchema,
} from './customer.schemas';

export const customerRoutes = Router();

customerRoutes.post(
  '/',
  validate({ body: createCustomerSchema }),
  customerController.create,
);

customerRoutes.get(
  '/',
  validate({ query: listCustomersQuerySchema }),
  customerController.list,
);

customerRoutes.get(
  '/:id',
  validate({ params: customerParamsSchema }),
  customerController.getById,
);
