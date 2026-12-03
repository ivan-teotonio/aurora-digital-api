import type { Request, Response } from 'express';

import { asyncHandler } from '../../shared/http/async-handler';
import type {
  CreateProductInput,
  ListProductsQuery,
  ProductParams,
  UpdateProductInput,
} from './product.schemas';
import { productService } from './product.service';

export const productController = {
  create: asyncHandler(async (req: Request, res: Response) => {
    const product = await productService.create(req.body as CreateProductInput);

    res.status(201).json(product);
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    const result = await productService.list(
      req.query as unknown as ListProductsQuery,
    );

    res.status(200).json(result);
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as unknown as ProductParams;
    const product = await productService.getById(id);

    res.status(200).json(product);
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as unknown as ProductParams;
    const product = await productService.update(
      id,
      req.body as UpdateProductInput,
    );

    res.status(200).json(product);
  }),
};
