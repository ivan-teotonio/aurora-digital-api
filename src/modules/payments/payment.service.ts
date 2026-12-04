import { randomUUID } from 'node:crypto';

import {
  Prisma,
  type Payment,
  type PaymentEventSource,
} from '@prisma/client';

import {
  mapProviderStatus,
  type PaymentGateway,
  type CreatePaymentInput as ProviderCreatePaymentInput,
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

export interface PaymentService {
  create(
    input: CreatePaymentInput,
    idempotencyKey?: string,
  ): Promise<CreatePaymentResult>;
  getById(id: string): Promise<PaymentWithEvents>;
  list(filters: ListPaymentsQuery): Promise<PaymentListResponse>;
  sync(id: string): Promise<PaymentWithEvents>;
  simulate(id: string, outcome: SimulationOutcome): Promise<PaymentWithEvents>;
  cancel(id: string): Promise<PaymentWithEvents>;
  applyProviderStatusByProviderPaymentId(
    providerPaymentId: string,
    providerStatus: string,
    metadata?: Record<string, Prisma.InputJsonValue | null>,
  ): Promise<PaymentWithEvents>;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

function assertSameIdempotentRequest(
  existing: Payment,
  amountInCents: number,
): void {
  if (existing.amountInCents !== amountInCents) {
    throw new AppError(
      409,
      'IDEMPOTENCY_KEY_REUSED',
      'A Idempotency-Key já foi usada com outro valor',
      {
        idempotencyKey: existing.idempotencyKey,
        amountInCents: existing.amountInCents,
      },
    );
  }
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

  async function applyProviderState(
    payment: PaymentWithEvents,
    providerStatus: string,
    source: PaymentEventSource,
    extraMetadata: Record<string, Prisma.InputJsonValue | null> = {},
  ): Promise<PaymentWithEvents> {
    const now = new Date();
    const mappedStatus = mapProviderStatus(providerStatus);

    if (mappedStatus === undefined || mappedStatus === payment.status) {
      return paymentRepository.touchLastSyncedAt(payment.id, now);
    }

    if (payment.status === 'CANCELED') {
      throw new AppError(
        409,
        'PAYMENT_CANCELED',
        'O pagamento foi cancelado e não pode ser atualizado',
        { providerStatus },
      );
    }

    assertTransition(payment.status, mappedStatus);

    return paymentRepository.updateStatusWithEvent({
      paymentId: payment.id,
      fromStatus: payment.status,
      toStatus: mappedStatus,
      source,
      providerStatus,
      lastSyncedAt: now,
      metadata: { providerStatus, ...extraMetadata },
    });
  }

  return {
    async create(
      input: CreatePaymentInput,
      idempotencyKey?: string,
    ): Promise<CreatePaymentResult> {
      if (idempotencyKey) {
        const existing =
          await paymentRepository.findByIdempotencyKey(idempotencyKey);

        if (existing) {
          assertSameIdempotentRequest(existing, input.amountInCents);
          return { payment: existing, replayed: true };
        }
      }

      // The local id is generated before the provider call so it can be used
      // as the provider reference, as required by the integration contract.
      const paymentId = randomUUID();
      const description = input.description ?? `Pagamento ${paymentId}`;
      const providerInput: ProviderCreatePaymentInput = {
        amountInCents: input.amountInCents,
        currency: 'BRL',
        reference: paymentId,
        method: 'pix',
        description,
      };
      const providerPayment = await gateway.createPayment(providerInput);

      if (mapProviderStatus(providerPayment.status) === undefined) {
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
          amountInCents: input.amountInCents,
          currency: 'BRL',
          description,
          method: input.method,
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
          input.amountInCents,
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
      return findPaymentOrFail(id);
    },

    async list(filters: ListPaymentsQuery): Promise<PaymentListResponse> {
      const { status, page, pageSize } = filters;

      const { items, total } = await paymentRepository.findMany({
        status,
        page,
        pageSize,
      });

      return {
        data: items,
        meta: pageMeta(total, page, pageSize),
      };
    },

    async sync(id: string): Promise<PaymentWithEvents> {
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
    ): Promise<PaymentWithEvents> {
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
    ): Promise<PaymentWithEvents> {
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

    async cancel(id: string): Promise<PaymentWithEvents> {
      const payment = await findPaymentOrFail(id);

      if (payment.status !== 'PENDING') {
        throw new AppError(
          409,
          'PAYMENT_NOT_CANCELABLE',
          'Somente pagamentos pendentes podem ser cancelados',
          { status: payment.status },
        );
      }

      let providerStatus: string | undefined;
      let providerCancel: 'ok' | 'failed' | 'skipped' = 'skipped';

      if (payment.providerPaymentId) {
        try {
          const canceled = await gateway.cancelPayment(
            payment.providerPaymentId,
          );

          providerStatus = canceled.status;
          providerCancel = 'ok';
        } catch (error) {
          // The local cancel is authoritative: a provider failure must not
          // leave the payment pending forever.
          logger.warn(
            { err: error, providerPaymentId: payment.providerPaymentId },
            'Failed to cancel the payment on the provider',
          );
          providerCancel = 'failed';
        }
      }

      return paymentRepository.updateStatusWithEvent({
        paymentId: payment.id,
        fromStatus: 'PENDING',
        toStatus: 'CANCELED',
        source: 'API',
        ...(providerStatus !== undefined ? { providerStatus } : {}),
        lastSyncedAt: new Date(),
        metadata: { providerCancel },
      });
    },
  };
}

async function resolveUniqueConflict(
  error: unknown,
  providerPayment: ProviderPayment,
  amountInCents: number,
  idempotencyKey: string | undefined,
  cancelProviderPayment: (providerPaymentId: string) => Promise<void>,
): Promise<CreatePaymentResult | null> {
  if (!isUniqueConstraintError(error) || !idempotencyKey) {
    return null;
  }

  const existing =
    await paymentRepository.findByIdempotencyKey(idempotencyKey);

  if (!existing) {
    return null;
  }

  await cancelProviderPayment(providerPayment.id);
  assertSameIdempotentRequest(existing, amountInCents);

  return { payment: existing, replayed: true };
}
