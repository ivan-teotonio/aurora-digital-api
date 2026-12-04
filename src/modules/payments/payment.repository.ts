import type {
  Payment,
  PaymentEventSource,
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from '@prisma/client';

import { toSkip } from '../../shared/http/pagination';
import { prisma } from '../../shared/prisma';

const paymentEventsInclude = {
  events: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.PaymentInclude;

export type PaymentWithEvents = Prisma.PaymentGetPayload<{
  include: typeof paymentEventsInclude;
}>;

export interface CreatePaymentData {
  id: string;
  amountInCents: number;
  currency: string;
  description?: string;
  method: PaymentMethod;
  idempotencyKey?: string;
  provider: string;
  providerPaymentId?: string;
  providerStatus?: string;
  pixCode?: string;
  eventSource: PaymentEventSource;
}

export interface UpdatePaymentStatusData {
  paymentId: string;
  fromStatus: PaymentStatus;
  toStatus: PaymentStatus;
  source: PaymentEventSource;
  metadata?: Prisma.InputJsonValue;
  providerStatus?: string;
  lastSyncedAt?: Date;
}

export interface PaymentFilters {
  status?: PaymentStatus;
  page: number;
  pageSize: number;
}

export interface PaymentListResult {
  items: Payment[];
  total: number;
}

export const paymentRepository = {
  findByIdempotencyKey(idempotencyKey: string): Promise<Payment | null> {
    return prisma.payment.findUnique({ where: { idempotencyKey } });
  },

  findById(id: string): Promise<PaymentWithEvents | null> {
    return prisma.payment.findUnique({
      where: { id },
      include: paymentEventsInclude,
    });
  },

  findByProviderPaymentId(
    providerPaymentId: string,
  ): Promise<PaymentWithEvents | null> {
    return prisma.payment.findFirst({
      where: { providerPaymentId },
      include: paymentEventsInclude,
      // The fake gateway restarts its sequence, so provider ids can repeat
      // across process lifetimes when the database is persisted. Prefer the
      // most recent payment for that reference.
      orderBy: { createdAt: 'desc' },
    });
  },

  async findMany(filters: PaymentFilters): Promise<PaymentListResult> {
    const where: Prisma.PaymentWhereInput = {};

    if (filters.status) {
      where.status = filters.status;
    }

    const [items, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: toSkip(filters.page, filters.pageSize),
        take: filters.pageSize,
      }),
      prisma.payment.count({ where }),
    ]);

    return { items, total };
  },

  createWithEvent(data: CreatePaymentData): Promise<Payment> {
    return prisma.$transaction(async (tx) => {
      const payment = await tx.payment.create({
        data: {
          id: data.id,
          amountInCents: data.amountInCents,
          currency: data.currency,
          description: data.description ?? null,
          method: data.method,
          idempotencyKey: data.idempotencyKey ?? null,
          provider: data.provider,
          providerPaymentId: data.providerPaymentId ?? null,
          providerStatus: data.providerStatus ?? null,
          pixCode: data.pixCode ?? null,
        },
      });

      await tx.paymentEvent.create({
        data: {
          paymentId: payment.id,
          fromStatus: null,
          toStatus: 'PENDING',
          source: data.eventSource,
          metadata: {
            providerPaymentId: data.providerPaymentId ?? null,
            providerStatus: data.providerStatus ?? null,
          },
        },
      });

      return payment;
    });
  },

  updateStatusWithEvent(
    data: UpdatePaymentStatusData,
  ): Promise<PaymentWithEvents> {
    return prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: data.paymentId },
        data: {
          status: data.toStatus,
          ...(data.providerStatus !== undefined
            ? { providerStatus: data.providerStatus }
            : {}),
          ...(data.lastSyncedAt !== undefined
            ? { lastSyncedAt: data.lastSyncedAt }
            : {}),
        },
      });

      await tx.paymentEvent.create({
        data: {
          paymentId: data.paymentId,
          fromStatus: data.fromStatus,
          toStatus: data.toStatus,
          source: data.source,
          ...(data.metadata !== undefined ? { metadata: data.metadata } : {}),
        },
      });

      return tx.payment.findUniqueOrThrow({
        where: { id: data.paymentId },
        include: paymentEventsInclude,
      });
    });
  },

  touchLastSyncedAt(
    paymentId: string,
    lastSyncedAt: Date,
  ): Promise<PaymentWithEvents> {
    return prisma.payment.update({
      where: { id: paymentId },
      data: { lastSyncedAt },
      include: paymentEventsInclude,
    });
  },
};
