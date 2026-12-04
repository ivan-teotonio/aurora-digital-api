import type { Request, Response } from 'express';

import type { PaymentGateway } from '../../integrations/payment-gateway';
import { AppError } from '../../shared/errors/app-error';
import { asyncHandler } from '../../shared/http/async-handler';
import {
  idempotencyKeySchema,
  type CreatePaymentInput,
  type ListPaymentsQuery,
  type PaymentParams,
  type SimulatePaymentInput,
} from './payment.schemas';
import { createPaymentService } from './payment.service';

export interface PaymentControllerOptions {
  enableSimulation: boolean;
}

export function createPaymentController(
  gateway: PaymentGateway,
  providerName: string,
  options: PaymentControllerOptions,
) {
  const paymentService = createPaymentService(gateway, providerName);

  function requireSimulationEnabled(): void {
    if (!options.enableSimulation) {
      throw new AppError(
        403,
        'SIMULATION_DISABLED',
        'Simulação de pagamento desabilitada',
      );
    }
  }

  return {
    create: asyncHandler(async (req: Request, res: Response) => {
      const header = req.header('idempotency-key');
      const idempotencyKey =
        header === undefined ? undefined : idempotencyKeySchema.parse(header);

      const result = await paymentService.create(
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
      const payment = await paymentService.sync(id);

      res.status(200).json(payment);
    }),

    simulate: asyncHandler(async (req: Request, res: Response) => {
      requireSimulationEnabled();

      const { id } = req.params as unknown as PaymentParams;
      const { outcome } = req.body as SimulatePaymentInput;
      const payment = await paymentService.simulate(id, outcome);

      res.status(200).json(payment);
    }),

    cancel: asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as unknown as PaymentParams;
      const payment = await paymentService.cancel(id);

      res.status(200).json(payment);
    }),
  };
}
