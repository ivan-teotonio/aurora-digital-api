import type { Request, Response } from 'express';

import type { PaymentGateway } from '../../integrations/payment-gateway';
import { asyncHandler } from '../../shared/http/async-handler';
import {
  idempotencyKeySchema,
  type CreatePaymentInput,
  type ListPaymentsQuery,
  type OrderPaymentParams,
  type PaymentParams,
} from './payment.schemas';
import { createPaymentService } from './payment.service';

export function createPaymentController(
  gateway: PaymentGateway,
  providerName: string,
) {
  const paymentService = createPaymentService(gateway, providerName);

  return {
    create: asyncHandler(async (req: Request, res: Response) => {
      const { id: orderId } = req.params as unknown as OrderPaymentParams;
      const header = req.header('idempotency-key');
      const idempotencyKey =
        header === undefined ? undefined : idempotencyKeySchema.parse(header);

      const result = await paymentService.createForOrder(
        orderId,
        req.body as CreatePaymentInput,
        idempotencyKey,
      );

      res.status(result.replayed ? 200 : 201).json(result.payment);
    }),

    list: asyncHandler(async (req: Request, res: Response) => {
      const result = await paymentService.list(
        req.query as unknown as ListPaymentsQuery,
      );

      res.status(200).json(result);
    }),

    getById: asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as unknown as PaymentParams;
      const payment = await paymentService.getById(id);

      res.status(200).json(payment);
    }),
  };
}
