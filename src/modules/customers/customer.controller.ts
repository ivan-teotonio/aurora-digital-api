import type { Request, Response } from 'express';

import { asyncHandler } from '../../shared/http/async-handler';
import type {
  CreateCustomerInput,
  CustomerParams,
  ListCustomersQuery,
} from './customer.schemas';
import { customerService } from './customer.service';

export const customerController = {
  create: asyncHandler(async (req: Request, res: Response) => {
    const customer = await customerService.create(
      req.body as CreateCustomerInput,
    );

    res.status(201).json(customer);
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    const result = await customerService.list(
      req.query as unknown as ListCustomersQuery,
    );

    res.status(200).json(result);
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as unknown as CustomerParams;
    const customer = await customerService.getById(id);

    res.status(200).json(customer);
  }),
};
