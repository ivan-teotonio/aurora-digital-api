import { Router } from 'express';

import { validate } from '../../shared/http/validate';
import { productController } from './product.controller';
import {
  createProductSchema,
  listProductsQuerySchema,
  productParamsSchema,
  updateProductSchema,
} from './product.schemas';

export const productRoutes = Router();

productRoutes.post(
  '/',
  validate({ body: createProductSchema }),
  productController.create,
);

productRoutes.get(
  '/',
  validate({ query: listProductsQuerySchema }),
  productController.list,
);

productRoutes.get(
  '/:id',
  validate({ params: productParamsSchema }),
  productController.getById,
);

productRoutes.patch(
  '/:id',
  validate({ params: productParamsSchema, body: updateProductSchema }),
  productController.update,
);
