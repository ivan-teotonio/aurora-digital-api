import { randomUUID } from 'node:crypto';

import { Prisma, type Payment } from '@prisma/client';

import {
  mapProviderStatus,
  type PaymentGateway,
  type ProviderPayment,
} from '../../integrations/payment-gateway';
import { AppError } from '../../shared/errors/app-error';
import { pageMeta, type PageMeta } from '../../shared/http/pagination';
import { logger } from '../../shared/logger';
import { paymentRepository, type PaymentWithEvents } from './payment.repository';
import type {
  CreatePaymentInput,
  ListPaymentsQuery,
} from './payment.schemas';

export interface CreatePaymentResult {
  payment: Payment;
  replayed: boolean;
}

export interface PaymentListResponse {
  data: Payment[];
  meta: PageMeta;
}

export interface PaymentService {
  createForOrder(
    orderId: string,
    input: CreatePaymentInput,
    idempotencyKey?: string,
  ): Promise<CreatePaymentResult>;
  getById(id: string): Promise<PaymentWithEvents>;
  list(filters: ListPaymentsQuery): Promise<PaymentListResponse>;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

export function createPaymentService(
  gateway: PaymentGateway,
  providerName: string,
): PaymentService {
  async function cancelProviderPaymentBestEffort(
    providerPaymentId: string,
  ): Promise<void> {
    try {
      await gateway.cancelPayment(providerPaymentId);
    } catch (error) {
      logger.warn(
        { err: error, providerPaymentId },
        'Failed to cancel a duplicated provider payment',
      );
    }
  }

  return {
    async createForOrder(
      orderId: string,
      input: CreatePaymentInput,
      idempotencyKey?: string,
    ): Promise<CreatePaymentResult> {
      const order = await paymentRepository.findOrderById(orderId);

      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Pedido não encontrado');
      }

      if (order.status !== 'PENDING_PAYMENT') {
        throw new AppError(
          409,
          'ORDER_NOT_PAYABLE',
          'O pedido não está disponível para pagamento',
          { status: order.status },
        );
      }

      if (idempotencyKey) {
        const existing = await paymentRepository.findByIdempotencyKey(
          orderId,
          idempotencyKey,
        );

        if (existing) {
          return { payment: existing, replayed: true };
        }
      }

      const pending = await paymentRepository.findPendingByOrder(orderId);

      if (pending) {
        throw new AppError(
          409,
          'PAYMENT_ALREADY_PENDING',
          'Já existe um pagamento pendente para este pedido',
          { paymentId: pending.id },
        );
      }

      // The local id is generated before the provider call so it can be used
      // as the provider reference, as required by the integration contract.
      const paymentId = randomUUID();
      const providerPayment = await gateway.createPayment({
        amountInCents: order.totalInCents,
        currency: 'BRL',
        reference: paymentId,
        method: 'pix',
        description: `Pedido ${order.id}`,
      });

      const localStatus = mapProviderStatus(providerPayment.status);

      if (localStatus === undefined) {
        logger.warn(
          {
            providerPaymentId: providerPayment.id,
            providerStatus: providerPayment.status,
          },
          'Unknown provider status on payment creation, defaulting to PENDING',
        );
      }

      try {
        const payment = await paymentRepository.createWithEvent({
          id: paymentId,
          orderId,
          method: input.method,
          amountInCents: order.totalInCents,
          idempotencyKey,
          provider: providerName,
          providerPaymentId: providerPayment.id,
          providerStatus: providerPayment.status,
          pixCode: providerPayment.pixCode,
          eventSource: 'API',
        });

        return { payment, replayed: false };
      } catch (error) {
        const replayedPayment = await resolveUniqueConflict(
          error,
          providerPayment,
          orderId,
          idempotencyKey,
          cancelProviderPaymentBestEffort,
        );

        if (replayedPayment) {
          return replayedPayment;
        }

        await cancelProviderPaymentBestEffort(providerPayment.id);
        throw error;
      }
    },

    async getById(id: string): Promise<PaymentWithEvents> {
      const payment = await paymentRepository.findById(id);

      if (!payment) {
        throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Pagamento não encontrado');
      }

      return payment;
    },

    async list(filters: ListPaymentsQuery): Promise<PaymentListResponse> {
      const { status, orderId, page, pageSize } = filters;

      const { items, total } = await paymentRepository.findMany({
        status,
        orderId,
        page,
        pageSize,
      });

      return {
        data: items,
        meta: pageMeta(total, page, pageSize),
      };
    },
  };
}

async function resolveUniqueConflict(
  error: unknown,
  providerPayment: ProviderPayment,
  orderId: string,
  idempotencyKey: string | undefined,
  cancelProviderPayment: (providerPaymentId: string) => Promise<void>,
): Promise<CreatePaymentResult | null> {
  if (!isUniqueConstraintError(error)) {
    return null;
  }

  if (idempotencyKey) {
    const existing = await paymentRepository.findByIdempotencyKey(
      orderId,
      idempotencyKey,
    );

    if (existing) {
      await cancelProviderPayment(providerPayment.id);
      return { payment: existing, replayed: true };
    }
  }

  const pending = await paymentRepository.findPendingByOrder(orderId);

  if (pending) {
    await cancelProviderPayment(providerPayment.id);
    throw new AppError(
      409,
      'PAYMENT_ALREADY_PENDING',
      'Já existe um pagamento pendente para este pedido',
      { paymentId: pending.id },
    );
  }

  return null;
}
