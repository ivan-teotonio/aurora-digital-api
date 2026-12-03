import type {
  Customer,
  Order,
  OrderStatus,
  Prisma,
  Product,
} from '@prisma/client';

import { toSkip } from '../../shared/http/pagination';
import { prisma } from '../../shared/prisma';

const orderItemsInclude = {
  items: true,
} satisfies Prisma.OrderInclude;

const orderDetailsInclude = {
  customer: true,
  items: true,
  payments: {
    include: { events: { orderBy: { createdAt: 'asc' } } },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.OrderInclude;

export type OrderWithItems = Prisma.OrderGetPayload<{
  include: typeof orderItemsInclude;
}>;

export type OrderWithDetails = Prisma.OrderGetPayload<{
  include: typeof orderDetailsInclude;
}>;

export interface OrderItemSnapshot {
  productId: string;
  productName: string;
  unitPriceInCents: number;
  quantity: number;
}

export interface CreateOrderData {
  customerId: string;
  totalInCents: number;
  items: OrderItemSnapshot[];
}

export interface OrderFilters {
  status?: OrderStatus;
  customerId?: string;
  page: number;
  pageSize: number;
}

export interface OrderListResult {
  items: Order[];
  total: number;
}

export interface CancelOrderOutcome {
  orderStatus: OrderStatus;
  canceled: boolean;
  providerPaymentId: string | null;
}

export const orderRepository = {
  findCustomerById(id: string): Promise<Customer | null> {
    return prisma.customer.findUnique({ where: { id } });
  },

  findProductsByIds(ids: string[]): Promise<Product[]> {
    return prisma.product.findMany({ where: { id: { in: ids } } });
  },

  createWithItems(data: CreateOrderData): Promise<OrderWithItems> {
    return prisma.order.create({
      data: {
        customerId: data.customerId,
        totalInCents: data.totalInCents,
        items: { create: data.items },
      },
      include: orderItemsInclude,
    });
  },

  findByIdWithDetails(id: string): Promise<OrderWithDetails | null> {
    return prisma.order.findUnique({
      where: { id },
      include: orderDetailsInclude,
    });
  },

  async findMany(filters: OrderFilters): Promise<OrderListResult> {
    const where: Prisma.OrderWhereInput = {};

    if (filters.status) {
      where.status = filters.status;
    }

    if (filters.customerId) {
      where.customerId = filters.customerId;
    }

    const [items, total] = await Promise.all([
      prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: toSkip(filters.page, filters.pageSize),
        take: filters.pageSize,
      }),
      prisma.order.count({ where }),
    ]);

    return { items, total };
  },

  cancelWithPendingPayment(
    orderId: string,
  ): Promise<CancelOrderOutcome | null> {
    return prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        select: { status: true },
      });

      if (!order) {
        return null;
      }

      if (order.status !== 'PENDING_PAYMENT') {
        return {
          orderStatus: order.status,
          canceled: false,
          providerPaymentId: null,
        };
      }

      const pending = await tx.payment.findFirst({
        where: { orderId, status: 'PENDING' },
      });

      const updatedOrder = await tx.order.updateMany({
        where: { id: orderId, status: 'PENDING_PAYMENT' },
        data: { status: 'CANCELED' },
      });

      if (updatedOrder.count === 0) {
        const current = await tx.order.findUniqueOrThrow({
          where: { id: orderId },
          select: { status: true },
        });

        return {
          orderStatus: current.status,
          canceled: false,
          providerPaymentId: null,
        };
      }

      let providerPaymentId: string | null = null;

      if (pending) {
        const updatedPayment = await tx.payment.updateMany({
          where: { id: pending.id, status: 'PENDING' },
          data: { status: 'CANCELED' },
        });

        if (updatedPayment.count === 1) {
          providerPaymentId = pending.providerPaymentId;

          await tx.paymentEvent.create({
            data: {
              paymentId: pending.id,
              fromStatus: 'PENDING',
              toStatus: 'CANCELED',
              source: 'API',
              metadata: { reason: 'ORDER_CANCELED' },
            },
          });
        }
      }

      return {
        orderStatus: 'CANCELED',
        canceled: true,
        providerPaymentId,
      };
    });
  },
};
