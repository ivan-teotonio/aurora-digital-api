import { randomUUID } from 'node:crypto';

import {
  Prisma,
  type Order,
  type Payment,
  type PaymentEventSource,
} from '@prisma/client';

import {
  mapProviderStatus,
  type PaymentGateway,
  type ProviderPayment,
} from '../../integrations/payment-gateway';
import { AppError } from '../../shared/errors/app-error';
import { pageMeta, type PageMeta } from '../../shared/http/pagination';
import { logger } from '../../shared/logger';
import { paymentRepository, type PaymentWithEvents } from './payment.repository';
import { assertTransition } from './payment-state-machine';
import type {
  CreatePaymentInput,
  ListPaymentsQuery,
  SimulationOutcome,
} from './payment.schemas';

export interface CreatePaymentResult {
  payment: Payment;
  replayed: boolean;
}

export interface PaymentListResponse {
  data: Payment[];
  meta: PageMeta;
}

export interface PaymentStateResult {
  payment: PaymentWithEvents;
  order: Order;
}

export interface PaymentService {
  createForOrder(
    orderId: string,
    input: CreatePaymentInput,
    idempotencyKey?: string,
  ): Promise<CreatePaymentResult>;
  getById(id: string): Promise<PaymentWithEvents>;
  list(filters: ListPaymentsQuery): Promise<PaymentListResponse>;
  sync(id: string): Promise<PaymentStateResult>;
  simulate(id: string, outcome: SimulationOutcome): Promise<PaymentStateResult>;
  applyProviderStatusByProviderPaymentId(
    providerPaymentId: string,
    providerStatus: string,
    metadata?: Record<string, Prisma.InputJsonValue | null>,
  ): Promise<PaymentStateResult>;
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

  async function findPaymentOrFail(id: string): Promise<PaymentWithEvents> {
    const payment = await paymentRepository.findById(id);

    if (!payment) {
      throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Pagamento não encontrado');
    }

    return payment;
  }

  async function findOrderOrFail(orderId: string): Promise<Order> {
    const order = await paymentRepository.findOrderById(orderId);

    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Pedido não encontrado');
    }

    return order;
  }

  async function applyProviderState(
    payment: PaymentWithEvents,
    providerStatus: string,
    source: PaymentEventSource,
    extraMetadata: Record<string, Prisma.InputJsonValue | null> = {},
  ): Promise<PaymentStateResult> {
    const now = new Date();
    const mappedStatus = mapProviderStatus(providerStatus);

    if (mappedStatus === undefined || mappedStatus === payment.status) {
      const updated = await paymentRepository.touchLastSyncedAt(
        payment.id,
        now,
      );

      return { payment: updated, order: await findOrderOrFail(payment.orderId) };
    }

    const order = await findOrderOrFail(payment.orderId);

    if (order.status === 'CANCELED') {
      throw new AppError(
        409,
        'ORDER_CANCELED',
        'O pedido foi cancelado e não pode ser pago',
      );
    }

    assertTransition(payment.status, mappedStatus);

    const updated = await paymentRepository.updateStatusWithEvent({
      paymentId: payment.id,
      orderId: payment.orderId,
      fromStatus: payment.status,
      toStatus: mappedStatus,
      source,
      providerStatus,
      lastSyncedAt: now,
      markOrderPaid: mappedStatus === 'APPROVED',
      metadata: { providerStatus, ...extraMetadata },
    });

    return { payment: updated, order: await findOrderOrFail(payment.orderId) };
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

    async sync(id: string): Promise<PaymentStateResult> {
      const payment = await findPaymentOrFail(id);

      if (!payment.providerPaymentId) {
        throw new AppError(
          409,
          'PAYMENT_NOT_SYNCABLE',
          'O pagamento não possui referência no provedor',
        );
      }

      const providerPayment = await gateway.getPayment(
        payment.providerPaymentId,
      );

      return applyProviderState(payment, providerPayment.status, 'GATEWAY');
    },

    async applyProviderStatusByProviderPaymentId(
      providerPaymentId: string,
      providerStatus: string,
      metadata: Record<string, Prisma.InputJsonValue | null> = {},
    ): Promise<PaymentStateResult> {
      const payment =
        await paymentRepository.findByProviderPaymentId(providerPaymentId);

      if (!payment) {
        throw new AppError(
          404,
          'PAYMENT_NOT_FOUND',
          'Pagamento não encontrado',
        );
      }

      return applyProviderState(payment, providerStatus, 'WEBHOOK', metadata);
    },

    async simulate(
      id: string,
      outcome: SimulationOutcome,
    ): Promise<PaymentStateResult> {
      const payment = await findPaymentOrFail(id);

      if (!payment.providerPaymentId) {
        throw new AppError(
          409,
          'PAYMENT_NOT_SYNCABLE',
          'O pagamento não possui referência no provedor',
        );
      }

      const providerPaymentId = payment.providerPaymentId;
      const action =
        outcome === 'APPROVED'
          ? gateway.approvePayment(providerPaymentId)
          : outcome === 'DECLINED'
            ? gateway.declinePayment(providerPaymentId)
            : gateway.cancelPayment(providerPaymentId);

      const actionResult = await action;

      let confirmationStatus: string | null = null;

      try {
        const confirmation = await gateway.getPayment(providerPaymentId);
        confirmationStatus = confirmation.status;
      } catch (error) {
        // The action already succeeded; confirmation is recorded best effort.
        logger.warn(
          { err: error, providerPaymentId },
          'Failed to confirm a simulated payment status',
        );
      }

      return applyProviderState(payment, actionResult.status, 'SIMULATION', {
        confirmationStatus,
      });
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
