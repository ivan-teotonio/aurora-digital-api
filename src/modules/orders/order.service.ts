import type { Order } from '@prisma/client';

import { AppError } from '../../shared/errors/app-error';
import { pageMeta, type PageMeta } from '../../shared/http/pagination';
import { calculateTotal } from '../../shared/money';
import {
  orderRepository,
  type OrderItemSnapshot,
  type OrderWithDetails,
  type OrderWithItems,
} from './order.repository';
import type { CreateOrderInput, ListOrdersQuery } from './order.schemas';

export interface OrderListResponse {
  data: Order[];
  meta: PageMeta;
}

interface GroupedItem {
  productId: string;
  quantity: number;
}

const MAX_QUANTITY_PER_PRODUCT = 99;

function groupItems(items: CreateOrderInput['items']): GroupedItem[] {
  const quantities = new Map<string, number>();

  for (const item of items) {
    quantities.set(
      item.productId,
      (quantities.get(item.productId) ?? 0) + item.quantity,
    );
  }

  return [...quantities.entries()].map(([productId, quantity]) => ({
    productId,
    quantity,
  }));
}

async function findByIdOrFail(id: string): Promise<OrderWithDetails> {
  const order = await orderRepository.findByIdWithDetails(id);

  if (!order) {
    throw new AppError(404, 'ORDER_NOT_FOUND', 'Pedido não encontrado');
  }

  return order;
}

export const orderService = {
  async create(input: CreateOrderInput): Promise<OrderWithItems> {
    const customer = await orderRepository.findCustomerById(input.customerId);

    if (!customer) {
      throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Cliente não encontrado');
    }

    const groupedItems = groupItems(input.items);

    if (
      groupedItems.some(
        (item) => item.quantity > MAX_QUANTITY_PER_PRODUCT,
      )
    ) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Dados inválidos', [
        {
          field: 'items',
          message: `A quantidade total por produto deve ser no máximo ${MAX_QUANTITY_PER_PRODUCT}`,
        },
      ]);
    }

    const products = await orderRepository.findProductsByIds(
      groupedItems.map((item) => item.productId),
    );
    const productsById = new Map(
      products.map((product) => [product.id, product]),
    );

    const hasMissingProduct = groupedItems.some(
      (item) => !productsById.has(item.productId),
    );

    if (hasMissingProduct) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produto não encontrado');
    }

    const hasInactiveProduct = groupedItems.some(
      (item) => productsById.get(item.productId)?.active === false,
    );

    if (hasInactiveProduct) {
      throw new AppError(422, 'PRODUCT_INACTIVE', 'Produto inativo');
    }

    const items: OrderItemSnapshot[] = groupedItems.map((item) => {
      const product = productsById.get(item.productId);

      if (!product) {
        // Defensive check: the existence validation above already covers this.
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produto não encontrado');
      }

      return {
        productId: product.id,
        productName: product.name,
        unitPriceInCents: product.priceInCents,
        quantity: item.quantity,
      };
    });

    const totalInCents = calculateTotal(items);

    return orderRepository.createWithItems({
      customerId: customer.id,
      totalInCents,
      items,
    });
  },

  getById(id: string): Promise<OrderWithDetails> {
    return findByIdOrFail(id);
  },

  async list(filters: ListOrdersQuery): Promise<OrderListResponse> {
    const { status, customerId, page, pageSize } = filters;

    const { items, total } = await orderRepository.findMany({
      status,
      customerId,
      page,
      pageSize,
    });

    return {
      data: items,
      meta: pageMeta(total, page, pageSize),
    };
  },
};
