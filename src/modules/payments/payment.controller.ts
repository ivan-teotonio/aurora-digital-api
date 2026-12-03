import type { Request, Response } from 'express';

import type { PaymentGateway } from '../../integrations/payment-gateway';
import { AppError } from '../../shared/errors/app-error';
import { asyncHandler } from '../../shared/http/async-handler';
import {
  idempotencyKeySchema,
  type CreatePaymentInput,
  type ListPaymentsQuery,
  type OrderPaymentParams,
  type PaymentParams,
  type SimulatePaymentInput,
} from './payment.schemas';
import { createPaymentService } from './payment.service';

export interface PaymentControllerOptions {
  enableSimulation: boolean;
  apiKey: string;
}

export function createPaymentController(
  gateway: PaymentGateway,
  providerName: string,
  options: PaymentControllerOptions,
) {
  const paymentService = createPaymentService(gateway, providerName);

  function requireSimulationAccess(req: Request): void {
    if (!options.enableSimulation) {
      throw new AppError(
        403,
        'SIMULATION_DISABLED',
        'Simulação de pagamento desabilitada',
      );
    }

    if (options.apiKey && req.header('x-api-key') !== options.apiKey) {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'API key inválida ou ausente',
      );
    }
  }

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

    sync: asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as unknown as PaymentParams;
      const result = await paymentService.sync(id);

      res.status(200).json(result);
    }),

    simulate: asyncHandler(async (req: Request, res: Response) => {
      requireSimulationAccess(req);

      const { id } = req.params as unknown as PaymentParams;
      const { outcome } = req.body as SimulatePaymentInput;
      const result = await paymentService.simulate(id, outcome);

      res.status(200).json(result);
    }),
  };
}
