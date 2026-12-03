import type { Request, Response } from 'express';

import type { PaymentGateway } from '../../integrations/payment-gateway';
import { asyncHandler } from '../../shared/http/async-handler';
import type {
  CreateOrderInput,
  ListOrdersQuery,
  OrderParams,
} from './order.schemas';
import { createOrderService } from './order.service';

export function createOrderController(gateway: PaymentGateway) {
  const orderService = createOrderService(gateway);

  return {
    create: asyncHandler(async (req: Request, res: Response) => {
      const order = await orderService.create(req.body as CreateOrderInput);

      res.status(201).json(order);
    }),

    list: asyncHandler(async (req: Request, res: Response) => {
      const result = await orderService.list(
        req.query as unknown as ListOrdersQuery,
      );

      res.status(200).json(result);
    }),

    getById: asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as unknown as OrderParams;
      const order = await orderService.getById(id);

      res.status(200).json(order);
    }),

    cancel: asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as unknown as OrderParams;
      const order = await orderService.cancel(id);

      res.status(200).json(order);
    }),
  };
}
