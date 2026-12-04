import { Router } from 'express';

import { apiKeyGuard } from '../../shared/http/api-key';
import { validate } from '../../shared/http/validate';
import { productController } from './product.controller';
import {
  createProductSchema,
  listProductsQuerySchema,
  productParamsSchema,
  updateProductSchema,
} from './product.schemas';

export function createProductRoutes(apiKey: string): Router {
  const routes = Router();
  const adminGuard = apiKeyGuard(apiKey);

  routes.post(
    '/',
    adminGuard,
    validate({ body: createProductSchema }),
    productController.create,
  );

  routes.get(
    '/',
    validate({ query: listProductsQuerySchema }),
    productController.list,
  );

  routes.get(
    '/:id',
    validate({ params: productParamsSchema }),
    productController.getById,
  );

  routes.patch(
    '/:id',
    adminGuard,
    validate({ params: productParamsSchema, body: updateProductSchema }),
    productController.update,
  );

  return routes;
}
