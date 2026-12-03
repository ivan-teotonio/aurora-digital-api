import type {
  Order,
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
  orderId: string;
  method: PaymentMethod;
  amountInCents: number;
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
  paymentData?: Prisma.PaymentUpdateInput;
}

export interface PaymentFilters {
  status?: PaymentStatus;
  orderId?: string;
  page: number;
  pageSize: number;
}

export interface PaymentListResult {
  items: Payment[];
  total: number;
}

export const paymentRepository = {
  findOrderById(id: string): Promise<Order | null> {
    return prisma.order.findUnique({ where: { id } });
  },

  findPendingByOrder(orderId: string): Promise<Payment | null> {
    return prisma.payment.findFirst({
      where: { orderId, status: 'PENDING' },
    });
  },

  findByIdempotencyKey(
    orderId: string,
    idempotencyKey: string,
  ): Promise<Payment | null> {
    return prisma.payment.findUnique({
      where: {
        orderId_idempotencyKey: { orderId, idempotencyKey },
      },
    });
  },

  findById(id: string): Promise<PaymentWithEvents | null> {
    return prisma.payment.findUnique({
      where: { id },
      include: paymentEventsInclude,
    });
  },

  async findMany(filters: PaymentFilters): Promise<PaymentListResult> {
    const where: Prisma.PaymentWhereInput = {};

    if (filters.status) {
      where.status = filters.status;
    }

    if (filters.orderId) {
      where.orderId = filters.orderId;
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
          orderId: data.orderId,
          method: data.method,
          amountInCents: data.amountInCents,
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

  updateStatusWithEvent(data: UpdatePaymentStatusData): Promise<Payment> {
    return prisma.$transaction(async (tx) => {
      const payment = await tx.payment.update({
        where: { id: data.paymentId },
        data: {
          ...data.paymentData,
          status: data.toStatus,
        },
      });

      await tx.paymentEvent.create({
        data: {
          paymentId: payment.id,
          fromStatus: data.fromStatus,
          toStatus: data.toStatus,
          source: data.source,
          ...(data.metadata !== undefined ? { metadata: data.metadata } : {}),
        },
      });

      return payment;
    });
  },
};
